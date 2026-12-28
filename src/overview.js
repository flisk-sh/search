// The AI overview at the top of the results page: the model reads the same web results and places the page shows and
// writes a short answer that cites them as [1], [2]. It streams to the page as Server-Sent Events:
//   event: step     {"text": "Searching the web"}          what it is doing now (the page shows a "thinking" list)
//   event: sources  [{"n":1,"title","url","host","kind"}]   what it may cite
//   event: delta    {"t": "..."}                           the next piece of the answer
//   event: final    {"t": "..."}                           the whole answer as kept (uncited bullets removed)
//   event: done     {}                                     finished
//   event: error    {"message": "..."}                     no overview this time (the results are still there)
// The model runs on Workers AI (the AI binding): no key. A finished overview is kept 6 hours in the Cache API, so a
// repeated search costs no model call. The free allowance is shared with the account's other Workers (chat.flisk.si).
import { searchWeb, cleanQuery } from './web.js';
import { searchPlaces } from './places.js';
import { bestSources, isBlocked, readRules } from './gate.js';
import { placeDetails } from './details.js';
import { SYSTEM } from './prompts.js';
import { isQuota, sharedAI } from './share.js';

// Cheapest first: the free allowance is 10,000 neurons a day for the whole account, and a 24B model spends it fast.
export const OVERVIEW_MODEL = '@cf/zai-org/glm-4.7-flash';
const CACHE_SECONDS = 24 * 3600;
// Tried in order when the first one throws or answers nothing (a retired model name, a model that is down); the reason is logged and sent as `reason`.
export const FALLBACK_MODELS = ['@cf/ibm-granite/granite-4.0-h-micro', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct'];
const MAX_TOKENS = 320;

const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

export { SYSTEM };

// What the model writes is shown as text: no HTML, and no link or image that a source could have smuggled in.
export const scrubText = (t) => String(t).split("<").map((part, i) => (!i ? part : /^[\s\d=-]/.test(part) ? "<" + part : part.slice(part.indexOf(">") + 1))).join("").replace(/!?\[([^\]]*)\]\((?!#)[^)]*\)/g, '$1');

export function buildPrompt(q, web, places, about = null) {
  const sources = [
    ...web.map((r) => ({ title: r.title, url: r.url, host: host(r.url), kind: 'web', text: r.snippet })),
    // The top place's own website says what it is: often the best source when the web results are thin.
    ...(about?.description && about.website ? [{ title: `${places[0].name}: official website`, url: about.website, host: host(about.website), kind: 'web', text: about.description }] : []),
    ...places.slice(0, 3).map((p) => ({ title: p.name, url: '', host: 'maps.flisk.si', kind: 'place', text: [p.kind, p.address].filter(Boolean).join(', '), place: p })),
  ].map((s, i) => ({ n: i + 1, ...s }));
  const list = sources.map((s) => `[${s.n}] ${s.title}${s.kind === 'place' ? ' (a place on the map)' : ''}\n${s.kind === 'web' ? `${s.url}\n` : ''}${String(s.text ?? '').slice(0, 600)}`).join('\n\n');
  return { sources, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Query: <query>${String(q).slice(0, 300)}</query>\n\n<sources>\n${list}\n</sources>` }] };
}

// The model is told to cite every line; a bullet that cites nothing is a guess, so it is dropped from the final answer.
export function keepCited(text) {
  return String(text)
    .split('\n')
    .filter((l) => !/^\s*[-*•]\s+/.test(l) || /\[\d{1,2}\]/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Workers AI streams "data: {...}" lines: {"response":"tok"} on most models, OpenAI-style choices on some.
// glm-4.7-flash thinks before it answers, and with thinking on it spent all MAX_TOKENS on `reasoning_content` and wrote
// nothing. Its chat template takes enable_thinking: false. Other models do not get the option.
export const modelOptions = (model) => (/glm/i.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {});

// Reads a Workers AI stream (SSE lines) and returns the answer text; each piece is passed to onPiece as it comes.
async function readAnswer(stream, onPiece) {
  let text = '';
  let buf = '';
  const reader = stream.getReader();
  const dec = new TextDecoder();
  const take = async (line) => {
    const t = pieceOf(line);
    if (t) {
      text += t;
      await onPiece(t);
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) await take(line);
  }
  if (buf) await take(buf);
  return text;
}

export function pieceOf(line) {
  const m = /^data:\s*(.*)$/.exec(line.trim());
  if (!m || m[1] === '[DONE]') return '';
  try {
    const j = JSON.parse(m[1]);
    return String(j.response ?? j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.text ?? '');
  } catch {
    return '';
  }
}

const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const cacheKey = (q) => new Request(`https://search.flisk.si/cache/overview/v5?q=${encodeURIComponent(q.toLowerCase())}`);

export { isQuota };

export function overviewResponse(query, env = {}, { cachedOnly = false, fetch = globalThis.fetch, cache = globalThis.caches?.default, waitUntil = () => {}, searx = null } = {}) {
  const q = cleanQuery(query);
  const enc = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const send = (name, data) => w.write(enc.encode(event(name, data))).catch(() => {});

  const work = (async () => {
    try {
      if (!q) return send('error', { message: 'Type something to search for.' });
      const hit = await cache?.match(cacheKey(q)).catch(() => null);
      const saved = await hit?.json();
      if (saved) await readRules(fetch);
      if (saved && !saved.sources.some((s) => isBlocked(s.url))) { // written from a site that was blocked since: not shown again
        await send('sources', saved.sources);
        await send('delta', { t: saved.text });
        return send('done', { cached: true });
      }
      // Only look at what is kept: costs no neurons. The page asks this way first and shows a button when nothing is kept.
      if (cachedOnly) return send('idle', {});
      if (!env.AI?.run) return send('error', { message: 'The AI overview is not available here.' });
      await send('step', { text: 'Searching the web' });
      const [webR, places] = await Promise.all([searchWeb(q, { fetch, cache, searx, db: env.DB }).catch(() => ({})), searchPlaces(q, { fetch, cache }).catch(() => [])]);
      const web = bestSources((webR.results || []).filter((r) => !r.matchesOnly)); // pages about another town would make a wrong overview
      if (!web.length && !places.length) {
        if (webR.error === 'upstream_unavailable') return send('error', { message: 'Search sources are unavailable right now. Try again.', retryable: true });
        return send('error', { message: 'Nothing to base an overview on.' });
      }
      const p0 = places[0];
      const about = p0 ? await placeDetails({ osm: p0.osm, name: p0.name, town: p0.town, lat: p0.lat, lon: p0.lon }, { fetch, cache, searx, db: env.DB }).catch(() => null) : null;
      const { sources, messages } = buildPrompt(q, web, places, about);
      await send('step', { text: `Reading ${sources.length} source${sources.length === 1 ? '' : 's'}` });
      await send('sources', sources.map(({ text, place, ...s }) => ({ ...s, ...(place ? { lat: place.lat, lon: place.lon } : {}) })));
      await send('step', { text: 'Writing the overview' });
      const ai = sharedAI(env, { waitUntil }); // stops at this site's share of the allowance (share.js)
      const why = [];
      let text = '';
      // A model whose stream ends with no answer counts as failed too: the next one gets the question.
      for (const model of [env.OVERVIEW_MODEL || OVERVIEW_MODEL, ...FALLBACK_MODELS]) {
        let stream = null;
        try {
          stream = await ai.run(model, { messages, stream: true, max_tokens: MAX_TOKENS, temperature: 0.1, ...modelOptions(model) });
        } catch (e) {
          why.push(`${model.split('/').pop()}: ${String(e?.message || e).slice(0, 110)}`);
          console.error('overview model failed', why[why.length - 1]);
          if (isQuota(e?.message)) break; // the allowance is the account's, not the model's: the others would fail the same way
          continue;
        }
        if (!stream) continue;
        text = await readAnswer(stream, (t) => send('delta', { t: scrubText(t) }));
        if (text.trim()) break;
        why.push(`${model.split('/').pop()}: empty answer`);
        console.error('overview model failed', why[why.length - 1]);
      }
      if (!text.trim() && why.length) { const reason = why.join(' | ').slice(0, 600); return send('error', { message: isQuota(reason) ? 'quota' : 'The AI overview did not come this time.', reason }); }
      text = keepCited(scrubText(text));
      if (!text) return send('error', { message: 'The AI overview did not come this time.' });
      await send('final', { t: text }); // the answer as kept: bullets without a source are gone
      await send('done', {});
      const keep = { sources: sources.map(({ text: _t, place, ...s }) => ({ ...s, ...(place ? { lat: place.lat, lon: place.lon } : {}) })), text };
      await cache?.put(cacheKey(q), new Response(JSON.stringify(keep), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` } })).catch(() => {});
    } catch (e) {
      console.error('overview failed', String(e?.message || e).slice(0, 200));
      await send('error', { message: 'The AI overview did not come this time.', reason: String(e?.message || e).slice(0, 160) });
    } finally {
      await w.close().catch(() => {});
    }
  })();
  waitUntil(work);
  return new Response(readable, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

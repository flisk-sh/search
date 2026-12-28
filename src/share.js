// This site's share of the account's free Workers AI allowance. Cloudflare gives the whole account 10,000 neurons a day
// (reset at 00:00 UTC), and every Flisk service on it draws from the same pot: on 2026-12-25 the pot was empty before noon
// and AI overviews could not be written. So each service stops at its own share (AI_SHARE_NEURONS in wrangler.toml).
// One SQLite-backed Durable Object keeps one number per day and nothing else: no query, no address.

// Neurons per token, [in, out], from https://developers.cloudflare.com/workers-ai/platform/pricing/
const RATES = {
  '@cf/zai-org/glm-4.7-flash': [0.0055, 0.0364],
  '@cf/ibm-granite/granite-4.0-h-micro': [0.001542, 0.010158],
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': [0.026668, 0.204805],
  '@cf/mistralai/mistral-small-3.1-24b-instruct': [0.031876, 0.050488],
  '@cf/baai/bge-m3': [0.001075, 0],
};
const DEAREST = [0.06, 0.290909]; // a model without a price here is counted high, so a new one cannot overspend unseen

const tokens = (chars) => Math.ceil(chars / 3); // about 4 characters a token in English, fewer in other scripts

const TYPICAL_ANSWER = 300; // tokens: most answers stop well before max_tokens

// What a call will about cost. It is counted before the call, and corrected when the answer says what it used.
export function aboutNeurons(model, { messages = [], text = [], max_tokens: max = TYPICAL_ANSWER } = {}) {
  const [perIn, perOut] = RATES[model] ?? DEAREST;
  return tokens([...messages.map((m) => String(m.content ?? '')), ...text].reduce((n, t) => n + t.length, 0)) * perIn + Math.min(max, TYPICAL_ANSWER) * perOut;
}

// What it did cost, when the answer says how many tokens it used.
function spentNeurons(model, answer) {
  const { prompt_tokens: read, completion_tokens: wrote } = answer?.usage ?? {};
  if (!Number.isFinite(read) || !Number.isFinite(wrote)) return undefined;
  const [perIn, perOut] = RATES[model] ?? DEAREST;
  return read * perIn + wrote * perOut;
}

// Passes a streamed answer on unchanged and reports the token counts from its last lines, if it has them.
function watchUsage(stream, report) {
  const dec = new TextDecoder();
  let tail = '';
  return stream.pipeThrough(new TransformStream({
    transform(chunk, out) {
      tail = (tail + dec.decode(chunk, { stream: true })).slice(-2000);
      out.enqueue(chunk);
    },
    async flush() {
      const last = [...tail.matchAll(/"usage":(\{[^{}]*)/g)].pop()?.[1] ?? '';
      const count = (name) => Number(new RegExp(`"${name}":(\\d+)`).exec(last)?.[1] ?? NaN);
      await report({ usage: { prompt_tokens: count('prompt_tokens'), completion_tokens: count('completion_tokens') } });
    },
  }));
}

export class AiShare {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS spent (day TEXT PRIMARY KEY, neurons REAL NOT NULL)');
    this.answered = new Map(); // id of a request -> what it was told, for one that is sent again because the answer was lost
  }

  // POST { id, day, neurons, budget? }: adds `neurons` to the day (negative gives some back). With a budget, a day that has reached
  // it is refused, so a day can end over its budget by about one call. An object handles one request at a time.
  async fetch(request) {
    const { id, day, neurons, budget } = await request.json();
    if (this.answered.has(id)) return Response.json({ ok: this.answered.get(id) });
    const [row] = this.sql.exec('SELECT neurons FROM spent WHERE day = ?', day);
    const used = row?.neurons ?? 0;
    const ok = !(budget !== undefined && used >= budget);
    if (id) {
      this.answered.set(id, ok);
      if (this.answered.size > 100) this.answered.delete(this.answered.keys().next().value);
    }
    if (!ok) return Response.json({ ok });
    this.sql.exec('INSERT INTO spent (day, neurons) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET neurons = excluded.neurons', day, Math.max(0, used + neurons));
    this.sql.exec('DELETE FROM spent WHERE day < ?', day);
    return Response.json({ ok: true });
  }
}

export const isQuota = (e) => /\b(4006|3036)\b|daily free allocation/i.test(String(e?.message ?? e));

// Workers AI behind the share: the same run(), which throws once today's share is used up.
// Without the binding or a budget (tests, a local run) the calls are not counted.
export function sharedAI(env, { waitUntil = () => {}, now = Date.now } = {}) {
  const { AI: ai, AI_SHARE: namespace } = env;
  const budget = Number(env.AI_SHARE_NEURONS);
  if (!ai?.run || !namespace || !(budget > 0)) return ai;
  const post = async (body) => {
    // A new stub each time: the one whose connection dropped stays broken.
    const res = await namespace.get(namespace.idFromName('share')).fetch('https://share/', { method: 'POST', body: JSON.stringify(body) });
    return (await res.json()).ok !== false;
  };
  const ask = async (request) => {
    const body = { id: crypto.randomUUID(), ...request }; // the same id both times, so it is counted once
    try {
      // The connection to the counter can drop, so it is asked once more. Not when the call gives neurons back: a counter
      // that restarted has forgotten the id, and the day must rather be counted high than low.
      return await post(body).catch((e) => (body.neurons < 0 ? Promise.reject(e) : post(body)));
    } catch (e) {
      console.error(`share: not counted: ${e?.message || e}`);
      return true; // a counter that is down must not stop overviews: Cloudflare's own limit still holds
    }
  };
  const run = async (model, input) => {
    const day = new Date(now()).toISOString().slice(0, 10);
    const about = aboutNeurons(model, input);
    if (!(await ask({ day, neurons: about, budget }))) throw new Error("this site's share of the daily free allocation is used up");
    const settle = (spent) => ask({ day, neurons: spent - about });
    let answer;
    try {
      answer = await ai.run(model, input);
    } catch (e) {
      await settle(0); // a call that failed cost nothing
      throw e;
    }
    if (typeof answer?.pipeThrough === 'function') return watchUsage(answer, (r) => settle(spentNeurons(model, r) ?? about));
    await settle(spentNeurons(model, answer) ?? about);
    return answer;
  };
  return {
    // waitUntil: a call that the page stopped waiting for is still corrected when it ends.
    run: (model, input) => {
      const work = run(model, input);
      waitUntil(work.catch(() => {}));
      return work;
    },
  };
}

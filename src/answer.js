// POST /v1/answer (docs/adr/0007): an answer with its sources. Search finds and reads the pages. Flisk Inference writes the answer, as one of
// the free chat requests of the person whose key called, with a signed call for this one thing (flisk-sh/connectors ADR 0172).
import { ApiError } from './api-error.js';
import { nextDay } from './keys.js';
import { ANSWER } from './prompts.js';
import { newestKey, signServiceJwt } from './service-jwt.js';

const INFERENCE = 'https://inference.flisk.si';
const MODEL = 'flisk-wolf-chat';
const MAX_TOKENS = 1200; // the model also thinks a little in them
const WAIT_MS = 60_000; // as long as Chat waits: a busy day has two tries behind it
const PAGE_CHARS = 1500;

const off = (message, seconds) => new ApiError(503, 'no_answer', message, { hint: 'POST /v1/search gives the pages without a written answer.', headers: { 'retry-after': String(seconds) } });

export function answerPrompt(query, pages) {
  const list = pages.map((p, i) => `[S${i + 1}] ${p.title}\n${p.url}\n${(p.highlights ?? []).join('\n').slice(0, PAGE_CHARS)}`).join('\n\n');
  return [{ role: 'system', content: ANSWER }, { role: 'user', content: `Question: <question>${query}</question>\n\n<sources>\n${list}\n</sources>` }];
}

// The model marks a source as [S1], because [1] is also an array index or a footnote of a page. One that writes [1] all the same is
// understood, but not directly after a word, as in list[1].
const MARKED = /\s?\[S\d{1,2}(?:\s*[,;]\s*S?\d{1,2})*\]/g;
const PLAIN = /(?:\s|(?<=[.,;:!?\])]))\[\d{1,2}(?:\s*[,;]\s*\d{1,2})*\]/g;

/** The words, and the pages they name, numbered from 1 in the order in which they are named. */
export function withCitations(text, pages) {
  const order = [];
  const answer = text.replace(text.search(MARKED) >= 0 ? MARKED : PLAIN, (mark) => {
    const named = mark.match(/\d+/g).map((n) => Number(n) - 1).filter((at) => pages[at]);
    for (const at of named) if (!order.includes(at)) order.push(at);
    return named.length ? (/^\s/.test(mark) ? mark[0] : '') + named.map((at) => `[${order.indexOf(at) + 1}]`).join('') : '';
  });
  return { answer: answer.trim(), citations: order.map((at, i) => ({ number: i + 1, title: pages[at].title, url: pages[at].url, publishedDate: pages[at].publishedDate, source: pages[at].source })) };
}

/** Asks Inference with the question and the passages. Neither side keeps them. When its own models are used up, Inference asks free ones on OpenRouter. */
export async function writeAnswer(query, pages, { env, userId, now, fetch }) {
  const key = newestKey(env);
  if (!key) throw off('Written answers are not ready yet.', 3600);
  let res;
  let said;
  try {
    // Search knows a person only by GitHub's number, and that is what Inference counts by. The name is Search's own.
    const jwt = await signServiceJwt({ iss: 'search', kid: key.kid, aud: INFERENCE, login: 'flisk-search', githubId: userId, action: 'answer', why: 'person' }, key.privateKey, Date.now() / 1000); // reading the pages took a while, and a token lasts a minute
    res = await fetch(`${INFERENCE}/v1/chat/completions`, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(WAIT_MS),
      headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json', 'user-agent': 'flisk-search' },
      body: JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, messages: answerPrompt(query, pages) }),
    });
    said = await res.json();
  } catch (e) {
    console.error('answer', e instanceof Error ? e.name : 'failed');
    throw off('The model that writes answers did not answer. Try again in a minute.', 60);
  }
  const untilTomorrow = Math.max(1, Math.ceil((nextDay(now) - now) / 1000));
  if (res.status === 429 && said?.error?.code === 'person_limit_reached') {
    throw new ApiError(429, 'answer_limit', 'Your free answers of today are used up.', { hint: 'They are the free chat requests of your account on Flisk Inference, and start again at 00:00 UTC. POST /v1/search still works.', headers: { 'retry-after': String(untilTomorrow) } });
  }
  if (res.status === 429 && said?.error?.code === 'rate_limited') throw new ApiError(429, 'too_fast', 'Too many answers in a minute. Try again in a minute.', { headers: { 'retry-after': '60' } });
  if (!res.ok) {
    console.error('answer', res.status);
    throw off(res.status === 429 ? 'The free answers that everybody shares are used up for now.' : 'The model that writes answers did not answer. Try again in a minute.', res.status === 429 ? 3600 : 60);
  }
  const { message, finish_reason: end } = said?.choices?.[0] ?? {};
  if (end === 'length') throw off('The answer did not come to its end. Ask for something smaller.', 60);
  // Without links and pictures: a page could have told the model to write one.
  const text = String(message?.content ?? '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  if (!text) throw off('The model that writes answers gave no words. Try again.', 60);
  return withCitations(text, pages);
}

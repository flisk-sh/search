// The site's share of the account's free Workers AI allowance (src/share.js).
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { OVERVIEW_MODEL, overviewResponse } from '../src/overview.js';
import { AiShare, isQuota, aboutNeurons, sharedAI } from '../src/share.js';

// The real AiShare class on a real SQLite database, behind the shape of a Durable Object namespace.
const fakeShare = () => {
  const db = new Database(':memory:');
  const object = new AiShare({ storage: { sql: { exec: (q, ...args) => db.query(q).all(...args) } } });
  return {
    spent: (day) => db.query('SELECT neurons FROM spent WHERE day = ?').get(day)?.neurons ?? 0,
    idFromName: (name) => name,
    get: () => ({ fetch: (url, init) => object.fetch(new Request(url, init)) }),
  };
};
const input = { messages: [{ role: 'user', content: 'a'.repeat(3000) }], max_tokens: 320, stream: true };
const about = aboutNeurons(OVERVIEW_MODEL, input);
const stream = () => new Response('data: {"response":"Ljubljana [1]"}\n\ndata: [DONE]\n\n').body;

test('overviews stop at the share, and start again the next day', async () => {
  let calls = 0;
  let now = Date.parse('2026-12-25T10:00:00Z');
  const AI_SHARE = fakeShare();
  const ai = sharedAI({ AI: { run: async () => (calls++, stream()) }, AI_SHARE, AI_SHARE_NEURONS: String(about * 0.5) }, { now: () => now });
  await ai.run(OVERVIEW_MODEL, input);
  const refused = await ai.run(OVERVIEW_MODEL, input).catch((e) => e);
  expect(isQuota(refused)).toBe(true);
  expect(calls).toBe(1);
  expect(AI_SHARE.spent('2026-12-25')).toBeCloseTo(about); // this stream says nothing about its tokens
  now = Date.parse('2026-12-26T00:00:01Z');
  await ai.run(OVERVIEW_MODEL, input);
  expect(calls).toBe(2);
});

test('a call that failed is not counted', async () => {
  const AI_SHARE = fakeShare();
  const ai = sharedAI({ AI: { run: async () => { throw new Error('down'); } }, AI_SHARE, AI_SHARE_NEURONS: '500' });
  await expect(ai.run(OVERVIEW_MODEL, input)).rejects.toThrow('down');
  expect(AI_SHARE.spent(new Date().toISOString().slice(0, 10))).toBe(0);
});

test('the page gets the "allowance used up" answer, and no model is called', async () => {
  let calls = 0;
  const env = { AI: { run: async () => (calls++, stream()) }, AI_SHARE: fakeShare(), AI_SHARE_NEURONS: '1' };
  await sharedAI(env).run(OVERVIEW_MODEL, input); // reaches the share
  calls = 0;
  const fetch = async (u) => (String(u).includes('wikipedia') ? Response.json({ query: { search: [{ title: 'Kiro', snippet: 'Kiro IDE kiro' }] } }) : Response.json({}));
  const text = await overviewResponse('kiro', env, { fetch, cache: null }).text();
  expect(text).toContain('"message":"quota"');
  expect(calls).toBe(0);
});

test('a stream reaches the page unchanged and is counted by its last line', async () => {
  const text = 'data: {"response":"Hi"}\n\ndata: {"response":"","usage":{"prompt_tokens":1000,"completion_tokens":100}}\n\ndata: [DONE]\n\n';
  const AI_SHARE = fakeShare();
  const ai = sharedAI({ AI: { run: async () => new Response(text).body }, AI_SHARE, AI_SHARE_NEURONS: '500' });
  expect(await new Response(await ai.run(OVERVIEW_MODEL, input)).text()).toBe(text);
  expect(AI_SHARE.spent(new Date().toISOString().slice(0, 10))).toBeCloseTo(9.14);
});

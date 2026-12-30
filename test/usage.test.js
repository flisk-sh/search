// What Flisk Usage is told: one count for each call that stays counted, and nothing about what was asked.
import { expect, spyOn, test } from 'bun:test';
import { ApiError } from '../src/api-error.js';
import { createKey } from '../src/keys.js';
import { counted, handleApi } from '../src/v1.js';
import { fakeD1 } from './d1.js';

const NOW = Date.parse('2026-12-31T10:00:00Z');
async function run(work, { report = async () => ({ ok: true }), usage = true } = {}) {
  const told = [];
  const later = [];
  const env = { DB: fakeD1(), ...(usage ? { USAGE: { report: (r) => { told.push(...r); return report(); } } } : {}) };
  const out = await counted(env, 7, 'key', work, NOW, (p) => later.push(p)).catch((e) => e);
  await Promise.all(later);
  return { told, out };
}
const refused = (status) => async () => { throw new ApiError(status, 'x', 'x'); };

test('a counted call is told once, with the person and nothing that was asked', async () => {
  const { told, out } = await run(async () => 'found');
  expect(out).toBe('found');
  expect(told).toEqual([{ id: expect.any(String), person: 7, at: NOW, meter: 'calls', amount: 1, pays: 'flisk' }]);
});

test('a call that is given back is not told, one that stays counted is', async () => {
  expect((await run(refused(503))).told).toEqual([]);
  expect((await run(async () => { throw new Error('broken'); })).told).toEqual([]);
  expect((await run(refused(429))).told).toHaveLength(1);
});

test('the call answers without Usage, and when Usage refuses, fails or never answers', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  expect((await run(async () => 1, { usage: false })).out).toBe(1);
  expect((await run(async () => 1, { report: async () => ({ ok: false, error: 'no' }) })).out).toBe(1);
  expect((await run(async () => 1, { report: async () => { throw new Error('down'); } })).out).toBe(1);
  expect(warn).toHaveBeenCalledTimes(2);
  warn.mockRestore();
  const later = [];
  const env = { DB: fakeD1(), USAGE: { report: () => new Promise(() => {}) } };
  expect(await counted(env, 7, 'key', async () => 1, NOW, (p) => later.push(p))).toBe(1);
  expect(later).toHaveLength(1);
});

test('a call of the API reaches Usage, and a free one does not', async () => {
  const told = [];
  const DB = fakeD1();
  const { key } = await createKey(DB, 7, 'app', NOW);
  const env = { DB, USAGE: { report: async (r) => { told.push(...r); return { ok: true }; } } };
  const deps = { fetch: async () => Response.json({}), cache: null, waitUntil: (p) => p };
  const call = (path, method, body) => handleApi(new Request(`https://search.flisk.si${path}`, { method, headers: { authorization: `Bearer ${key}` }, body }), env, deps, NOW);
  await call('/v1/usage', 'GET');
  expect(told).toEqual([]);
  expect((await call('/v1/contents', 'POST', JSON.stringify({ urls: ['http://127.0.0.1/'] }))).status).toBe(200);
  expect(told).toHaveLength(1);
});

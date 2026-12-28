// Search by meaning in our own index, with a model made up of a few words: a word and its synonym point the same way.
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { addVectors, alike, MODEL, nearPages, pack, PROBES, withNear } from '../src/meaning.js';
import { removePage, removeSite } from '../src/pages.js';
import { Reader, VECTORS_A_DAY } from '../src/reader.js';
import { aboutNeurons } from '../src/share.js';
import { searchWeb } from '../src/web.js';
import { fakeD1 } from './d1.js';

const TOPICS = [['parcel', 'package'], ['send', 'ship'], ['kite', 'glider'], ['soup', 'broth']];
const vectorOf = (text) => Array.from({ length: 1024 }, (_, i) => (TOPICS[i % 4].some((w) => text.toLowerCase().includes(w)) ? 1 : -0.5) * (1 + (i % 7) / 10));
const model = () => { const it = { asked: [], run: async (name, { text }) => { expect(name).toBe(MODEL); it.asked.push(...text); return { shape: [text.length, 1024], data: text.map(vectorOf) }; } }; return it; };
function pages(...titles) {
  const DB = fakeD1();
  DB.raw.run("INSERT INTO search_sites (id, prefix, kind, added_at, map_at) VALUES (1, 'https://a.com/', 'own', '', '9999')");
  const add = (t) => DB.raw.run("INSERT INTO search_pages (site_id, url, state, title, body, hash, next_at) VALUES (1, ?, 'in', ?, ?, ?, '9999')", [`https://a.com/${t.replaceAll(' ', '-')}`, t, `${t}.`, t]);
  const words = (id, what = '') => DB.raw.run(what ? "INSERT INTO search_page_words (search_page_words, rowid, title, description, body) SELECT 'delete', * FROM search_pages_in WHERE id = ?" : 'INSERT INTO search_page_words (rowid, title, description, body) SELECT * FROM search_pages_in WHERE id = ?', [id]);
  titles.forEach((title, i) => { add(title); words(i + 1); });
  return { DB, add, words };
}

test('a question in other words finds the page, and one about something else does not', async () => {
  const { DB } = pages('Ship a package', 'Fly a glider');
  const ai = model();
  expect(await addVectors(DB, ai)).toBe(2);
  expect((await nearPages(DB, ai, 'send a parcel')).map((p) => p.title)).toEqual(['Ship a package']);
  expect(await nearPages(DB, ai, 'hot broth')).toEqual([]);
  expect(await nearPages(DB, ai, 'send a parcel', { isWanted: () => false })).toEqual([]);
});

test('what is kept is close to what the model gave', () => {
  const [a, b] = ['send a parcel', 'fly a kite'].map(vectorOf);
  const { nums, bits } = pack(a);
  expect(Buffer.from(bits, 'base64')).toHaveLength(128);
  const back = new Int8Array(Buffer.from(nums, 'base64'));
  expect(alike(back, a)).toBeGreaterThan(0.999);
  expect(Math.abs(alike(back, b) - alike(a, b))).toBeLessThan(0.01);
});

test('a search in some sites only looks at their pages, however many others are nearer', async () => {
  const { DB } = pages(...Array.from({ length: 40 }, (_, i) => `Ship a package ${i}`));
  DB.raw.run("INSERT INTO search_pages (site_id, url, state, title, body, hash, next_at) VALUES (1, 'https://b.com/x', 'in', 'Ship a package and a glider', '', 'b', '9999')");
  const ai = model();
  while (await addVectors(DB, ai));
  expect((await nearPages(DB, ai, 'send a parcel', { isWanted: (u) => u.startsWith('https://b.com/') })).map((p) => p.url)).toEqual(['https://b.com/x']);
});

test('a text that breaks the model does not stop the others', async () => {
  const { DB } = pages('Ship a package', 'Bad page', 'Fly a glider');
  const ai = model();
  const run = async (name, input) => { if (input.text.some((t) => t.includes('Bad'))) throw new Error('invalid input'); return ai.run(name, input); };
  expect([await addVectors(DB, { run }), await addVectors(DB, { run })]).toEqual([3, 0]);
  expect((await nearPages(DB, ai, 'fly a kite')).map((p) => p.title)).toEqual(['Fly a glider']);
  const down = pages('Ship a package', 'Fly a glider').DB;
  await expect(addVectors(down, { run: async () => { throw new Error('down'); } })).rejects.toThrow('down');
  expect(down.raw.query('SELECT COUNT(*) AS n FROM search_vectors').get().n).toBe(0);
});

test('a page gets numbers once, new ones for a new text, and loses them when it leaves', async () => {
  const { DB, words } = pages('Ship a package', 'Fly a glider');
  const ai = model();
  await addVectors(DB, ai);
  expect([await addVectors(DB, ai), ai.asked.length]).toEqual([0, 2]);
  words(1, 'delete');
  DB.raw.run("UPDATE search_pages SET title = 'Hot soup', body = '', hash = 'new' WHERE id = 1");
  words(1);
  await removePage(DB, DB.raw.query('SELECT * FROM search_pages WHERE id = 2').get(), Date.now());
  expect(DB.raw.query('SELECT page_id FROM search_vectors').all()).toEqual([{ page_id: 1 }]);
  expect((await nearPages(DB, ai, 'send a parcel'))).toEqual([]); // the numbers of a text that is gone
  expect([await addVectors(DB, ai), await addVectors(DB, ai)]).toEqual([1, 0]);
  expect(DB.raw.query('SELECT page_id, hash FROM search_vectors').all()).toEqual([{ page_id: 1, hash: 'new' }]);
  await removeSite(DB, 1);
  expect(DB.raw.query('SELECT page_id FROM search_vectors').all()).toEqual([]);
});

test('in an answer they come after the first three, and never twice', () => {
  const r = (n) => ({ url: `https://${n}.com/` });
  const same = (a, b) => a === b;
  const order = (ranked, near, limit) => withNear(ranked.map(r), near.map(r), same, limit).map((x) => new URL(x.url).hostname[0]).join('');
  expect(order(['a', 'b', 'c', 'd'], ['b', 'x'], 4)).toBe('abcx');
  expect(order([], ['x'], 4)).toBe('x');
  const on = (p) => ({ url: `https://x.com/${p}` });
  expect(withNear([on(1)], [on(2), on(3), r('y')], same, 9).map((x) => x.url)).toEqual(['https://x.com/1', 'https://x.com/2', 'https://y.com/']); // two of one site
});

test('a mistyped code is still looked for in its other spelling', async () => {
  const { DB } = pages('Ship a package');
  const ai = model();
  await addVectors(DB, ai);
  const fetch = async (u) => (/hn\.algolia/.test(u) && /f3a/i.test(decodeURIComponent(u)) ? Response.json({ hits: [{ title: 'F3A parcel gun', url: 'https://n.com/' }] }) : Response.json({}));
  const got = await searchWeb('3fa parcel', { fetch, cache: null, db: DB, near: { run: async (_, { text }) => ({ data: text.map(() => vectorOf('ship a package')) }) } });
  expect([got.shownFor, got.results.map((x) => x.url)]).toEqual(['f3a parcel', ['https://n.com/', 'https://a.com/Ship-a-package']]);
});

test('an answer has them only when a model is given, and does not wait for one that fails', async () => {
  const { DB } = pages('Ship a package');
  const ai = model();
  await addVectors(DB, ai);
  const ask = (near) => searchWeb('send parcel', { fetch: async () => new Response('{}'), cache: null, db: DB, near, only: ['flisk'] });
  expect((await ask(null)).results).toBeUndefined();
  expect((await ask(ai)).results).toEqual([{ title: 'Ship a package', url: 'https://a.com/Ship-a-package', snippet: 'Ship a package.', source: 'flisk' }]);
  expect((await ask({ run: async () => { throw new Error('used up'); } })).results).toBeUndefined();
});

test('/api/index?probe=1 measures fixed questions, and the page of results has these pages only when it is on', async () => {
  const { DB } = pages('Ship a package');
  const AI = model();
  await addVectors(DB, AI);
  const get = async (path, env) => { const res = await handle(new Request(`https://search.flisk.si${path}`), { DB, AI, ...env }, { cache: null, fetch: async () => new Response('{}') }); return res.json(); };
  const { probes } = await get('/api/index?probe=1');
  expect(probes.map((p) => p.question)).toEqual(PROBES);
  expect(probes[0].near).toEqual([{ url: 'https://a.com/Ship-a-package', alike: expect.any(Number) }]);
  expect((await get('/api/index')).byMeaning).toBe(1);
  expect((await get('/api/search?q=send+parcel')).web).toEqual([]);
  expect((await get('/api/search?q=send+parcel', { MEANING: 'on' })).web).toHaveLength(1);
});

test('the reader gives numbers when nothing waits to be read, up to a limit for the day', async () => {
  const { DB, add } = pages();
  for (let i = 0; i < 20; i++) add(`Page ${i}`);
  let now = Date.parse('2026-12-27T12:00:00Z');
  const kept = new Map([['apps', Infinity]]);
  let alarm = null;
  const storage = { get: async (k) => kept.get(k), put: async (k, v) => { kept.set(k, v); }, getAlarm: async () => null, setAlarm: async (t) => { alarm = t; } };
  const ai = model();
  const reader = new Reader({ storage }, { DB }, { now: () => now, ai, fetch: async () => new Response('', { status: 404 }) });
  const count = () => DB.raw.query('SELECT COUNT(*) AS n FROM search_vectors').get().n;
  await reader.alarm();
  expect([count(), alarm - now]).toEqual([8, 1000]);
  for (let i = 0; i < 3; i++) { now = alarm; await reader.alarm(); }
  expect([count(), alarm - now > 3_600_000]).toEqual([20, true]);
  expect(kept.get('vectors')).toEqual({ day: '2026-12-27', made: 20 });
  add('One more');
  kept.set('vectors', { day: '2026-12-27', made: VECTORS_A_DAY });
  await reader.alarm();
  expect(count()).toBe(20);
});

test('the cost of the model is counted from the length of the texts', () => {
  expect(aboutNeurons(MODEL, { text: ['x'.repeat(3000), 'y'.repeat(3000)] })).toBeCloseTo(2.15);
});

test('a slow lookup does not hold up the answer, is not an error, and is kept for the next ask', async () => {
  const { DB } = pages('Ship a package');
  await addVectors(DB, model());
  const cache = new Map();
  const store = { match: async (k) => cache.get(k.url)?.clone(), put: async (k, r) => void cache.set(k.url, r) };
  const slowly = { run: (_, { text }) => new Promise((done) => setTimeout(done, 1700, { data: text.map(() => vectorOf('ship a package')) })) };
  const later = [], errors = [], wrote = console.error;
  console.error = (...a) => errors.push(a);
  try {
    const got = await searchWeb('3fa parcel', { fetch: async () => new Response('{}'), cache: store, db: DB, near: slowly, waitUntil: (p) => later.push(p), only: ['flisk'] });
    expect(got.results ?? []).toEqual([]);
    await Promise.all(later);
    expect([...cache.keys()].some((k) => k.includes('/cache/near/'))).toBe(true);
    expect(errors).toEqual([]);
  } finally { console.error = wrote; }
});

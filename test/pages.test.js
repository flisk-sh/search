// Our own index (docs/adr/0008): what goes in, what stays out and why, and what a question finds.
import { expect, spyOn, test } from 'bun:test';
import { headOf, lookAt, mapOf, pageOf, tagsOf } from '../src/index-page.js';
import { handle } from '../src/index.js';
import { OWN_SITES } from '../src/own-sites.js';
import { addSites, findPages, indexSize, setOwnSites, step } from '../src/pages.js';
import { PAGES_A_DAY, Reader } from '../src/reader.js';
import { searchWeb } from '../src/web.js';
import { fakeD1 } from './d1.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-27T12:00:00Z');
const A = 'https://a.com/';
const page = (title, text, head = '') => () => new Response(`<html lang="en-GB"><head><title>${title}</title>${head}</head><body><main>${text}</main></body></html>`, { headers: { 'content-type': 'text/html' } });
const xml = (body) => () => new Response(body, { headers: { 'content-type': 'application/xml' } });
const urls = (...list) => xml(`<urlset>${list.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`);
/** `pages` can be changed while the test runs. */
const web = (pages) => ({ resolve: async () => ['93.184.216.34'], cache: null, fetch: async (url) => pages[url]?.() ?? new Response('', { status: 404 }) });
async function site(pages) {
  const db = fakeD1();
  const deps = web(pages);
  await addSites(db, [A], 'own', NOW);
  /** Works until nothing is due at that time. */
  const run = async (now = NOW) => { let n = 0; while ((await step(db, now, { ...deps, fetch: (u) => deps.fetch(u), memo: new Map() })).did) if (++n > 300) throw new Error('it never ends'); return n; };
  const all = () => Object.fromEntries(db.raw.query('SELECT url, state, reason FROM search_pages').all().map((r) => [r.url, r.reason ?? r.state]));
  const isSound = () => db.raw.exec("INSERT INTO search_page_words (search_page_words, rank) VALUES ('integrity-check', 1)");
  return { db, deps, run, all, isSound };
}
const found = async (db, q, o) => (await findPages(db, q, o)).map((r) => r.url);

test('a site with a sitemap: its pages go in, and a question finds them', async () => {
  const s = await site({
    [`${A}robots.txt`]: () => new Response('Sitemap: https://a.com/maps.xml'),
    [`${A}maps.xml`]: xml('<sitemapindex><sitemap><loc>https://a.com/one.xml</loc></sitemap></sitemapindex>'),
    [`${A}one.xml`]: urls('https://a.com/tides', 'https://b.com/else', 'https://a.com/file.pdf', 'https://a.com/x?a=1&amp;b=2'),
    [A]: page('Home of Ada', 'Welcome to the harbour. <a href="/hidden">more</a>'),
    [`${A}tides`]: page('Tides', 'When the water of the harbour is high.', '<meta name="description" content="High water, every day.">'),
    [`${A}x?a=1&b=2`]: page('Boats', 'A list of boats.'),
  });
  await s.run();
  expect(s.all()).toEqual({ [A]: 'in', [`${A}tides`]: 'in', [`${A}x?a=1&b=2`]: 'in' });
  expect(await indexSize(s.db)).toEqual({ sites: 1, pages: { in: 3, waiting: 0, out: 0 }, byMeaning: 0 });
  expect(await findPages(s.db, 'tides')).toEqual([{ url: `${A}tides`, title: 'Tides', snippet: 'High water, every day.', words: ['tides'] }]);
  expect((await findPages(s.db, 'harbour high'))[0].snippet).toBe('When the water of the harbour is high.');
  expect(await found(s.db, 'harbour boats')).toEqual([]);
  s.isSound();
});

test('without a sitemap it follows the links of the site itself', async () => {
  const s = await site({ [A]: page('Home', '<a href="/b#top">b</a><a href="https://c.com/">c</a><a href="?p=2">2</a>'), [`${A}b`]: page('B', '<a href="/c/">c</a>'), [`${A}c/`]: page('C', 'end') });
  await s.run();
  expect(s.all()).toEqual({ [A]: 'in', [`${A}b`]: 'in', [`${A}c/`]: 'in' });
});

test('a site has at most 100 pages', async () => {
  const s = await site({ [`${A}sitemap.xml`]: urls(...Array.from({ length: 150 }, (_, i) => `${A}p${i}`)) });
  await s.run();
  expect(Object.keys(s.all())).toHaveLength(100);
});

test('what stays out, and why', async () => {
  const s = await site({
    [`${A}robots.txt`]: () => new Response('User-agent: *\nDisallow: /secret'),
    [`${A}sitemap.xml`]: urls(...['secret', 'noindex', 'header', 'copy', 'twin', 'moved', 'away', 'gone', 'down'].map((p) => A + p)),
    [A]: page('Home', 'The first page.'),
    [`${A}noindex`]: page('N', 'text', "<meta content='NOINDEX, follow' name=robots>"),
    [`${A}header`]: () => new Response('<title>H</title>', { headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' } }),
    [`${A}copy`]: page('C', 'text', '<link rel="canonical" href="/main">'),
    [`${A}main`]: page('M', 'main text'),
    [`${A}twin`]: page('Home', 'The first page.'),
    [`${A}moved`]: () => new Response('', { status: 301, headers: { location: '/new' } }),
    [`${A}new`]: page('New', 'new text'),
    [`${A}away`]: () => new Response('', { status: 301, headers: { location: 'https://c.com/' } }),
    'https://c.com/': page('C', 'other'),
    [`${A}down`]: () => new Response('', { status: 500 }),
  });
  await s.run();
  expect(s.all()).toEqual({
    [A]: 'in', [`${A}main`]: 'in', [`${A}new`]: 'in', [`${A}secret`]: 'robots', [`${A}noindex`]: 'noindex', [`${A}header`]: 'noindex', [`${A}copy`]: 'canonical',
    [`${A}twin`]: 'duplicate', [`${A}moved`]: 'redirect', [`${A}away`]: 'leads_away', [`${A}gone`]: 'not_found', [`${A}down`]: 'unreachable',
  });
  expect(s.db.raw.query("SELECT COUNT(*) AS n FROM search_pages WHERE state = 'out' AND reason <> 'duplicate' AND (body <> '' OR title <> '')").get().n).toBe(0);
  s.isSound();
});

test('a page that changes, is down, and is gone', async () => {
  const pages = { [A]: page('Lighthouse', 'It shines.'), [`${A}robots.txt`]: () => new Response('') };
  const s = await site(pages);
  await s.run();
  expect(await s.run(NOW + 6 * DAY)).toBe(0);
  pages[A] = page('Windmill', 'It turns.');
  await s.run(NOW + 7 * DAY);
  expect([await found(s.db, 'lighthouse'), await found(s.db, 'windmill')]).toEqual([[], [A]]);
  pages[A] = () => new Response('', { status: 503 });
  await s.run(NOW + 14 * DAY);
  expect(await found(s.db, 'windmill')).toEqual([A]); // a site that is down for a day is still there
  pages[A] = () => new Response('', { status: 404 });
  await s.run(NOW + 15 * DAY);
  expect([await found(s.db, 'windmill'), s.all()]).toEqual([[], { [A]: 'not_found' }]);
  s.isSound();
  pages[A] = page('Windmill', 'It turns.');
  await s.run(NOW + 16 * DAY);
  expect(await found(s.db, 'windmill')).toEqual([A]);
  pages[A] = () => new Response('', { status: 503 });
  for (let d = 23; d < 60; d++) await s.run(NOW + d * DAY);
  expect(await found(s.db, 'windmill')).toEqual([]);
  s.isSound();
});

test('a page that is closed leaves at once, and a sitemap that is down is asked again', async () => {
  const pages = { [`${A}sitemap.xml`]: urls(`${A}b`), [A]: page('Home', '<a href="/not-on-the-map">x</a>'), [`${A}b`]: page('Diary', 'dear') };
  const s = await site(pages);
  await s.run();
  pages[`${A}sitemap.xml`] = () => new Response('', { status: 503 });
  pages[`${A}b`] = () => new Response('', { status: 403 });
  await s.run(NOW + 7 * DAY);
  expect([await found(s.db, 'diary'), s.all()]).toEqual([[], { [A]: 'in', [`${A}b`]: 'forbidden' }]);
  expect(s.db.raw.query('SELECT has_map, map_at FROM search_sites').get()).toEqual({ has_map: 1, map_at: new Date(NOW + 8 * DAY).toISOString() });
});

test('a sitemap full of addresses that lead on still gives its pages', async () => {
  const list = Array.from({ length: 100 }, (_, i) => `${A}p${i}`);
  const s = await site({ [`${A}sitemap.xml`]: urls(...list), [A]: page('Home', 'x'), ...Object.fromEntries(list.flatMap((u, i) => [[u, () => new Response('', { status: 301, headers: { location: `${u}/` } })], [`${u}/`, page(`Page ${i}`, `number ${i}`)]])) });
  await s.run();
  expect((await indexSize(s.db)).pages.in).toBeGreaterThan(90);
});

test('a site that leaves our list leaves the index', async () => {
  const s = await site({ [A]: page('Lighthouse', 'It shines.') });
  await s.run();
  await setOwnSites(s.db, NOW, ['https://b.com/']);
  expect([await found(s.db, 'lighthouse'), await indexSize(s.db)]).toEqual([[], { sites: 1, pages: { in: 0, waiting: 0, out: 0 }, byMeaning: 0 }]);
  s.isSound();
});

test('when a page leaves, the other page with the same text takes its place', async () => {
  const pages = { [`${A}sitemap.xml`]: urls(`${A}1`, `${A}2`), [A]: page('Home', 'x'), [`${A}1`]: page('Same', 'words'), [`${A}2`]: page('Same', 'words') };
  const s = await site(pages);
  await s.run();
  expect(await found(s.db, 'same')).toEqual([`${A}1`]);
  delete pages[`${A}1`];
  await s.run(NOW + 7 * DAY);
  expect(await found(s.db, 'same')).toEqual([`${A}2`]);
  s.isSound();
});

test('one page that breaks the reader does not stop the others', async () => {
  const s = await site({ [`${A}sitemap.xml`]: urls(`${A}bad`, `${A}good`), [A]: page('Home', 'x'), [`${A}good`]: page('Good', 'fine') });
  const { fetch } = s.deps;
  s.deps.fetch = (u) => (u.endsWith('/bad') ? { get headers() { throw new Error('odd'); } } : fetch(u));
  await s.run();
  expect(await found(s.db, 'good')).toEqual([`${A}good`]);
});

test('the question is only words, and a site gives two pages at most', async () => {
  const s = await site({ [`${A}sitemap.xml`]: urls(`${A}1`, `${A}2`, `${A}3`), ...Object.fromEntries([1, 2, 3].map((n) => [A + n, page(`Tea ${n}`, `tea number ${n} "green" café`)])) });
  await s.run();
  expect(await found(s.db, 'tea')).toHaveLength(2);
  for (const odd of ['tea" OR "x', 'tea AND NOT', 'tea*', 'title:tea', 'NEAR(tea', '(', '"', '^tea', '-']) expect(Array.isArray(await findPages(s.db, odd))).toBe(true);
  expect(await found(s.db, 'cafe tea')).toHaveLength(2);
  expect(await found(s.db, 'tea', { isWanted: (u) => u !== A })).toEqual([]);
  expect(await found(s.db, 'tea', { isWanted: (u) => u === A })).toHaveLength(2);
  expect(await found(s.db, 'number green')).toEqual([]); // in the text, but no page is about it
});

test('the parts of a page', async () => {
  expect(headOf('<html lang=uk><meta property="og:description" content="Tom &amp; Ann"><link href=/x rel=canonical><meta name="FliskSearchBot" content="none">')).toEqual({ description: 'Tom & Ann', lang: 'uk', canonical: '/x', isHidden: true });
  expect(headOf('<meta name="googlebot" content="noindex">').isHidden).toBe(false);
  // Two robots tags, attributes with other names and with > in them, a tag in a comment and one in a script.
  expect(headOf('<meta name="robots" content="max-snippet:9"><meta data-name="x" name="robots" content="noindex">').isHidden).toBe(true);
  expect(headOf('<!-- <meta name="robots" content="noindex"> --><script>"<meta name=robots content=noindex>"</script><meta name="description" content="a > b">')).toMatchObject({ isHidden: false, description: 'a > b' });
  const long = performance.now();
  for (const bad of ['<a "', "<a '", '<a =', '<!--', '<script>', '<', '<a x="']) tagsOf(bad.repeat(400_000 / bad.length), ['a']);
  expect(performance.now() - long).toBeLessThan(2000);
  expect([pageOf('/node.js', A, A), pageOf('/v1.25', A, A)]).toEqual([`${A}node.js`, `${A}v1.25`]);
  expect([pageOf('/a.html#x', A, A), pageOf('/a.zip', A, A), pageOf('http://a.com/', A, A), pageOf('mailto:x@a.com', A, A)]).toEqual([`${A}a.html`, '', '', '']);
  const says = (tag) => lookAt(A, A, web({ [A]: () => new Response('<title>x</title>', { headers: { 'content-type': 'text/html', 'x-robots-tag': tag } }) })).then((r) => r.state);
  expect([await says('googlebot: noindex, nofollow'), await says('flisksearchbot: noindex'), await says('nofollow, noindex')]).toEqual(['in', 'out', 'out']);
  expect(await mapOf(A, web({ [`${A}sitemap.xml`]: page('Not a map', 'x') }))).toBeNull();
});

test('the reader does one thing at a time and stops at the limit of the day', async () => {
  const kept = new Map();
  let alarm = null;
  let now = NOW;
  const storage = { get: async (k) => kept.get(k), put: async (k, v) => { kept.set(k, v); }, getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; } };
  const env = { DB: fakeD1() };
  const reader = new Reader({ storage }, env, { ...web({}), now: () => now });
  expect((await reader.fetch()).status).toBe(204);
  expect(alarm).toBe(NOW + 1000);
  expect((await indexSize(env.DB)).sites).toBe(OWN_SITES.length);
  await reader.fetch();
  expect([alarm, (await indexSize(env.DB)).sites]).toEqual([NOW + 1000, OWN_SITES.length]);
  now = alarm;
  alarm = null; // as in the real storage while the alarm runs
  await reader.alarm();
  expect([alarm, kept.get('today')]).toEqual([now + 1000, { day: '2026-12-27', read: 1 }]);
  kept.set('today', { day: '2026-12-27', read: PAGES_A_DAY });
  alarm = null;
  await reader.alarm();
  expect(new Date(alarm).toISOString()).toBe('2026-12-28T00:00:01.000Z');
  now = alarm;
  alarm = null; // as in the real storage while the alarm runs
  await reader.alarm();
  expect(kept.get('today')).toEqual({ day: '2026-12-28', read: 1 });
  alarm = now + 500; // asked for while it was at work
  await reader.alarm();
  expect(alarm).toBe(now + 500);
  alarm = null;
  env.DB = { prepare() { throw new Error('down'); } };
  await reader.alarm();
  expect(alarm).toBe(now + 60_000);
});

test('the index is one more source, and its size is public', async () => {
  const s = await site({ [A]: page('Zanzibar timetable', 'Boats to Zanzibar leave at nine.') });
  await s.run();
  const none = async () => new Response('{}', { status: 200 });
  const r = await searchWeb('zanzibar timetable', { fetch: none, cache: null, db: s.db });
  expect(r.results).toEqual([{ title: 'Zanzibar timetable', url: A, snippet: 'Boats to Zanzibar leave at nine.', source: 'flisk' }]);
  expect((await searchWeb('zanzibar timetable', { fetch: none, cache: null, db: s.db, notSites: ['a.com'] })).results).toBeUndefined();
  // A page in the index does not end the wait for the web, and other endings and accents of a word are found.
  const later = async (url) => { await Bun.sleep(60); return String(url).includes('hn.algolia') ? Response.json({ hits: [{ title: 'Zanzibar timetable news', url: 'https://n.com/' }] }) : new Response('{}'); };
  expect((await searchWeb('zanzibar timetable', { fetch: later, cache: null, db: s.db, soft: 5, only: ['flisk', 'hackernews'] })).results.map((x) => x.source).sort()).toEqual(['flisk', 'hackernews']);
  const cafe = await site({ [A]: page('Cafés', 'Coffee.') });
  await cafe.run();
  expect((await searchWeb('cafe', { fetch: none, cache: null, db: cafe.db })).results).toHaveLength(1);
  const broken = { prepare() { throw new Error('D1 is down'); } };
  expect((await searchWeb('zanzibar', { fetch: none, cache: null, db: broken })).sources.flisk).toEqual({ error: 'Error' });
  let started = 0;
  const READER = { idFromName: (n) => n, get: () => ({ fetch: async () => { started++; return new Response(null); } }) };
  const res = await handle(new Request('https://search.flisk.si/api/index'), { DB: s.db, READER });
  expect([await res.json(), started]).toEqual([{ sites: 1, pages: { in: 1, waiting: 0, out: 0 }, byMeaning: 0 }, 1]);
  expect((await handle(new Request('https://search.flisk.si/api/index'), {})).status).toBe(503);
});

test('the size of the index is told also when the reader cannot be started', async () => {
  const s = await site({ [A]: page('Home', 'x') });
  await s.run();
  const READER = { idFromName: (n) => n, get: () => ({ fetch: async () => { throw new Error('Exceeded allowed volume of requests in Durable Objects free tier.'); } }) };
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const res = await handle(new Request('https://search.flisk.si/api/index'), { DB: s.db, READER }, { cache: null });
    expect([res.status, (await res.json()).sites]).toEqual([200, 1]);
    expect(log).toHaveBeenCalled();
  } finally { log.mockRestore(); }
});

test('a result of our own index can be reported, without what was searched for', async () => {
  const { db: DB, run } = await site({ [A]: page('Box kite', 'How to build a box kite.') });
  await run();
  const html = await (await handle(new Request('https://search.flisk.si/?q=box+kite&lang=en'), { DB }, { cache: null, fetch: async () => new Response('', { status: 503 }) })).text();
  const link = /<a href="(https:\/\/github\.com\/flisk-sh\/search\/issues\/new[^"]*)"/.exec(html)?.[1];
  expect([new URL(link).searchParams.get('title').startsWith('Report: https://a.com/'), link.includes('box+kite')]).toEqual([true, false]);
});

test('the database is shared: every name in it starts with search_, and while it is nearly full only pages that are in are read', async () => {
  const pages = { [`${A}sitemap.xml`]: urls(`${A}tides`), [A]: page('Home', 'Harbour'), [`${A}tides`]: page('Tides', 'High water') };
  const s = await site(pages);
  expect(s.db.raw.query("SELECT name FROM sqlite_master WHERE name NOT LIKE 'search\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite_autoindex_search\\_%' ESCAPE '\\'").all()).toEqual([]);
  const { prepare } = s.db;
  const heavy = (stmt) => ({ ...stmt, bind: (...a) => heavy(stmt.bind(...a)), all: async () => ({ ...(await stmt.all()), meta: { size_after: 400e6 } }) });
  const full = async (work) => {
    s.db.prepare = (sql) => heavy(prepare(sql));
    const said = spyOn(console, 'error').mockImplementation(() => {});
    await work();
    expect(said).toHaveBeenCalledWith('the index is full: new pages wait');
    said.mockRestore();
    s.db.prepare = prepare;
  };
  await full(async () => expect(await step(s.db, NOW, s.deps)).toEqual({ did: null, next: NOW + DAY }));
  await s.run();
  expect(s.all()).toEqual({ [A]: 'in', [`${A}tides`]: 'in' });
  // A page that is gone still leaves, and a new one gets its turn when there is room.
  delete pages[A];
  pages[`${A}sitemap.xml`] = urls(`${A}tides`, `${A}boats`);
  pages[`${A}boats`] = page('Boats', 'A list');
  await full(() => s.run(NOW + 8 * DAY));
  expect(s.all()).toEqual({ [A]: 'not_found', [`${A}tides`]: 'in' });
  await s.run(NOW + 8 * DAY);
  expect(s.all()[`${A}boats`]).toBe('in');
});

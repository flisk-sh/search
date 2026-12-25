import { describe, expect, test } from 'bun:test';
import { markFirstWordOnly, searchWeb, searxFrom } from '../src/web.js';
import { handle } from '../src/index.js';
import { resultsPage } from '../src/page.js';

const TOKEN = 'test-token-not-a-real-one-123456';
const SEARX = { url: 'https://searx.test', token: TOKEN };
const HIT = { title: 'Alpine Coaster - SnowWorld Landgraaf', url: 'https://rcdb.com/13251.htm', content: 'Alpine coaster at SnowWorld in Landgraaf, Limburg.' };

const fakeFetch = (calls, searxBody = { results: [HIT] }) => async (url, init = {}) => {
  calls.push({ url: String(url), auth: init.headers?.authorization });
  if (String(url).startsWith('https://searx.test/')) return Response.json(searxBody);
  return new Response('', { status: 503 });
};

describe('SearXNG source', () => {
  test('searxFrom needs both a URL and a token, and only https (or localhost)', () => {
    expect(searxFrom({})).toBeNull();
    expect(searxFrom({ SEARXNG_URL: 'https://s.test/' })).toBeNull();
    expect(searxFrom({ SEARXNG_URL: 'http://s.test', SEARXNG_TOKEN: 't' })).toBeNull();
    expect(searxFrom({ SEARXNG_URL: 'https://s.test/', SEARXNG_TOKEN: 't' })).toEqual({ url: 'https://s.test', token: 't' });
    expect(searxFrom({ SEARXNG_URL: 'http://localhost:8793', SEARXNG_TOKEN: 't' })?.url).toBe('http://localhost:8793');
  });

  test('its results come in, sent with the bearer token', async () => {
    const calls = [];
    const r = await searchWeb('alpine coaster landgraaf', { fetch: fakeFetch(calls), cache: null, searx: SEARX });
    expect(r.results[0]).toMatchObject({ url: 'https://rcdb.com/13251.htm', source: 'searxng' });
    const call = calls.find((c) => c.url.startsWith('https://searx.test/search?'));
    expect(call.url).toContain('format=json');
    expect(call.auth).toBe(`Bearer ${TOKEN}`);
  });

  test('a long natural question keeps the engine\'s results (the 60% word rule is for the closest-page sources)', async () => {
    const hit = { title: 'Lidl - Wikipedia', url: 'https://en.wikipedia.org/wiki/Lidl', content: 'Lidl is a discount supermarket chain.' };
    const r = await searchWeb('lidl or kruidwat buy baby small bed in nl', { fetch: fakeFetch([], { results: [hit] }), cache: null, searx: SEARX });
    expect(r.results?.[0]).toMatchObject({ url: 'https://en.wikipedia.org/wiki/Lidl', source: 'searxng' });
  });

  test('redirect stubs with no real host are dropped', async () => {
    const stub = { title: 'Alpine coaster landgraaf', url: 'http:///go/v1/AX_H', content: 'alpine coaster landgraaf' };
    const r = await searchWeb('alpine coaster landgraaf', { fetch: fakeFetch([], { results: [stub, HIT] }), cache: null, searx: SEARX });
    expect(r.results.map((x) => x.url)).toEqual(['https://rcdb.com/13251.htm']);
  });

  test('without the config no request goes to it', async () => {
    const calls = [];
    await searchWeb('alpine coaster landgraaf', { fetch: fakeFetch(calls), cache: null });
    expect(calls.some((c) => c.url.includes('searx.test'))).toBe(false);
  });

  test('a down or junk server just adds nothing', async () => {
    const r = await searchWeb('alpine coaster landgraaf', { fetch: fakeFetch([], { nope: 1 }), cache: null, searx: SEARX });
    expect(r.error).toBeTruthy();
  });

  test('the Worker passes its env to the source', async () => {
    const calls = [];
    const env = { SEARXNG_URL: 'https://searx.test', SEARXNG_TOKEN: TOKEN };
    const res = await handle(new Request('https://search.flisk.si/api/search?q=alpine+coaster+landgraaf'), env, { fetch: fakeFetch(calls), cache: null });
    const j = await res.json();
    expect(j.web.some((w) => w.source === 'searxng')).toBe(true);
    expect(JSON.stringify(j)).not.toContain(TOKEN);
  });
});

describe('an engine that read only the first word of the question', () => {
  const page = (title, ...engines) => ({ title, content: '', engines: engines.length ? engines : ['bing'], url: `https://${title.toLowerCase().replace(/[^a-z]+/g, '-')}.test/` });
  const texas = ['Dentist in Richardson, TX', 'Richardson Dentistry dentist', 'Dentist near me'].map((t) => page(t));
  const ask = (q, results) => searchWeb(q, { fetch: fakeFetch([], { results }), cache: null, searx: SEARX });
  const marked = (r) => r.results.filter((x) => x.matchesOnly).map((x) => x.title);

  test('its pages say which word they match, and come after pages that match the whole question', async () => {
    const r = await ask('dentist Amsterdam', [...texas, page('Dentist in Amsterdam Oost', 'brave')]);
    expect(r.results.map((x) => x.matchesOnly)).toEqual([undefined, 'dentist', 'dentist', 'dentist']);
    expect(r.results[0].title).toBe('Dentist in Amsterdam Oost');
  });

  test('one page that names another word, inflected or misspelled, clears the engine', async () => {
    const pages = ['Weather today', 'Weather radar', 'Weather in Ljubljana'].map((t) => page(t));
    for (const q of ['weather ljubljana', 'weather Ljubljani', 'weather ljublana']) expect(marked(await ask(q, pages))).toEqual([]);
  });

  test('a word that pages write in another way, and the added "official site", do not count against an engine', async () => {
    const york = ['Weather in New York', 'New York weather radar', 'Weather today, New York City'].map((t) => page(t));
    for (const q of ['weather NYC', 'weather Köln']) expect(marked(await ask(q, york))).toEqual([]);
    const kiro = ['Kiro', 'Kiro docs', 'Kiro changelog'].map((t) => page(t));
    expect(markFirstWordOnly('kiro official site', kiro).some((r) => r.matchesOnly)).toBe(false);
  });

  test('a year is judged like a word', async () => {
    const slovenia = ['Slovenia', 'History of Slovenia', 'Slovenia travel guide'].map((t) => page(t));
    expect(marked(await ask('Slovenia public holidays 2027', slovenia)).length).toBe(3);
    expect(marked(await ask('Slovenia public holidays 2027', [...slovenia, page('Slovenia 2027 calendar')]))).toEqual([]);
    expect(marked(await ask('Slovenia 2027', slovenia))).toEqual([]);
  });

  test('a page that two engines found counts for both of them', async () => {
    expect(marked(await ask('dentist Amsterdam', [...texas, page('Dentist in Amsterdam Oost', 'brave', 'bing')]))).toEqual([]);
    const shared = page('Dentist in Richardson, TX', 'brave', 'bing');
    expect(marked(await ask('dentist Amsterdam', [shared, ...texas.slice(1), page('Dentist in Amsterdam Oost', 'brave')]))).not.toContain(shared.title);
  });

  test('one topic word, or fewer than three pages, is not judged', async () => {
    expect(marked(await ask('the best dentist', texas))).toEqual([]);
    expect(marked(await ask('dentist Amsterdam', texas.slice(0, 2)))).toEqual([]);
  });

  test('no region is sent: with one, Bing answers with unrelated pages', async () => {
    const calls = [];
    await searchWeb('dentist Amsterdam', { fetch: fakeFetch(calls), cache: null, searx: SEARX });
    expect(new URL(calls.find((c) => c.url.startsWith('https://searx.test/')).url).searchParams.has('language')).toBe(false);
  });

  const web = [{ title: 'Dentist in Richardson, TX', url: 'https://texas.test/', snippet: '', source: 'searxng', matchesOnly: 'dentist' }];
  const place = { name: 'Dental Clinics', address: 'Amsterdam', kind: 'Dentist', lat: 52.37, lon: 4.89, osm: 'N1', town: 'Amsterdam' };
  const show = (over) => resultsPage({ q: 'dentist Amsterdam', tab: 'all', web, places: [place], tile: null, chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si', ...over });

  test('the page leaves them out where the map answers, and links to them', () => {
    const page = show();
    expect(page).not.toContain('https://texas.test/');
    expect(page).toContain('Pages that match only “dentist” are left out.');
    expect(page).toContain('/?q=dentist%20Amsterdam&tab=web');
    expect(page).not.toContain('No web results for');
    expect(page).not.toContain('<aside>'); // the map takes the main column
    const mixed = show({ web: [{ title: 'Tandarts Amsterdam', url: 'https://good.test/', snippet: '', source: 'searxng' }, ...web] });
    expect(mixed).toContain('https://good.test/');
    expect(mixed).not.toContain('https://texas.test/');
    expect(mixed).toContain('<aside>');
  });

  test('when two sources have the same page, the copy that matches the whole question is kept', async () => {
    const same = page('Dentist A');
    const ddg = `<a class="result__a" href="${same.url}">Dentist A Amsterdam</a><a class="result__snippet">x</a>`;
    const fetch = async (url) => (String(url).startsWith('https://searx.test/') ? Response.json({ results: [same, ...texas] }) : String(url).includes('duckduckgo.com') ? new Response(ddg) : new Response('', { status: 503 }));
    const r = await searchWeb('dentist Amsterdam', { fetch, cache: null, searx: SEARX, soft: 50 });
    expect(r.results[0]).toEqual({ title: 'Dentist A Amsterdam', url: same.url, snippet: 'x', source: 'duckduckgo' });
  });

  test('with no places, and on the Web tab, they stay under a line that says what they are', () => {
    for (const page of [show({ places: [] }), show({ tab: 'web' })]) {
      expect(page).toContain('https://texas.test/');
      expect(page).toContain('These pages match only “dentist”, not the whole search.');
    }
    expect(show({ places: [], lang: 'uk' })).toContain('Ці сторінки відповідають лише слову «dentist»');
  });
});

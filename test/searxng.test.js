import { describe, expect, test } from 'bun:test';
import { dropFirstWordOnly, searchWeb, searxFrom } from '../src/web.js';
import { handle } from '../src/index.js';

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
  const page = (title, engine = 'bing', content = '') => ({ title, content, engine, url: `https://${title.toLowerCase().replace(/[^a-z]+/g, '-')}.test/` });
  const texas = ['Dentist in Richardson, TX', 'Richardson Dentistry dentist', 'Dentist near me'].map((t) => page(t));
  const ask = (q, results) => searchWeb(q, { fetch: fakeFetch([], { results }), cache: null, searx: SEARX });

  test('its pages are dropped, so "dentist Amsterdam" does not list dentists in Texas', async () => {
    const r = await ask('dentist Amsterdam', texas);
    expect(r.results).toBeUndefined();
    expect(r.error).toContain('no web results');
  });

  test('another engine that read the whole question keeps its pages', async () => {
    const r = await ask('dentist Amsterdam', [...texas, page('Dentist in Amsterdam Oost', 'brave')]);
    expect(r.results.map((x) => x.title)).toEqual(['Dentist in Amsterdam Oost']);
  });

  test('one page that names another word, inflected or misspelled, keeps the engine', async () => {
    const pages = ['Weather today', 'Weather radar', 'Weather in Ljubljana'].map((t) => page(t));
    for (const q of ['weather ljubljana', 'weather Ljubljani', 'weather ljublana']) expect((await ask(q, pages)).results).toHaveLength(3);
  });

  test('a word that pages write in another way, and the added "official site", do not count against an engine', async () => {
    const york = ['Weather in New York', 'New York weather radar', 'Weather today, New York City'].map((t) => page(t));
    for (const q of ['weather NYC', 'weather Köln']) expect((await ask(q, york)).results).toHaveLength(3);
    const kiro = ['Kiro', 'Kiro docs', 'Kiro changelog'].map((t) => ({ ...page(t), engines: ['bing'] }));
    expect(dropFirstWordOnly('kiro official site', kiro)).toHaveLength(3);
  });

  test('a page that two engines found counts for both of them', async () => {
    const both = { ...page('Dentist in Amsterdam Oost', 'brave'), engines: ['brave', 'bing'] };
    expect((await ask('dentist Amsterdam', [...texas, both])).results).toHaveLength(4);
    const shared = { ...texas[0], engines: ['brave', 'bing'] };
    const r = await ask('dentist Amsterdam', [shared, ...texas.slice(1), page('Dentist in Amsterdam Oost', 'brave')]);
    expect(r.results.map((x) => x.title).sort()).toEqual(['Dentist in Amsterdam Oost', 'Dentist in Richardson, TX']);
  });

  test('one topic word, or fewer than three pages, is left alone', async () => {
    expect((await ask('the best dentist', texas)).results).toHaveLength(3);
    expect((await ask('dentist Amsterdam', texas.slice(0, 2))).results).toHaveLength(2);
  });
});

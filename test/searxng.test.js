import { describe, expect, test } from 'bun:test';
import { searchWeb, searxFrom } from '../src/web.js';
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

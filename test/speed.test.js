import { describe, expect, test } from 'bun:test';
import { gather, searchWeb } from '../src/web.js';
import { SYSTEM, INSTRUCTIONS } from '../src/prompts.js';
import { buildPrompt } from '../src/overview.js';

const later = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
const hit = (t) => [{ title: t, url: `https://x.test/${t}`, snippet: t }];

describe('gather', () => {
  test('waits for everyone when nothing has results yet', async () => {
    const r = await gather([later(10, []), later(30, hit('a'))], 5);
    expect(r[1]).toHaveLength(1);
    expect(r.partial).toBe(false);
  });
  test('cuts a slow source off a short grace after the first results', async () => {
    const t0 = Date.now();
    const r = await gather([later(10, hit('fast')), later(2000, hit('slow'))], 30);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(r[0]).toHaveLength(1);
    expect(r[1]).toEqual([]);
    expect(r.partial).toBe(true);
  });
  test('a failing source does not hold it up', async () => {
    const r = await gather([Promise.reject(new Error('x')), later(10, hit('a'))], 30);
    expect(r[1]).toHaveLength(1);
  });
});

describe('searchWeb with a slow source', () => {
  test('answers without waiting for a source that takes seconds, and caches that answer for 5 minutes', async () => {
    const fetch = async (url) => {
      const u = String(url);
      if (u.includes('wikipedia.org')) return Response.json({ query: { search: [{ title: 'Ljubljana coffee', snippet: 'coffee in Ljubljana' }] } });
      if (u.includes('arxiv.org')) { await later(3000); return new Response('<feed/>'); }
      return new Response('no', { status: 503 });
    };
    const puts = [];
    const cache = { match: async () => null, put: async (_k, res) => puts.push(res.headers.get('cache-control')) };
    const t0 = Date.now();
    const r = await searchWeb('coffee ljubljana', { fetch, cache, soft: 50 });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(r.results[0].title).toBe('Ljubljana coffee');
    expect(puts).toEqual(['public, max-age=300']);
  });
});

describe('prompts file', () => {
  test('the overview and MCP read their prompts from src/prompts.js', () => {
    expect(SYSTEM).toContain('AI overview');
    expect(INSTRUCTIONS).toContain('search_web');
    expect(buildPrompt('q', [], []).messages[0].content).toBe(SYSTEM);
  });
});

describe('places that take too long', () => {
  test('the results page shows the web results without waiting for slow places', async () => {
    const { handle } = await import('../src/index.js');
    const fetch = async (url) => {
      const u = String(url);
      if (u.includes('wikipedia.org')) return Response.json({ query: { search: [{ title: 'Ljubljana coffee', snippet: 'coffee in Ljubljana' }] } });
      if (u.includes('photon.komoot.io')) { await later(3000); return Response.json({ features: [] }); }
      return new Response('no', { status: 503 });
    };
    const t0 = Date.now();
    const r = await handle(new Request('https://search.flisk.si/api/search?q=coffee+ljubljana'), {}, { fetch, cache: null, soft: 20, placesWaitMs: 100 });
    const j = await r.json();
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(j.web[0].title).toBe('Ljubljana coffee');
    expect(j.places).toEqual([]);
  });
});

describe('a cold lookup that runs out of time', () => {
  test('the results page says places are slow, with a retry link, instead of claiming nothing was found', async () => {
    const { handle } = await import('../src/index.js');
    const fetch = async (url) => {
      const u = String(url);
      if (u.includes('photon.komoot.io')) { await later(500); return Response.json({ features: [] }); }
      return new Response('no', { status: 503 });
    };
    const r = await handle(new Request('https://search.flisk.si/?q=coffee+ljubljana&tab=places'), {}, { fetch, cache: null, soft: 20, placesWaitMs: 50 });
    const h = await r.text();
    expect(h).toContain('Places are slow to load');
    expect(h).toContain('<a href="/?q=coffee%20ljubljana&tab=places">Try again</a>');
    expect(h).not.toContain('No places found');
  });

  test('the wait is 4 s', async () => {
    const { PLACES_WAIT_MS } = await import('../src/index.js');
    expect(PLACES_WAIT_MS).toBe(4000);
  });
});

describe('web sources', () => {
  const searx = { url: 'https://searx.example', token: 't' };
  const fetchFor = (searxResults, ddgStatus = 202) => async (url) => {
    const u = String(url);
    if (u.startsWith('https://searx.example')) return Response.json({ results: searxResults });
    if (u.includes('html.duckduckgo.com')) return new Response('challenge', { status: ddgStatus });
    return new Response('no', { status: 503 });
  };

  test('a result from our search engine is kept even when its title and snippet name only some of the words', async () => {
    const { searchWeb } = await import('../src/web.js');
    const r = await searchWeb('best pizza in Maribor', { fetch: fetchFor([{ title: 'Top 10 Pizzerias', url: 'https://example.com/pizza', content: 'Where to eat pizza in the old town' }]), cache: null, searx, soft: 20 });
    expect(r.results?.map((x) => x.url)).toEqual(['https://example.com/pizza']);
    expect(r.results[0].source).toBe('searxng');
  });

  test('a closest-page source still has to match the question', async () => {
    const { searchWeb } = await import('../src/web.js');
    const fetch = async (url) => (String(url).includes('wikipedia.org') ? Response.json({ query: { search: [{ title: 'Brussels Airport', snippet: 'a Starbucks by the check-in desks' }] } }) : new Response('no', { status: 503 }));
    const r = await searchWeb('coffee near Ljubljana', { fetch, cache: null, soft: 20 });
    expect(r.error).toContain('no web results');
  });

  test('the answer says what each source did, so an empty page can be explained', async () => {
    const { searchWeb } = await import('../src/web.js');
    const fetch = async (url) => {
      const u = String(url);
      if (u.startsWith('https://searx.example')) return Response.json({ results: [{ title: 'Pizza in Maribor', url: 'https://example.com/p', content: 'pizza maribor' }] });
      if (u.includes('html.duckduckgo.com')) return new Response('challenge', { status: 202 });
      throw new Error('boom');
    };
    const r = await searchWeb('pizza maribor', { fetch, cache: null, searx, soft: 20 });
    expect(r.sources.searxng).toEqual({ returned: 1, kept: 1 });
    expect(r.sources.duckduckgo).toEqual({ returned: 0, kept: 0 });
    expect(r.sources.wikipedia.error).toBeTruthy();
  });

  test('/api/search?debug=1 shows the sources, and without it they stay out of the answer', async () => {
    const { handle } = await import('../src/index.js');
    const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
    const fetch = async () => new Response('no', { status: 503 });
    const a = await (await handle(new Request('https://search.flisk.si/api/search?q=pizza&debug=1'), env, { fetch, cache: null, soft: 20 })).json();
    expect(Object.keys(a.sources)).toContain('wikipedia');
    const b = await (await handle(new Request('https://search.flisk.si/api/search?q=pizza'), env, { fetch, cache: null, soft: 20 })).json();
    expect(b.sources).toBeUndefined();
  });
});

describe('waiting for our own search engine', () => {
  const searx = { url: 'https://searx.example', token: 't' };
  const wiki = Response.json({ query: { search: [{ title: 'Pizza in Maribor', snippet: 'pizza in Maribor' }] } });
  const make = (searxMs) => async (url) => {
    const u = String(url);
    if (u.startsWith('https://searx.example')) { await later(searxMs); return Response.json({ results: [{ title: 'Pizzerias', url: 'https://example.com/p', content: 'pizza' }] }); }
    if (u.includes('wikipedia.org')) return wiki.clone();
    return new Response('no', { status: 503 });
  };

  test('a quick source does not close the answer before our search engine has answered', async () => {
    const { searchWeb } = await import('../src/web.js');
    const r = await searchWeb('pizza maribor', { fetch: make(400), cache: null, searx, soft: 20 });
    expect(r.results.some((x) => x.source === 'searxng')).toBe(true);
  });

  test('gather: with a gate, the grace period starts only once the gate job has settled', async () => {
    const { gather } = await import('../src/web.js');
    const fast = Promise.resolve([1]);
    const slowGate = later(200).then(() => [2]);
    const out = await gather([fast, slowGate], 10, 1);
    expect(out[1]).toEqual([2]);
  });

  test('without our search engine nothing waits, as before', async () => {
    const { searchWeb } = await import('../src/web.js');
    const t0 = Date.now();
    const r = await searchWeb('pizza maribor', { fetch: make(5000), cache: null, soft: 20 });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(r.results[0].source).toBe('wikipedia');
  });
});

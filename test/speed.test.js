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

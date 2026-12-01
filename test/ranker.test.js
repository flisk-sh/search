import { describe, expect, test } from 'bun:test';
import { lookupProducts } from '../src/ranker.js';
import { searchWeb } from '../src/web.js';

const KIRO = {
  slug: 'kiro', name: 'Kiro', repo: 'kirodotdev/Kiro', tagline: 'Agentic IDE for spec-driven development',
  homepage: 'https://kiro.dev', topics: ['ide', 'agents'], stars: 1234, verified: true,
};
const body = (matches) => Response.json({ q: 'kiro amazon install', matches });

// A fake fetch for the ranker: answers /api/lookup with the given body; records the URLs asked for.
const rankerFetch = (calls, answer = () => body([KIRO])) => async (url) => {
  calls.push(String(url));
  return answer(String(url));
};

describe('ranker client (lookupProducts)', () => {
  test('parses the matches into a homepage result and a repo result', async () => {
    const calls = [];
    const r = await lookupProducts('kiro amazon install', { fetch: rankerFetch(calls), cache: null });
    expect(calls).toEqual(['https://ranker.flisk.si/api/lookup?q=kiro%20amazon%20install']);
    expect(r).toEqual([
      { title: 'Kiro: Agentic IDE for spec-driven development', url: 'https://kiro.dev/', snippet: 'Agentic IDE for spec-driven development' },
      { title: 'kirodotdev/Kiro', url: 'https://github.com/kirodotdev/Kiro', snippet: '1234 stars. Agentic IDE for spec-driven development' },
    ]);
  });

  test('a non-https homepage is dropped, the repo result stays', async () => {
    const r = await lookupProducts('kiro', { fetch: rankerFetch([], () => body([{ ...KIRO, homepage: 'http://kiro.dev' }])) });
    expect(r.map((x) => x.url)).toEqual(['https://github.com/kirodotdev/Kiro']);
    const js = await lookupProducts('kiro', { fetch: rankerFetch([], () => body([{ ...KIRO, homepage: 'javascript:alert(1)' }])) });
    expect(js.map((x) => x.url)).toEqual(['https://github.com/kirodotdev/Kiro']);
  });

  test('a timeout, a 500 or a garbage body gives []', async () => {
    const never = () => new Promise(() => {});
    expect(await lookupProducts('kiro', { fetch: never, timeoutMs: 30 })).toEqual([]);
    expect(await lookupProducts('kiro', { fetch: async () => new Response('boom', { status: 500 }) })).toEqual([]);
    expect(await lookupProducts('kiro', { fetch: async () => new Response('<html>not json</html>', { status: 200 }) })).toEqual([]);
    expect(await lookupProducts('kiro', { fetch: async () => { throw new Error('network down'); } })).toEqual([]);
    expect(await lookupProducts('kiro', { fetch: async () => Response.json({ matches: 'nope' }) })).toEqual([]);
  });

  test('a loose substring match is dropped: "kiro7" is not Kiro', async () => {
    const r = await lookupProducts('kiro7 news', { fetch: rankerFetch([]) });
    expect(r).toEqual([]);
  });

  test('a query under 2 characters asks nothing', async () => {
    const calls = [];
    expect(await lookupProducts('k', { fetch: rankerFetch(calls) })).toEqual([]);
    expect(calls).toEqual([]);
  });

  test('searchWeb puts the product first when the engines only have news about kiro7', async () => {
    const fetch = async (url) => {
      const u = String(url);
      if (u.startsWith('https://ranker.flisk.si/api/lookup')) return body([KIRO]);
      if (u.startsWith('https://hn.algolia.com/')) {
        return Response.json({ hits: [{ title: 'Kiro7 launches a new phone', url: 'https://news.example.com/kiro7', objectID: '1', points: 5, num_comments: 2 }] });
      }
      return new Response('', { status: 503 });
    };
    const r = await searchWeb('kiro amazon install', { fetch, cache: null, soft: 50 });
    expect(r.results[0]).toMatchObject({ url: 'https://kiro.dev/', source: 'ranker' });
    expect(r.sources.ranker).toEqual({ returned: 2, kept: 2 });
    expect(r.results.some((x) => x.url.includes('kiro7'))).toBe(false);
  });
});

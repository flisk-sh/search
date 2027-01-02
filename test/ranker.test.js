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

  test('an http homepage becomes https; one that is no web address is dropped, the repo result stays', async () => {
    const r = await lookupProducts('kiro', { fetch: rankerFetch([], () => body([{ ...KIRO, homepage: 'http://kiro.dev' }])) });
    expect(r.map((x) => x.url)).toEqual(['https://kiro.dev/', 'https://github.com/kirodotdev/Kiro']);
    const js = await lookupProducts('kiro', { fetch: rankerFetch([], () => body([{ ...KIRO, homepage: 'javascript:alert(1)' }])) });
    expect(js.map((x) => x.url)).toEqual(['https://github.com/kirodotdev/Kiro']);
  });

  test('a product is the one that the question names, not one that only has a word of it for a name', async () => {
    const ask = async (q, name, repo, homepage) => (await lookupProducts(q, { fetch: rankerFetch([], () => body([{ ...KIRO, name, slug: repo.replace('/', '-').toLowerCase(), repo, homepage }])) })).map((x) => [x.url, Boolean(x.byChance)]);
    for (const [q, name, repo, home] of [
      ['postgres row level security', 'postgres', 'postgres/postgres', 'https://www.postgresql.org/'],
      ['flask blueprints', 'flask', 'pallets/flask', 'https://flask.palletsprojects.com/'],
      ['terraform for_each', 'terraform', 'hashicorp/terraform', 'https://developer.hashicorp.com/terraform'],
      ['install terraform', 'terraform', 'hashicorp/terraform', 'https://developer.hashicorp.com/terraform'],
      ['docker compose healthcheck', 'compose', 'docker/compose', 'https://docs.docker.com/compose/'],
      ['elasticsearch nested query', 'elasticsearch', 'elastic/elasticsearch', 'https://www.elastic.co/products/elasticsearch'],
    ]) expect(await ask(q, name, repo, home)).toEqual([[home, false], [`https://github.com/${repo}`, false]]);
    for (const [q, name, repo, home] of [
      ['python asyncio gather', 'Python', 'TheAlgorithms/Python', 'https://thealgorithms.github.io/Python/'],
      ['css container queries', 'container', 'apple/container', 'https://apple.github.io/container/documentation/'],
      ['next.js app router caching', 'router', 'weave-os/router', 'https://weaveos.com/products/router'],
      ['bun sqlite api', 'api', 'ksjhk/api', ''],
    ]) expect(await ask(q, name, repo, home)).toEqual([[`https://github.com/${repo}`, true]]);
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
  // The live answer for "kiro install" (Dec 2026): SearXNG also had kiro.dev, so the ranker's copy was dropped as a duplicate,
  // and two small GitHub repos that say "install" outranked Kiro's own site and repo.
  test('searchWeb puts the product first even when other sources say "install" and SearXNG has the same homepage', async () => {
    const searx = { url: 'https://searx.test', token: 't' };
    const fetch = async (url) => {
      const u = String(url);
      if (u.startsWith('https://ranker.flisk.si/api/lookup')) return body([{ ...KIRO, tagline: 'Kiro is an agentic IDE that works alongside you from prototype to production.' }]);
      if (u.startsWith('https://searx.test/')) {
        return Response.json({ results: [
          { title: 'Downloads - Kiro', url: 'https://kiro.dev/downloads/', content: 'Download Kiro CLI, Crew, and IDE for macOS, Windows, and Linux.' },
          { title: 'Kiro: Ship quality software', url: 'https://kiro.dev/', content: 'Kiro is an agentic AI engineering system available via an IDE, CLI, web interface.' },
          { title: 'KIRO 7 News Seattle', url: 'https://www.kiro7.com/news/local/', content: 'Bus, 2 cars involved in Seattle crash' },
        ] });
      }
      if (u.startsWith('https://api.github.com/search/repositories')) {
        return Response.json({ items: [
          { full_name: 'clouatre-labs/setup-kiro-action', html_url: 'https://github.com/clouatre-labs/setup-kiro-action', stargazers_count: 17, description: 'GitHub Action to install and cache Kiro CLI for workflows' },
          { full_name: 'gkhantyln/kiro-professional-toolkit', html_url: 'https://github.com/gkhantyln/kiro-professional-toolkit', stargazers_count: 26, description: 'The most complete Kiro IDE toolkit, one install.' },
          { full_name: 'kirodotdev/Kiro', html_url: 'https://github.com/kirodotdev/Kiro', stargazers_count: 4523, description: 'Kiro is an agentic IDE that works alongside you from prototype to production.' },
        ] });
      }
      return new Response('', { status: 503 });
    };
    const r = await searchWeb('kiro install', { fetch, cache: null, searx, soft: 50 });
    expect(r.results.slice(0, 2).map((x) => [x.url, x.source])).toEqual([
      ['https://kiro.dev/', 'ranker'],
      ['https://github.com/kirodotdev/Kiro', 'ranker'],
    ]);
    const at = (u) => r.results.findIndex((x) => x.url === u);
    expect(at('https://github.com/clouatre-labs/setup-kiro-action')).toBeGreaterThan(1);
    expect(at('https://www.kiro7.com/news/local/')).toBeGreaterThan(at('https://kiro.dev/downloads/'));
  });
});

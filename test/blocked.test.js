import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { placeDetails } from '../src/details.js';
import { overviewResponse } from '../src/overview.js';
import { searchWeb } from '../src/web.js';
import { blocking } from './rules.js';

const pages = [{ title: 'Tulip garden', url: 'https://www.tulips.example.org/a', content: 'a tulip garden' }, { title: 'Tulip garden two', url: 'https://garden.example.com/', content: 'a tulip garden' }];
const asked = [];
const fetch = async (url) => { asked.push(String(url)); return String(url).startsWith('https://searx.test/') ? Response.json({ results: pages }) : new Response('', { status: 503 }); };
const ask = async (cache = null) => (await searchWeb('tulip garden', { fetch, cache, searx: { url: 'https://searx.test', token: 'x' }, soft: 0 })).results?.map((r) => new URL(r.url).host);
beforeEach(() => blocking());
afterEach(async () => { await blocking(); asked.length = 0; });

describe('a blocked site (docs/adr/0010)', () => {
  test('is in no web results, with its subdomains', async () => {
    expect((await ask()).sort()).toEqual(['garden.example.com', 'www.tulips.example.org']);
    await blocking('tulips.example.org');
    expect(await ask()).toEqual(['garden.example.com']);
  });
  test('leaves an answer that was kept before', async () => {
    const store = new Map();
    const cache = { match: async (k) => store.get(k.url)?.clone(), put: async (k, v) => void store.set(k.url, v) };
    await ask(cache);
    const before = asked.length;
    await blocking('tulips.example.org');
    expect(await ask(cache)).toEqual(['garden.example.com']);
    expect(asked.length).toBe(before); // from the kept answer
  });
  test('leaves the pages that only mean the same, also kept ones', async () => {
    const kept = [{ title: 'Bulbs', url: 'https://tulips.example.org/b', snippet: 'flowers', source: 'flisk' }];
    const cache = { match: async (k) => (k.url.includes('/cache/near/') ? Response.json(kept) : undefined), put: async () => {} };
    const near = async () => (await searchWeb('tulip garden', { fetch: async () => Response.json({}), cache, near: {}, db: {}, only: ['flisk', 'wikipedia'] })).results?.map((r) => r.url);
    expect(await near()).toEqual(['https://tulips.example.org/b']);
    await blocking('tulips.example.org');
    expect((await near()) ?? []).toEqual([]);
  });
  test('an overview and a place that were kept with it are not shown again', async () => {
    const overview = { match: async () => Response.json({ sources: [{ n: 1, url: 'https://tulips.example.org/a' }, { n: 2 }], text: 'Tulips [1].' }) };
    const place = { match: async () => Response.json({ website: 'https://tulips.example.org/', websiteFrom: 'web' }), put: async () => {} };
    const both = async () => [
      (await overviewResponse('tulip garden', {}, { cachedOnly: true, fetch, cache: overview }).text()).includes('Tulips [1].'),
      (await placeDetails({ name: 'Tulip garden' }, { fetch, cache: place })).website,
    ];
    expect(await both()).toEqual([true, 'https://tulips.example.org/']);
    await blocking('tulips.example.org');
    expect(await both()).toEqual([false, '']);
  });
  test('the engines are asked for their moderate setting', async () => {
    await ask();
    expect(asked.find((u) => u.startsWith('https://searx.test/'))).toContain('safesearch=1');
    expect(asked.find((u) => u.includes('duckduckgo'))).toContain('kp=-1');
  });
});

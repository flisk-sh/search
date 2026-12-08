import { describe, expect, test } from 'bun:test';
import { codeRetries, searchWeb } from '../src/web.js';
import { resultsPage } from '../src/page.js';

// SearXNG as it behaves live: pages that name neither word for the mistyped code, real ones for the words it knows.
const engine = (pages) => async (url) => {
  const u = new URL(url);
  if (u.hostname !== 'searx.test') return new Response('no', { status: 503 });
  const hit = pages[u.searchParams.get('q')] || ['Something else'];
  return Response.json({ results: hit.map((title, i) => ({ title, url: `https://example.com/${i}`, content: '' })) });
};
const ask = (q, pages) => searchWeb(q, { fetch: engine(pages), cache: null, searx: { url: 'https://searx.test', token: 't' } });

describe('an empty search with a mistyped model code', () => {
  test('the swapped spelling that pages name is shown, and said', async () => {
    const r = await ask('3fa acemagic', { 'f3a acemagic': ['Acemagic F3A review'], acemagic: ['Acemagic'] });
    expect(r.shownFor).toBe('f3a acemagic');
    expect(r.results[0].title).toBe('Acemagic F3A review');
  });
  test('with no spelling confirmed, the other words are searched', async () => {
    const r = await ask('3fa acemagic', { acemagic: ['Acemagic mini PCs'] });
    expect(r.shownFor).toBe('acemagic');
  });
  test('still nothing stays an error, and a question without a code is not retried', async () => {
    expect((await ask('3fa acemagic', {})).error).toBeDefined();
    expect(codeRetries('coffee ljubljana')).toEqual({ swapped: [], without: '' });
  });
  test('the page says which words the results are for', () => {
    const h = resultsPage({ q: '3fa acemagic', tab: 'web', web: [{ title: 'A', url: 'https://a.test/', snippet: '' }], places: [], shownFor: 'f3a acemagic', chat: 'https://chat.test', maps: 'https://maps.test' });
    expect(h).toContain('Showing results for “f3a acemagic”.');
  });
});

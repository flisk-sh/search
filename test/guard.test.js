import { describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { guard, isCrawler, fromThePage, refuse } from '../src/guard.js';

const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si', PUBLIC_ORIGIN: 'https://search.flisk.si' };
const deps = { fetch: async () => new Response('no', { status: 503 }), cache: null };
const req = (path, headers = {}) => new Request(`https://search.flisk.si${path}`, { headers });
const limiter = (success) => ({ limit: async () => ({ success }) });

describe('bot guard', () => {
  test('a crawler that names itself is refused on pages but not on /mcp', async () => {
    const ua = { 'user-agent': 'Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)' };
    const page = await guard(req('/?q=cafe', ua), env);
    expect(page.status).toBe(403);
    expect(page.headers.get('x-robots-tag')).toContain('noindex');
    // an agent's user agent often looks like a bot's: /mcp stays open
    expect(await guard(req('/mcp', ua), env)).toBeNull();
  });

  test('search engines and browsers pass', async () => {
    expect(await guard(req('/?q=cafe', { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }), env)).toBeNull();
    expect(await guard(req('/?q=cafe', { 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15' }), env)).toBeNull();
    expect(isCrawler('')).toBe(false); // tests, curl and bun dev send none
  });

  test('an address over its budget gets a 429 with retry-after', async () => {
    const r = await guard(req('/api/search?q=x', { 'cf-connecting-ip': '203.0.113.9' }), { ...env, RATE: limiter(false) });
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('60');
    // under budget, a broken limiter, or no binding at all: carry on
    expect(await guard(req('/api/search?q=x', { 'cf-connecting-ip': '203.0.113.9' }), { ...env, RATE: limiter(true) })).toBeNull();
    expect(await guard(req('/api/search?q=x', { 'cf-connecting-ip': '203.0.113.9' }), { ...env, RATE: { limit: async () => { throw new Error('down'); } } })).toBeNull();
    expect(await guard(req('/api/search?q=x'), env)).toBeNull();
  });

  test('the AI overview answers only the page itself', async () => {
    expect(await guard(req('/api/overview?q=x'), env)).not.toBeNull();
    expect(await guard(req('/api/overview?q=x', { referer: 'https://search.flisk.si/?q=x' }), env)).toBeNull();
    expect(await guard(req('/api/overview?q=x', { 'sec-fetch-site': 'same-origin' }), env)).toBeNull();
    expect(fromThePage(req('/api/overview?q=x', { referer: 'https://evil.example/?q=x' }), env)).toBe(false);
  });

  test('robots.txt is never gated, so a crawler can read that it is not wanted', async () => {
    const r = await handle(req('/robots.txt', { 'user-agent': 'GPTBot/1.2', 'cf-connecting-ip': '203.0.113.9' }), { ...env, RATE: limiter(false) }, deps);
    expect(r.status).toBe(200);
    const t = await r.text();
    expect(t).toContain('User-agent: GPTBot\nDisallow: /');
    expect(t).toContain('Disallow: /*?');
  });

  test('a refused page reaches no source: the search fetch is never called', async () => {
    let called = false;
    const r = await handle(req('/?q=cafe', { 'user-agent': 'Scrapy/2.11' }), env, { fetch: async () => { called = true; return new Response('no', { status: 503 }); }, cache: null });
    expect(r.status).toBe(403);
    expect(called).toBe(false);
  });

  test('refuse is plain text and never cached', () => {
    const r = refuse('nope');
    expect(r.headers.get('content-type')).toContain('text/plain');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});

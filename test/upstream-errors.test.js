import { describe, expect, it } from 'bun:test';
import { handle } from '../src/index.js';
import { overviewResponse } from '../src/overview.js';

const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const deadFetch = async () => { throw new Error('network down'); };
const emptyFetch = async () => new Response(JSON.stringify({ query: { search: [] }, items: [], hits: [], results: [] }), { status: 200 });

describe('upstream error signalling (#56)', () => {
  it('/api/search returns 503 upstream_unavailable with sources when every upstream fails', async () => {
    const res = await handle(new Request('https://search.flisk.si/api/search?q=quarterly+report+numbers'), env, { fetch: deadFetch, cache: null });
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body.error).toBe('upstream_unavailable');
    expect(body.sources).toBeTruthy();
  });

  it('results page shows outage + retry copy instead of "No web results" when every upstream fails', async () => {
    const res = await handle(new Request('https://search.flisk.si/?q=quarterly+report+numbers'), env, { fetch: deadFetch, cache: null });
    const html = await res.text();
    expect(html).toContain('Search sources are not answering right now.');
    expect(html).toContain('Try again');
    expect(html).not.toContain('No web results');
  });

  it('healthy zero-result query still returns 200 and "No web results"', async () => {
    const api = await handle(new Request('https://search.flisk.si/api/search?q=xyzzyqwertynonexistent'), env, { fetch: emptyFetch, cache: null });
    expect(api.status).toBe(200);
    const body = await api.json();
    expect(body.web).toEqual([]);
    expect(body.error).toBeUndefined();

    const page = await handle(new Request('https://search.flisk.si/?q=xyzzyqwertynonexistent'), env, { fetch: emptyFetch, cache: null });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('No web results');
  });

  it('MCP search_web marks upstream_unavailable as degraded and retryable', async () => {
    const req = new Request('https://search.flisk.si/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_web', arguments: { q: 'quarterly report numbers' } } })
    });
    const res = await handle(req, env, { fetch: deadFetch, cache: null });
    const rpc = await res.json();
    const out = rpc.result.structuredContent;
    expect(out.results).toEqual([]);
    expect(out.degraded).toBe(true);
    expect(out.note).toContain('upstream_unavailable');
  });

  it('AI overview emits a retryable error when every upstream fails', async () => {
    const res = overviewResponse('quarterly report numbers', { ...env, AI: { run: async () => new ReadableStream() } }, { fetch: deadFetch, cache: null });
    const text = await res.text();
    expect(text).toContain('event: error');
    expect(text).toContain('"retryable":true');
    expect(text).not.toContain('Nothing to base an overview on.');
  });
});

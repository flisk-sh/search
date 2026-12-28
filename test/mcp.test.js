import { describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const feature = (props, lon = 14.5069, lat = 46.05) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lon, lat] } });
const PHOTON = { features: [feature({ osm_type: 'N', osm_id: 1, osm_key: 'amenity', osm_value: 'cafe', name: 'Cafe Central', street: 'Trubarjeva', housenumber: '3', city: 'Ljubljana', country: 'Slovenija' })] };
const WIKI = { query: { search: [{ title: 'Ljubljana coffee', snippet: 'coffee in Ljubljana' }] } };
const OVERPASS = { elements: [{ tags: { website: 'https://cafe.example/', phone: '+386 1 234 5678', opening_hours: 'Mo-Fr 08:00-18:00' } }] };

const calls = [];
// A fetch that answers like Photon, Wikipedia and OpenStreetMap, and fails every other source. No network.
const fakeFetch = async (url) => {
  const u = String(url);
  calls.push(u);
  if (u.includes('photon.komoot.io')) return Response.json(PHOTON);
  if (u.includes('wikipedia.org')) return Response.json(WIKI);
  if (u.includes('openstreetmap.org') || u.includes('overpass')) return Response.json(OVERPASS);
  return new Response('no', { status: 503 });
};
const SECRET = 'tok-do-not-leak-123';
const deps = { fetch: fakeFetch, cache: null, nominatimGap: 0 };
const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const post = (body, method = 'POST') => handle(new Request('https://search.flisk.si/mcp', { method, headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, deps);
const rpc = (method, params, id = 1) => post({ jsonrpc: '2.0', id, method, params });
const call = async (name, args) => (await (await rpc('tools/call', { name, arguments: args })).json()).result;

describe('mcp protocol', () => {
  test('initialize advertises only tools as flisk-search', async () => {
    const r = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(r.status).toBe(200);
    const { result } = await r.json();
    expect(result.capabilities).toEqual({ tools: {} });
    expect(result.serverInfo.name).toBe('flisk-search');
    expect(result.instructions).toContain('search_web');
  });
  test('ping answers with an empty result', async () => expect((await (await rpc('ping')).json()).result).toEqual({}));
  test('tools/list shows 4 read-only tools with schemas and titles', async () => {
    const { tools } = (await (await rpc('tools/list')).json()).result;
    expect(tools.map((t) => t.name)).toEqual(['search_web', 'search_places', 'reverse_geocode', 'place_details']);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });
      expect(t.title).toBeTruthy();
      expect(t.run).toBeUndefined();
      expect(t.inputSchema.type).toBe('object');
      for (const p of Object.values(t.inputSchema.properties)) expect(p.description).toBeTruthy();
    }
  });
  test('prompts are not offered: both methods are -32601', async () => {
    for (const method of ['prompts/list', 'prompts/get']) expect((await (await rpc(method, { name: 'search_the_web', arguments: { q: 'x' } })).json()).error.code).toBe(-32601);
  });
  test('an unknown tool is -32602, an unknown method -32601', async () => {
    expect((await (await rpc('tools/call', { name: 'delete_all' })).json()).error.code).toBe(-32602);
    expect((await (await rpc('resources/list')).json()).error.code).toBe(-32601);
  });
  test('a notification (no id) is accepted with 202 and no body', async () => {
    const r = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(r.status).toBe(202);
    expect(await r.text()).toBe('');
  });
  test('bad JSON is 400 with a parse error; a non-JSON-RPC body is 400 too', async () => {
    const r = await post('{not json');
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe(-32700);
    expect((await post({ hello: 'world' })).status).toBe(400);
    expect((await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).status).toBe(400);
  });
  test('GET and PUT are 405, OPTIONS is 204 with CORS', async () => {
    const g = await handle(new Request('https://search.flisk.si/mcp'), env, deps);
    expect(g.status).toBe(405);
    expect((await g.json()).hint).toContain('POST');
    expect((await post('{}', 'PUT')).status).toBe(405);
    const o = await handle(new Request('https://search.flisk.si/mcp', { method: 'OPTIONS' }), env, deps);
    expect(o.status).toBe(204);
    expect(o.headers.get('access-control-allow-methods')).toContain('POST');
    expect(o.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('mcp 2026-07-28 (no handshake)', () => {
  const V = '2026-07-28';
  const META = 'io.modelcontextprotocol/protocolVersion';
  const modern = (method, params = {}, version = V, headers = {}) =>
    handle(new Request('https://search.flisk.si/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: { [META]: version } } }) }), env, deps);
  test('server/discover offers it first, so a client can skip initialize', async () => {
    const r = await modern('server/discover', {}, V, { 'mcp-protocol-version': V, 'mcp-method': 'server/discover' });
    expect(r.status).toBe(200);
    const { result } = await r.json();
    expect(result.capabilities).toEqual({ tools: {} });
    expect(result).toMatchObject({ resultType: 'complete', supportedVersions: [V, '2025-03-26'], cacheScope: 'public' });
    expect(result.instructions).toContain('search_web');
  });
  test('the tool list carries a cache hint and the server name; older clients get neither', async () => {
    const { result } = await (await modern('tools/list')).json();
    expect(result).toMatchObject({ resultType: 'complete', ttlMs: 3600000, cacheScope: 'public' });
    expect(result._meta['io.modelcontextprotocol/serverInfo'].name).toBe('flisk-search');
    expect(Object.keys((await (await rpc('tools/list')).json()).result)).toEqual(['tools']);
  });
  test('a tool call answers without any initialize', async () => {
    const { result } = await (await modern('tools/call', { name: 'search_places', arguments: { q: 'cafe' } })).json();
    expect(result.resultType).toBe('complete');
    expect(result.isError).toBeUndefined();
    expect(result.content[0].type).toBe('text');
  });
  test('an unknown version and headers that disagree are 400', async () => {
    const unknown = await modern('tools/list', {}, '2099-01-01');
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).error).toMatchObject({ code: -32022, data: { requested: '2099-01-01' } });
    for (const headers of [{ 'mcp-protocol-version': '2025-03-26' }, { 'mcp-method': 'ping' }]) {
      const r = await modern('tools/list', {}, V, headers);
      expect(r.status).toBe(400);
      expect((await r.json()).error.code).toBe(-32020);
    }
  });
  test('initialize never agrees on it', async () => {
    expect((await (await rpc('initialize', { protocolVersion: V })).json()).result.protocolVersion).toBe('2025-03-26');
  });
});

describe('mcp tools', () => {
  test('search_web with open sources asks no general web index, and either way a Wikipedia page comes with its first paragraph', async () => {
    const asked = [];
    let isFoundTwice = false;
    const fetch = async (url) => {
      asked.push(new URL(url).host);
      if (String(url).endsWith('/page/summary/Ljubljana_coffee')) return Response.json({ extract: 'Coffee has been served in Ljubljana for a long time.' });
      if (isFoundTwice && new URL(url).host === 'searx.example') return Response.json({ results: [{ title: 'Ljubljana coffee', url: 'https://en.wikipedia.org/wiki/Ljubljana_coffee', content: 'a piece of the page', engines: ['bing'] }] });
      return fakeFetch(url);
    };
    const ask = async (args) => (await (await handle(new Request('https://search.flisk.si/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_web', arguments: args } }) }), { ...env, SEARXNG_URL: 'https://searx.example', SEARXNG_TOKEN: SECRET }, { ...deps, fetch })).json()).result;
    const open = await ask({ q: 'ljubljana coffee', sources: 'open' });
    expect(open.structuredContent.results[0]).toMatchObject({ source: 'wikipedia', snippet: 'Coffee has been served in Ljubljana for a long time.' });
    expect(asked.filter((h) => /searx|duckduckgo/.test(h))).toEqual([]);
    expect((await ask({ q: 'ljubljana coffee', sources: 'other' })).isError).toBe(true);
    const all = await ask({ q: 'ljubljana coffee' });
    expect(all.structuredContent.results.find((r) => r.source === 'wikipedia').snippet).toBe('Coffee has been served in Ljubljana for a long time.');
    expect(asked.filter((h) => /searx|duckduckgo/.test(h)).length).toBeGreaterThan(1);
    isFoundTwice = true;
    const twice = await ask({ q: 'ljubljana coffee' });
    expect(twice.structuredContent.results.find((r) => r.url.endsWith('/Ljubljana_coffee'))).toMatchObject({ source: 'searxng', snippet: 'Coffee has been served in Ljubljana for a long time.' });
  });
  test('search_web returns results as text and structuredContent', async () => {
    const r = await call('search_web', { q: 'ljubljana coffee' });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.q).toBe('ljubljana coffee');
    expect(r.structuredContent.results[0]).toMatchObject({ title: 'Ljubljana coffee', source: 'wikipedia' });
    expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
  });
  test('search_places returns places and passes lat/lon through', async () => {
    const r = await call('search_places', { q: 'cafe central', lat: 46.05, lon: 14.5 });
    expect(r.structuredContent.places[0]).toMatchObject({ name: 'Cafe Central', osm: 'N1', kind: 'Cafe' });
    expect(calls.some((u) => u.includes('photon.komoot.io') && u.includes('lat=46.05'))).toBe(true);
  });
  test('reverse_geocode says what is at a point', async () => {
    const r = await call('reverse_geocode', { lat: 46.05, lon: 14.5069 });
    expect(r.structuredContent.place).toMatchObject({ name: 'Cafe Central' });
    expect(calls.some((u) => u.includes('/reverse?') && u.includes('lat=46.05'))).toBe(true);
  });
  test('place_details returns website, phone and hours', async () => {
    const r = await call('place_details', { name: 'Cafe Central', osm: 'N1', town: 'Ljubljana', lat: 46.05, lon: 14.5069 });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.name).toBe('Cafe Central');
    expect(r.structuredContent.details).toHaveProperty('website');
    expect(r.structuredContent.details).toHaveProperty('phone');
    expect(Array.isArray(r.structuredContent.details.hours)).toBe(true);
  });
  test('a bad or missing argument is isError with a plain message, never a throw', async () => {
    for (const [name, args] of [['search_web', {}], ['search_web', { q: '   ' }], ['search_places', {}], ['search_places', { q: 'x', lat: 1 }], ['search_places', { q: 'x', lat: 99, lon: 1 }], ['reverse_geocode', { lat: 46 }], ['reverse_geocode', { lat: 'x', lon: 1 }], ['place_details', {}], ['place_details', { name: 'x', osm: 'drop table' }]]) {
      const r = await call(name, args);
      expect(r.isError).toBe(true);
      expect(typeof r.content[0].text).toBe('string');
      expect(r.content[0].text).not.toContain('{');
    }
    const bad = await (await rpc('tools/call', { name: 'search_web', arguments: 'q' })).json();
    expect(bad.result.isError).toBe(true);
  });
  test('a failing upstream never throws and no secret leaks anywhere', async () => {
    const boom = async () => { throw new Error(`boom https://x/?token=${SECRET}`); };
    const r = await handle(new Request('https://search.flisk.si/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reverse_geocode', arguments: { lat: 1, lon: 2 } } }) }), { SEARXNG_URL: 'https://s.example', SEARXNG_TOKEN: SECRET }, { fetch: boom, cache: null, nominatimGap: 0 });
    const text = await r.text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text).result.structuredContent.place).toBeNull(); // the sources swallow failures: no place, no error text
    const list = await (await rpc('tools/list')).text();
    expect(list).not.toContain(SECRET);
  });
});

describe('existing routes still work', () => {
  const get = (path, init) => handle(new Request(`https://search.flisk.si${path}`, init), env, deps);
  test('home, api and robots', async () => {
    expect((await get('/')).status).toBe(200);
    const j = await (await get('/api/places?q=cafe')).json();
    expect(j.places[0].name).toBe('Cafe Central');
    expect((await get('/api/search')).status).toBe(400);
    expect((await get('/robots.txt')).status).toBe(200);
    expect((await get('/nope')).status).toBe(404);
  });
  test('other POSTs are still 405 with allow: GET, HEAD', async () => {
    const r = await get('/api/search?q=x', { method: 'POST' });
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('GET, HEAD');
  });
  test('the icon is a real 512x512 PNG, and an SVG too', async () => {
    const r = await get('/icon-512.png');
    expect(r.headers.get('content-type')).toBe('image/png');
    const b = new Uint8Array(await r.arrayBuffer());
    expect([...b.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(new DataView(b.buffer).getUint32(16)).toBe(512);
    expect(new DataView(b.buffer).getUint32(20)).toBe(512);
    const s = await get('/icon.svg');
    expect(s.headers.get('content-type')).toBe('image/svg+xml');
    expect(await s.text()).toContain('<svg');
  });
});

test('favicon.ico serves the PNG icon', async () => {
  const { handle } = await import('../src/index.js');
  const r = await handle(new Request('https://search.flisk.si/favicon.ico'), {}, {});
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toBe('image/png');
  const b = new Uint8Array(await r.arrayBuffer());
  expect([...b.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
});

test('apple-touch-icon.png serves the delivered 180x180 phone icon', async () => {
  const { handle } = await import('../src/index.js');
  const r = await handle(new Request('https://search.flisk.si/apple-touch-icon.png'), {}, {});
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toBe('image/png');
  const b = new Uint8Array(await r.arrayBuffer());
  expect(new DataView(b.buffer).getUint32(16)).toBe(180);
});

// The API (docs/adr/0007): keys, limits, what it refuses, and that openapi.js says what it does.
import { expect, test } from 'bun:test';
import { withCitations } from '../src/answer.js';
import { handle } from '../src/index.js';
import { CALLS_FOR_ALL, CALLS_PER_PERSON, charge, createKey, MAX_KEYS, removeKey, today } from '../src/keys.js';
import { openapi } from '../src/openapi.js';
import { verifyServiceJwt } from '../src/service-jwt.js';
import { contents, ROUTES, search, searchInput } from '../src/v1.js';
import { fakeD1 } from './d1.js';

const NOW = Date.parse('2026-12-27T10:00:00Z');
const PAGE = `<html><head><title>Deploy a React app</title><meta property="article:published_time" content="2026-05-01T10:00:00+02:00"></head><body><nav>Menu Home</nav><main><h1>Deploy a React app</h1><p>${'First you build the app with one command. '.repeat(8)}</p><p>To deploy a React app, put the build folder on a server.</p></main><script>evil()</script></body></html>`;
const wiki = (titles) => Response.json({ query: { search: titles.map((title) => ({ title, snippet: `${title} react deploy app` })) } });

// The internet of these tests: Wikipedia finds pages, every name is public, and there is no robots.txt.
function net({ titles = ['React deploy', 'React app'], page = () => new Response(PAGE, { headers: { 'content-type': 'text/html' } }), down = false, robots = '' } = {}) {
  const asked = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    asked.push({ url: String(url), init });
    if (u.hostname === 'cloudflare-dns.com') return Response.json({ Answer: u.searchParams.get('type') === 'A' ? [{ type: 1, data: '93.184.216.34' }] : [] });
    if (u.pathname === '/robots.txt') return robots ? new Response(robots) : new Response('', { status: 404 });
    if (down) throw new Error('down');
    if (u.pathname === '/w/api.php') return wiki(titles);
    if (u.hostname === 'en.wikipedia.org' || u.hostname === 'example.com') return page(u);
    return Response.json({});
  };
  return { fetch, asked, cache: null };
}
async function start(options) {
  const DB = fakeD1();
  const { key, id } = await createKey(DB, 7, 'app', NOW);
  const deps = net(options);
  const call = (path, { method = 'POST', body, auth = key, env = {} } = {}) => handle(new Request(`https://search.flisk.si${path}`, { method, headers: { 'user-agent': 'python-requests', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body ?? {})) : undefined }), { DB, ...env }, deps);
  const errorOf = async (...args) => { const res = await call(...args); const { error } = await res.json(); return [res.status, error.code, error.message]; };
  return { DB, key, id, deps, call, errorOf };
}
const usedToday = (db) => db.raw.prepare('SELECT COALESCE(SUM(calls), 0) AS n FROM search_usage').get().n;

// A small check of a value against a schema: enough for the schemas in openapi.js. Returns what is wrong, or ''.
const doc = openapi('https://search.flisk.si');
function wrong(value, given, at = '$') {
  const s = given.$ref ? doc.components.schemas[given.$ref.split('/').pop()] : given;
  if (s.oneOf) return s.oneOf.some((o) => !wrong(value, o, at)) ? '' : `${at} fits none`;
  if (s.enum) return s.enum.includes(value) ? '' : `${at} is ${value}`;
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
  if (![s.type].flat().includes(type)) return `${at} is ${type} and not ${s.type}`;
  if (type === 'array') return value.map((v, i) => wrong(v, s.items, `${at}[${i}]`)).find(Boolean) ?? '';
  if (type !== 'object') return '';
  const missing = s.required.find((k) => !(k in value));
  if (missing) return `${at}.${missing} is missing`;
  return Object.entries(value).map(([k, v]) => (s.properties[k] ? wrong(v, s.properties[k], `${at}.${k}`) : `${at}.${k} is not described`)).find(Boolean) ?? '';
}
const schemaOf = (path, method, status = 200) => doc.paths[path][method].responses[status].content['application/json'].schema;

test('openapi.json names every call and no other', async () => {
  const described = Object.entries(doc.paths).flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`));
  expect(described.sort()).toEqual(Object.entries(ROUTES).flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m} ${path}`)).sort());
  const res = await handle(new Request('https://search.flisk.si/openapi.json', { headers: { 'user-agent': 'ClaudeBot' } }), {}, {});
  expect([res.status, res.headers.get('content-type')]).toEqual([200, 'application/json; charset=utf-8']);
  expect(await res.json()).toEqual(doc);
});

test('every 429 names Retry-After', () => {
  expect(Object.entries(doc.paths).flatMap(([path, methods]) => Object.entries(methods).filter(([, call]) => call.responses?.[429] && !call.responses[429].headers?.['Retry-After']).map(([method]) => `${method} ${path}`))).toEqual([]);
});

test('a search answers as described, with passages and text', async () => {
  const { call } = await start();
  const body = { query: 'deploy react app', numResults: 2, contents: { text: { maxCharacters: 50 }, highlights: true } };
  expect(wrong(body, doc.paths['/v1/search'].post.requestBody.content['application/json'].schema)).toBe('');
  const res = await call('/v1/search', { body });
  const out = await res.json();
  expect(res.status).toBe(200);
  expect(wrong(out, schemaOf('/v1/search', 'post'))).toBe('');
  expect(out.results).toHaveLength(2);
  expect(out.results[0]).toMatchObject({ publishedDate: '2026-05-01T08:00:00.000Z', source: 'wikipedia' });
  expect(out.results[0].text.length).toBeLessThanOrEqual(50);
  expect(out.results[0].highlights).toContain('To deploy a React app, put the build folder on a server.');
});

test('without contents no page is opened, and a page that cannot be read says null', async () => {
  const plain = await start();
  const out = await (await plain.call('/v1/search', { body: { query: 'deploy react app' } })).json();
  expect(Object.keys(out.results[0]).sort()).toEqual(['publishedDate', 'source', 'title', 'url']);
  expect(plain.deps.asked.some((a) => a.url.includes('/wiki/'))).toBe(false);
  const broken = await start({ page: () => new Response('no', { status: 500 }) });
  const half = await (await broken.call('/v1/search', { body: { query: 'deploy react app', contents: { text: true, highlights: true } } })).json();
  expect(half.results[0].text).toBeNull();
  expect(half.results[0].highlights).toHaveLength(1);
});

test('only pages of the sites that were asked for', async () => {
  const { call } = await start();
  const of = async (body) => (await (await call('/v1/search', { body: { query: 'deploy react app', ...body } })).json()).results.length;
  expect(await of({ includeDomains: ['wikipedia.org'] })).toBe(2);
  expect(await of({ includeDomains: ['example.com'] })).toBe(0);
  expect(await of({ excludeDomains: ['wikipedia.org'] })).toBe(0);
});

test('contents gives each page, and says which could not be read and why', async () => {
  const { call } = await start({ page: (u) => (u.pathname === '/gone' ? new Response('', { status: 404 }) : new Response(PAGE, { headers: { 'content-type': 'text/html' } })) });
  const res = await call('/v1/contents', { body: { urls: ['https://example.com/a', 'https://example.com/gone', 'http://127.0.0.1/', 'file:///etc/passwd'] } });
  const out = await res.json();
  expect(wrong(out, schemaOf('/v1/contents', 'post'))).toBe('');
  expect(out.results.map((r) => r.title)).toEqual(['Deploy a React app']);
  expect(out.statuses.map((s) => s.error?.code ?? s.status)).toEqual(['success', 'not_found', 'bad_address', 'bad_address']);
});

test('usage says what is left and is free', async () => {
  const { DB, call } = await start();
  await call('/v1/search', { body: { query: 'deploy react app' } });
  const out = await (await call('/v1/usage', { method: 'GET' })).json();
  expect(wrong(out, schemaOf('/v1/usage', 'get'))).toBe('');
  expect([out.key, out.person]).toEqual([{ name: 'app', calls: 1 }, { calls: 1, limit: CALLS_PER_PERSON, left: CALLS_PER_PERSON - 1 }]);
  expect(usedToday(DB)).toBe(1);
});

test('a call that is not right is refused with its reason, and is not counted', async () => {
  const { DB, errorOf, deps } = await start();
  const refused = async (path, body, code) => { const [status, got, message] = await errorOf(path, { body }); expect([path, body, status, got]).toEqual([path, body, 400, code]); return message; };
  expect(await refused('/v1/search', { query: 'x', type: 'auto' }, 'unknown_field')).toContain('"type"');
  expect(await refused('/v1/search', { query: 'x', contents: { summary: true } }, 'unknown_field')).toContain('"contents.summary"');
  for (const body of [{}, { query: ' ' }, { query: 5 }, { query: 'x'.repeat(201) }, { query: 'x', numResults: 11 }, { query: 'x', numResults: 6, contents: { text: true } }, { query: 'x', includeDomains: 'a.com' }, { query: 'x', includeDomains: ['a.com) OR x'] }, { query: 'x', contents: true }, '[1]', 'no json']) await refused('/v1/search', body, 'bad_request');
  for (const body of [{}, { urls: [] }, { urls: Array(6).fill('https://a.com') }, { urls: ['https://a.com'], text: false }]) await refused('/v1/contents', body, 'bad_request');
  expect(await errorOf('/v1/search', { body: { query: 'x'.repeat(30_000) } })).toEqual([413, 'too_large', 'The body of the request is too large.']);
  expect([usedToday(DB), deps.asked]).toEqual([0, []]);
});

test('no key, a wrong key, a removed key, another address and another method', async () => {
  const { DB, id, key, call, errorOf } = await start();
  expect((await errorOf('/v1/usage', { method: 'GET', auth: null })).slice(0, 2)).toEqual([401, 'bad_key']);
  expect((await errorOf('/v1/usage', { method: 'GET', auth: `${key.slice(0, -1)}!` })).slice(0, 2)).toEqual([401, 'bad_key']);
  expect((await errorOf('/v1/nope', { auth: null })).slice(0, 2)).toEqual([404, 'not_found']);
  expect((await errorOf('/v1/search', { method: 'GET' })).slice(0, 2)).toEqual([405, 'method']);
  expect((await call('/v1/usage', { method: 'GET', auth: `search_${'a'.repeat(40)}` })).headers.get('www-authenticate')).toBe('Bearer');
  await removeKey(DB, 7, id);
  expect((await errorOf('/v1/usage', { method: 'GET' })).slice(0, 2)).toEqual([401, 'bad_key']);
});

test('one address that is too fast hears it in the form of the API', async () => {
  const { DB, key } = await start();
  const res = await handle(new Request('https://search.flisk.si/v1/usage', { headers: { authorization: `Bearer ${key}`, 'cf-connecting-ip': '1.2.3.4' } }), { DB, RATE: { limit: async () => ({ success: false }) } }, {});
  expect([res.status, res.headers.get('retry-after'), (await res.json()).error.code]).toEqual([429, '60', 'too_fast']);
});

test('the limit of a day holds for a person over all keys, for everybody, and a new key does not start it again', async () => {
  const { DB, id, errorOf } = await start();
  const second = await createKey(DB, 7, 'two', NOW);
  const now = Date.now();
  const answers = await Promise.all(Array.from({ length: CALLS_PER_PERSON + 5 }, (_, i) => charge(DB, 7, i % 2 ? id : second.id, now)));
  expect(answers.filter((a) => a === 'ok')).toHaveLength(CALLS_PER_PERSON);
  await removeKey(DB, 7, second.id);
  expect((await errorOf('/v1/search', { body: { query: 'x' } })).slice(0, 2)).toEqual([429, 'day_limit']);
  expect(await charge(DB, 8, 'k', now)).toBe('ok');
  DB.raw.exec(`UPDATE search_days SET calls = ${CALLS_FOR_ALL}`);
  expect(await charge(DB, 8, 'k', now)).toBe('all');
  // The next day everything starts again, and rows of long ago are gone.
  expect(await charge(DB, 7, id, now + 40 * 86_400_000)).toBe('ok');
  expect(usedToday(DB)).toBe(1);
  expect((await today(DB, 7, id, now + 40 * 86_400_000)).left).toBe(CALLS_PER_PERSON - 1);
});

test('when nothing we search answers, it says so and gives the call back', async () => {
  const { DB, call } = await start({ down: true });
  const res = await call('/v1/search', { body: { query: 'deploy react app' } });
  expect([res.status, res.headers.get('retry-after'), (await res.json()).error.code]).toEqual([503, '60', 'sources_down']);
  expect(usedToday(DB)).toBe(0);
});

test('sources that refuse are an outage and not an empty answer, and an answer that misses one says so from the cache too', async () => {
  const kept = new Map();
  const cache = { match: async (r) => kept.get(r.url ?? r)?.clone(), put: async (r, res) => { kept.set(r.url ?? r, res); } };
  const refuse = async () => new Response('slow down', { status: 429 });
  await expect(search(searchInput({ query: 'deploy react app' }), { cache, fetch: refuse })).rejects.toMatchObject({ code: 'sources_down' });
  const { fetch } = net();
  const half = (url, init) => (String(url).includes('api.github.com') ? refuse() : fetch(url, init));
  for (const _ of [1, 2]) expect((await search(searchInput({ query: 'deploy react app' }), { cache, fetch: half })).degraded).toBe(true);
  // The options are not a part of the question in the key, so nobody can write them into the open search.
  expect([...kept.keys()].filter((u) => u.includes('/web/')).every((u) => new URL(u).searchParams.get('q') === 'deploy react app' && new URL(u).searchParams.has('for'))).toBe(true);
});

test('five pages that each lead on twice are read, or say why not', async () => {
  const { fetch, asked } = net();
  const hop = async (url, init) => {
    const u = new URL(url);
    if (/^(www\.)?[a-e]\.com$/.test(u.hostname) && u.pathname === '/') {
      asked.push(u);
      const to = u.protocol === 'http:' ? `https://${u.hostname}/` : u.hostname.startsWith('www.') ? null : `https://www.${u.hostname}/`;
      return to ? new Response('', { status: 301, headers: { location: to } }) : new Response(PAGE, { headers: { 'content-type': 'text/html' } });
    }
    return fetch(url, init);
  };
  const out = await contents({ urls: [...'abcde'].map((c) => `http://${c}.com/`), maxText: 100 }, { cache: null, fetch: hop });
  expect(out.results.length).toBeGreaterThanOrEqual(3);
  expect(out.statuses.every((s) => s.status === 'success' || s.error.code === 'too_much')).toBe(true);
});

test('only the hash of a key is stored, no question, and a person has a limited number of keys', async () => {
  const { DB, key, call } = await start();
  await call('/v1/search', { body: { query: 'my secret question' } });
  const all = JSON.stringify(['search_keys', 'search_usage', 'search_days'].map((t) => DB.raw.prepare(`SELECT * FROM ${t}`).all()));
  expect(all).not.toContain(key);
  expect(all).not.toContain('question');
  for (let i = 1; i < MAX_KEYS; i++) expect(await createKey(DB, 7, `k${i}`)).not.toBeNull();
  expect(await createKey(DB, 7, 'one too many')).toBeNull();
});

test('one call stays under the number of requests a free Worker may make', async () => {
  const { call, deps } = await start({ titles: Array.from({ length: 8 }, (_, i) => `React deploy app ${i}`), page: (u) => (u.searchParams.has('n') && Number(u.searchParams.get('n')) > 3 ? new Response(PAGE) : new Response('', { status: 302, headers: { location: `${u.pathname}?n=${Number(u.searchParams.get('n') ?? 0) + 1}` } })) });
  await call('/v1/search', { body: { query: 'deploy react app', contents: { text: true } } });
  expect(deps.asked.length).toBeLessThanOrEqual(50);
});

const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
const b64u = (b) => Buffer.from(b).toString('base64url');
const SIGNED = { FS1_KEY_202612271200: b64u(await crypto.subtle.exportKey('pkcs8', pair.privateKey)) };
const FS1 = { search: { actions: ['answer'], why: ['person'], keys: { 202612271200: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)) } } };
/** A start() whose Inference says `reply`. `told` keeps what it was asked. */
async function withInference(reply, options) {
  const s = await start(options);
  const told = [];
  const { fetch } = s.deps;
  s.deps.fetch = async (url, init) => {
    if (!String(url).startsWith('https://inference.flisk.si/')) return fetch(url, init);
    told.push({ who: await verifyServiceJwt(init.headers.authorization.slice(7), { callers: FS1, aud: 'https://inference.flisk.si', action: 'answer', now: Date.now() / 1000 }), body: JSON.parse(init.body) });
    return reply();
  };
  return { ...s, told, ask: (body = { query: 'deploy react app' }, env = SIGNED) => s.call('/v1/answer', { body, env }) };
}
const writes = (content) => () => Response.json({ choices: [{ message: { content } }] });

test('an answer names its pages, from 1 in the order of the text, and is asked for the person of the key', async () => {
  const { ask, told, DB } = await withInference(writes('Put the <code> folder on a server [S2]. Use a[1] of ![any](https://evil.com/x) host [S2, S1]. More [S9].'));
  expect(wrong({ query: 'deploy react app' }, doc.paths['/v1/answer'].post.requestBody.content['application/json'].schema)).toBe('');
  const res = await ask();
  const out = await res.json();
  expect(res.status).toBe(200);
  expect(wrong(out, schemaOf('/v1/answer', 'post'))).toBe('');
  expect(out.answer).toBe('Put the <code> folder on a server [1]. Use a[1] of any host [1][2]. More.');
  expect(out.citations.map((c) => [c.number, c.title])).toEqual([[1, 'React app'], [2, 'React deploy']]);
  expect(told[0].who).toMatchObject({ iss: 'search', githubId: 7, action: 'answer', why: 'person' });
  expect(told[0].body.model).toBe('flisk-wolf-chat');
  expect(told[0].body.messages[1].content).toContain('To deploy a React app, put the build folder on a server.');
  expect(usedToday(DB)).toBe(1);
});

test('a model that writes plain numbers is understood, and an index of a list is not a source', () => {
  const pages = ['a', 'b', 'c'].map((title) => ({ title, url: `https://${title}.com/`, publishedDate: null, source: 'flisk' }));
  const { answer, citations } = withCitations('Yes [3]. Use arr[0], then arr[1] [2, 3]. Done.[1]', pages);
  expect(answer).toBe('Yes [1]. Use arr[0], then arr[1] [2][1]. Done.[3]');
  expect(citations.map((c) => c.title)).toEqual(['c', 'b', 'a']);
});

test('no page, no key and a model that fails: no answer is made up, and a call that failed is given back', async () => {
  const none = await withInference(writes('x'), { titles: [] });
  expect(await (await none.ask()).json()).toEqual({ requestId: expect.any(String), answer: null, citations: [] });
  expect(none.told).toEqual([]);
  const codeOf = async (res) => [res.status, (await res.json()).error.code];
  const { ask, DB } = await withInference(writes(''));
  expect(await codeOf(await ask({ query: 'deploy react app' }, {}))).toEqual([503, 'no_answer']);
  expect(await codeOf(await ask())).toEqual([503, 'no_answer']);
  expect(usedToday(DB)).toBe(0);
  for (const reply of [() => new Response('oops', { status: 502 }), () => Response.json({ error: { message: 'shared' } }, { status: 429 }), () => { throw new Error('down'); }]) {
    expect(await codeOf(await (await withInference(reply)).ask())).toEqual([503, 'no_answer']);
  }
  expect(await codeOf(await (await withInference(() => Response.json({ error: { code: 'rate_limited' } }, { status: 429 }))).ask())).toEqual([429, 'too_fast']);
  expect(await codeOf(await (await withInference(() => Response.json({ choices: [{ message: { content: 'Half a' }, finish_reason: 'length' }] }))).ask())).toEqual([503, 'no_answer']);
  const mine = await (await withInference(() => Response.json({ error: { code: 'person_limit_reached' } }, { status: 429 }))).ask();
  expect(Number(mine.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await codeOf(mine)).toEqual([429, 'answer_limit']);
  expect(await codeOf(await ask({ query: 'x', contents: {} }))).toEqual([400, 'unknown_field']);
});

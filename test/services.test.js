// What other Flisk services may do here, and nothing else (flisk-sh/connectors ADR 0171).
import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { createKey } from '../src/keys.js';
import { findPages, indexSize, step } from '../src/pages.js';
import { signServiceJwt } from '../src/service-jwt.js';
import { appAddress } from '../src/services.js';
import { fakeD1 } from './d1.js';

const KID = '202612270000';
const HOST = 'https://search.flisk.si';
const b64 = (buffer) => Buffer.from(buffer).toString('base64url');
const pair = async () => { const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); return { key: b64(await crypto.subtle.exportKey('pkcs8', k.privateKey)), pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)) }; };
const KEYS = { ship: await pair(), platform: await pair(), account: await pair() };
function world() {
  let woken = 0;
  const env = { DB: fakeD1(), READER: { idFromName: (n) => n, get: () => ({ fetch: async () => { woken++; return new Response(null); } }) }, ...Object.fromEntries(Object.entries(KEYS).map(([n, k]) => [`FS1_PUB_${n.toUpperCase()}_${KID}`, k.pub])) };
  const call = async (iss, action, method, path, { body, id = 7, why = 'person', aud = HOST, token } = {}) => {
    const jwt = token ?? await signServiceJwt({ iss, kid: KID, aud, login: 'ada', githubId: id, action, why }, KEYS[iss].key, Date.now() / 1000);
    const res = await handle(new Request(HOST + path, { method, headers: { authorization: `Bearer ${jwt}`, 'cf-connecting-ip': '1.1.1.1' }, ...(body && { body: JSON.stringify(body) }) }), env);
    return { status: res.status, body: res.status === 204 || !res.headers.get('content-type')?.includes('json') ? null : await res.json(), jwt };
  };
  const live = (id, url, o = {}) => call('ship', 'app_live', 'PUT', `/service/apps/${id}`, { body: { url, sleeps: o.sleeps }, id: o.owner ?? 7 });
  return { env, call, live, woken: () => woken };
}
const site = (pages) => ({ resolve: async () => ['93.184.216.34'], cache: null, fetch: async (u) => (pages[u] ? new Response(`<title>${pages[u]}</title><p>${pages[u]} text`, { headers: { 'content-type': 'text/html' } }) : new Response('', { status: pages.down ? 503 : 404 })) });
const work = async (db, deps, now = Date.now()) => { let n = 0; while ((await step(db, now, { ...deps, memo: new Map() })).did) if (++n > 50) throw new Error('it never ends'); return n; };
const found = async (db, q) => (await findPages(db, q)).map((r) => r.url);

test('Ship brings in an app and takes it out', async () => {
  const w = world();
  const url = 'https://kite.app.flisk.si/';
  expect((await w.live('p1', url)).status).toBe(200);
  expect(w.woken()).toBe(1);
  await work(w.env.DB, site({ [url]: 'Kites' }));
  expect(await found(w.env.DB, 'kites')).toEqual([url]);
  expect(w.env.DB.raw.query('SELECT user_id, proof FROM search_owners').all()).toEqual([{ user_id: 7, proof: 'ship' }]);
  expect((await w.live('p1', 'https://kite.flisk.sh')).status).toBe(200); // it got a short name
  await work(w.env.DB, site({ 'https://kite.flisk.sh/': 'Kites' }));
  expect(await found(w.env.DB, 'kites')).toEqual(['https://kite.flisk.sh/']);
  const gone = await w.call('ship', 'app_gone', 'DELETE', '/service/apps/p1', { why: 'cleanup', id: null });
  expect(gone.status).toBe(200);
  expect(await indexSize(w.env.DB)).toEqual({ sites: 0, pages: { in: 0, waiting: 0, out: 0 }, byMeaning: 0 });
  expect((await w.call('ship', 'app_gone', 'DELETE', '/service/apps/p1')).status).toBe(200); // again is fine
});

test('an app that sleeps stays in the index and is not asked again until Ship says it is up', async () => {
  const w = world();
  const url = 'https://owl.app.flisk.si/';
  await w.live('p2', url, { sleeps: true });
  await work(w.env.DB, site({ [url]: 'Owls' }));
  expect(await work(w.env.DB, { fetch: () => { throw new Error('it asked'); } }, Date.now() + 90 * 86_400_000)).toBe(1); // it only notes that it sleeps
  expect(await work(w.env.DB, {}, Date.now() + 900 * 86_400_000)).toBe(0);
  expect(await found(w.env.DB, 'owls')).toEqual([url]);
  await w.live('p2', url, { sleeps: true });
  await work(w.env.DB, site({ down: true }));
  expect(await found(w.env.DB, 'owls')).toEqual([url]);
  await w.live('p2', url, { sleeps: true });
  await work(w.env.DB, site({}), Date.now() + 31 * 60_000); // its turn came when it was asleep, and Ship says 404 for it
  expect(await found(w.env.DB, 'owls')).toEqual([url]);
  await w.live('p2', url, { sleeps: true });
  await work(w.env.DB, site({ [url]: 'Falcons' }));
  expect([await found(w.env.DB, 'owls'), await found(w.env.DB, 'falcons')]).toEqual([[], [url]]);
});

test('what happens while a page is being read is not lost', async () => {
  const w = world();
  const url = 'https://owl.app.flisk.si/';
  await w.live('p1', url, { sleeps: true });
  await step(w.env.DB, Date.now(), { ...site({}), memo: new Map() }); // the list
  const during = (then) => ({ ...site({}), memo: new Map(), fetch: async (u) => { if (u !== url) return new Response('', { status: 404 }); await then(); return new Response('<title>Old</title>', { headers: { 'content-type': 'text/html' } }); } });
  await step(w.env.DB, Date.now(), during(async () => { await Bun.sleep(2); await w.live('p1', url, { sleeps: true }); }));
  await work(w.env.DB, site({ [url]: 'Penguins' }));
  expect(await found(w.env.DB, 'penguins')).toEqual([url]);
  await w.live('p1', url);
  await step(w.env.DB, Date.now(), { ...site({}), memo: new Map() });
  await step(w.env.DB, Date.now(), during(() => w.call('ship', 'app_gone', 'DELETE', '/service/apps/p1')));
  expect([await indexSize(w.env.DB), (await step(w.env.DB, Date.now(), site({}))).next]).toEqual([{ sites: 0, pages: { in: 0, waiting: 0, out: 0 }, byMeaning: 0 }, null]);
});

test('an address that another app gets does not keep the old text', async () => {
  const w = world();
  const url = 'https://name.flisk.sh/';
  await w.live('a', url, { sleeps: true });
  await work(w.env.DB, site({ [url]: 'Apples' }));
  await w.live('b', url, { sleeps: true, owner: 8 });
  expect(await found(w.env.DB, 'apples')).toEqual([]);
  await w.call('ship', 'app_gone', 'DELETE', '/service/apps/a');
  expect((await indexSize(w.env.DB)).sites).toBe(1);});

test('two people who deploy the same repository: one page of each text', async () => {
  const w = world();
  const pages = { 'https://a1.app.flisk.si/': 'Todo list', 'https://a2.app.flisk.si/': 'Todo list' };
  await w.live('a', 'https://a1.app.flisk.si/');
  await w.live('b', 'https://a2.app.flisk.si/', { owner: 8 });
  await work(w.env.DB, site(pages));
  expect(await found(w.env.DB, 'todo list')).toEqual(['https://a1.app.flisk.si/']);
  await w.call('ship', 'app_gone', 'DELETE', '/service/apps/a');
  expect(await found(w.env.DB, 'todo list')).toEqual(['https://a2.app.flisk.si/']);
});

test('only addresses of apps', async () => {
  for (const bad of ['https://example.com/', 'https://flisk.sh/', 'https://app.flisk.si/', 'http://a.app.flisk.si/', 'https://a.b.app.flisk.si/', 'https://a.app.flisk.si.evil.com/', 'https://x@a.flisk.sh/', 'https://a.flisk.sh:8443/', 'https://ship.flisk.si/', '', null]) expect([bad, appAddress(bad)]).toEqual([bad, '']);
  expect(appAddress('https://a-b.app.flisk.si/x?y')).toBe('https://a-b.app.flisk.si/');
  expect((await world().live('p', 'https://example.com')).body.error.code).toBe('bad_address');
});

test('Platform makes, lists and ends keys for the person of the token', async () => {
  const w = world();
  const made = await w.call('platform', 'key_create', 'POST', '/service/keys', { body: { name: ' my  app ' } });
  expect([made.status, made.body.name, made.body.key]).toEqual([201, 'my app', expect.stringMatching(/^search_/)]);
  const list = await w.call('platform', 'key_list', 'GET', '/service/keys');
  expect(list.body.keys).toHaveLength(1);
  expect(JSON.stringify(list.body)).not.toContain(made.body.key);
  expect((await w.call('platform', 'key_list', 'GET', '/service/keys', { id: 8 })).body.keys).toEqual([]);
  const path = `/service/keys/${made.body.id}`;
  expect((await w.call('platform', 'key_revoke', 'DELETE', path, { id: 8 })).status).toBe(404);
  expect((await w.call('platform', 'key_revoke', 'DELETE', path)).status).toBe(200);
  expect((await w.call('platform', 'key_create', 'POST', '/service/keys', { body: { name: '' } })).status).toBe(400);
});

test('Platform lists and adds sites and has a page read again, for the person of the token, and can do no more', async () => {
  const w = world();
  const add = (url, id) => w.call('platform', 'site_add', 'POST', '/service/sites', { body: { url }, id });
  const list = async (id) => (await w.call('platform', 'site_list', 'GET', '/service/sites', { id })).body.sites;
  const made = await add('kites.example');
  expect([made.status, made.body.state]).toEqual([201, 'unproven']);
  expect((await add('localhost')).body.error).toMatchObject({ code: 'bad_address', message: 'This is not the address of a public site.' });
  expect((await list()).map((s) => s.address)).toEqual(['https://kites.example/']);
  expect(await list(8)).toEqual([]);
  // An app of theirs on Ship: its pages, and one is read again.
  await w.live('p1', 'https://kite.app.flisk.si/');
  await work(w.env.DB, site({ 'https://kite.app.flisk.si/': 'Kites' }));
  const pages = (id) => w.call('platform', 'page_list', 'GET', '/service/sites/p1/pages', { id });
  expect((await pages()).body.pages).toMatchObject([{ url: 'https://kite.app.flisk.si/', state: 'in' }]);
  expect((await pages(8)).status).toBe(404);
  const again = (id) => w.call('platform', 'page_read_again', 'POST', '/service/sites/p1/pages', { body: { url: 'https://kite.app.flisk.si/' }, id });
  expect((await again()).body.error.code).toBe('just_read');
  expect((await again(8)).status).toBe(404);
  w.env.DB.raw.run("UPDATE search_pages SET read_at = '2026-01-01T00:00:00.000Z'");
  expect((await again()).status).toBe(202);
  // Proving and taking out stay in the cabinet of Search.
  for (const [method, path] of [['DELETE', `/service/sites/${made.body.id}`], ['POST', `/service/sites/${made.body.id}/proof`], ['DELETE', '/service/sites/p1/pages']]) expect((await w.call('platform', 'site_add', method, path, { body: method === 'POST' ? {} : undefined })).status).toBe(404);
  expect((await w.call('ship', 'site_list', 'GET', '/service/sites')).status).toBe(401);
});

test('nobody else, nothing else, and each change once', async () => {
  const w = world();
  const keys = ['POST', '/service/keys', { body: { name: 'x' } }];
  expect((await handle(new Request(`${HOST}/service/keys`), w.env)).status).toBe(401);
  expect((await w.call('ship', 'key_create', ...keys)).status).toBe(401);
  expect((await w.call('platform', 'app_live', 'PUT', '/service/apps/a', { body: { url: 'https://a.flisk.sh' } })).status).toBe(401);
  expect((await w.call('platform', 'key_list', ...keys)).status).toBe(401); // a token for reading
  expect((await w.call('platform', 'key_create', 'POST', '/service/keys', { body: { name: 'x' }, why: 'approved' })).status).toBe(401);
  expect((await w.call('platform', 'key_create', 'POST', '/service/keys', { body: { name: 'x' }, id: null })).status).toBe(403);
  expect((await w.call('platform', 'key_create', 'POST', '/service/keys', { body: { name: 'x' }, aud: 'https://ship.flisk.si' })).status).toBe(401);
  const one = await w.call('platform', 'key_create', ...keys);
  expect((await w.call('platform', 'key_create', 'POST', '/service/keys', { body: { name: 'x' }, token: one.jwt })).body.error.code).toBe('used');
  expect((await w.call('platform', 'key_list', 'GET', '/service/other')).status).toBe(404);
});

test('a new key of a service can be tested', async () => {
  const w = world();
  for (const iss of ['ship', 'platform', 'account']) expect((await w.call(iss, 'check', 'GET', '/fs1/check', { why: 'cleanup' })).status).toBe(204);
  expect((await w.call('ship', 'app_live', 'GET', '/fs1/check')).status).toBe(401);
});

test('a person downloads and deletes what is kept about them', async () => {
  const w = world();
  await createKey(w.env.DB, 7, 'mine');
  await createKey(w.env.DB, 8, 'of somebody else');
  await w.live('p1', 'https://kite.app.flisk.si/');
  const got = (await w.call('account', 'person_read', 'GET', '/person-data')).body;
  expect([got.data.keys.length, got.data.sites[0].address]).toEqual([1, 'https://kite.app.flisk.si/']);
  expect((await w.call('account', 'person_delete', 'DELETE', '/person-data')).body.status).toBe('completed');
  const left = (t) => w.env.DB.raw.query(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  expect(['search_keys', 'search_usage', 'search_owners', 'search_sites'].map(left)).toEqual([1, 0, 0, 0]);
  expect((await w.call('ship', 'person_read', 'GET', '/person-data')).status).toBe(401);
});

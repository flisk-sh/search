// Sites that people add to our own index (docs/adr/0008): proof, pages, removal, and that nobody touches the site of another person.
import { expect, test } from 'bun:test';
import { isBlocked } from '../src/gate.js';
import { handle } from '../src/index.js';
import { createKey } from '../src/keys.js';
import { openapi } from '../src/openapi.js';
import { addApp, addSites, findPages, removeBlocked, step } from '../src/pages.js';
import { checkOneProof, lookForProof, MAX_MISSES, MAX_SITES, ROUTES, sitePrefix } from '../src/sites.js';
import { fakeD1 } from './d1.js';
import { blocking } from './rules.js';

const DAY = 86_400_000;
const page = (title, more = '') => `<html><head><title>${title}</title>${more}</head><body><p>${title} text</p></body></html>`;
/** The internet: { address: html }, and TXT records by name. A text without "<" is a file, and { to } leads on. */
function web(pages = {}, txt = {}) {
  const it = { pages, txt, asked: [] };
  it.deps = {
    cache: null, resolve: async () => ['93.184.216.34'],
    fetch: async (address) => {
      const u = new URL(address);
      it.asked.push(u.href);
      if (u.hostname === 'cloudflare-dns.com') return Response.json({ Answer: (it.txt[u.searchParams.get('name')] ?? []).map((data) => ({ type: 16, data })) });
      const found = it.pages[u.href];
      if (found === undefined) return new Response('', { status: 404 });
      if (found.to) return new Response('', { status: 302, headers: { location: found.to } });
      return new Response(found, { headers: { 'content-type': found.includes('<') ? 'text/html' : 'text/plain' } });
    },
  };
  return it;
}
async function start(net = web()) {
  const DB = fakeD1();
  let woken = 0;
  const env = { DB, READER: { idFromName: (n) => n, get: () => ({ fetch: async () => { woken++; return new Response(null); } }) } };
  const as = async (userId) => {
    const { key } = await createKey(DB, userId, 'k');
    return async (method, path, body) => {
      const res = await handle(new Request(`https://search.flisk.si/v1${path}`, { method, headers: { authorization: `Bearer ${key}` }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, net.deps);
      const said = await res.json();
      return { status: res.status, body: said, code: said.error?.code };
    };
  };
  const work = async (now = Date.now()) => { let n = 0; while ((await step(DB, now, { ...net.deps, memo: new Map() })).did) if (++n > 200) throw new Error('it never ends'); };
  return { DB, env, net, as, work, woken: () => woken, found: async (q) => (await findPages(DB, q)).map((r) => r.url) };
}
/** Adds and proves a site with a file. */
async function owned(w, me, address = 'https://kites.example/') {
  const { body } = await me('POST', '/sites', { url: address });
  const file = body.proofs.find((p) => p.kind === 'file');
  w.net.pages[file.address] = `${file.value}\n`;
  const proof = await me('POST', `/sites/${body.id}/proof`);
  expect([proof.status, proof.body.state, proof.body.proof]).toEqual([200, 'proven', 'file']);
  return body.id;
}

test('what a person types becomes one address of the site', async () => {
  expect(['kites.example', 'https://KITES.example', ' https://kites.example/?a=1#b ', 'https://kites.example/index.html'].map(sitePrefix)).toEqual(Array(4).fill('https://kites.example/'));
  expect(['http://a.github.io/shop', 'http://a.github.io/shop/', 'http://a.github.io/shop/index.html'].map(sitePrefix)).toEqual(Array(3).fill('http://a.github.io/shop/'));
  expect(['https://e.com/@first.last', 'https://e.com/v1.2'].map(sitePrefix)).toEqual(['https://e.com/@first.last/', 'https://e.com/v1.2/']);
  for (const bad of ['', null, 'kites', 'localhost', 'https://10.0.0.1', 'https://a.example:8080', 'ftp://a.example', 'https://me:pw@a.example']) expect(() => sitePrefix(bad)).toThrow('not the address');
  for (const app of ['https://shop.flisk.sh', 'shop-octo.app.flisk.si', 'https://shop.flisk.sh.']) expect(() => sitePrefix(app)).toThrow('no proof');
  await blocking('spam.example');
  expect([isBlocked('https://a.spam.example/'), isBlocked('https://notspam.example/')]).toEqual([true, false]);
  expect(() => sitePrefix('https://a.spam.example')).toThrow();
  await blocking();
});

test('nothing is read before the proof, and then the pages are found', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites', '<meta name="description" content="Build kites">') }));
  const me = await w.as(7);
  const made = await me('POST', '/sites', { url: 'kites.example' });
  expect([made.status, made.body.state, made.body.proofs.map((p) => p.kind)]).toEqual([201, 'unproven', ['file', 'meta', 'dns']]);
  await w.work();
  expect(w.net.asked).toEqual([]);
  expect((await me('POST', `/sites/${made.body.id}/proof`)).code).toBe('no_proof');
  expect((await me('GET', `/sites/${made.body.id}/pages`)).code).toBe('unproven');
  expect((await me('POST', '/sites', { url: 'https://kites.example/' })).body.id).toBe(made.body.id); // the same one again
  const id = await owned(w, me);
  expect(w.woken()).toBe(1);
  await w.work();
  expect(await w.found('kites')).toEqual(['https://kites.example/']);
  expect((await me('GET', '/sites')).body.sites).toEqual([{ id, address: 'https://kites.example/', state: 'proven', addedAt: expect.any(String), proof: 'file', pages: { in: 1, waiting: 0, out: 0 } }]);
});

test('each kind of proof works, and only in its own place', async () => {
  const claim = { prefix: 'https://a.example/', code: 'CODE' };
  const tag = '<meta name="flisk-site" content="CODE">';
  const by = async (pages, txt, c = claim) => lookForProof(c, web(pages, txt).deps);
  expect(await by({ 'https://a.example/flisk-site-CODE.txt': 'CODE\n' })).toBe('file');
  expect(await by({ 'https://a.example/': page('A', tag) })).toBe('meta');
  expect(await by({}, { 'a.example': ['"v=spf1"', '"flisk-site=CODE"'] })).toBe('dns');
  // A site that answers every address with its page, a tag in the text, another code, and a page that leads to another site.
  expect(await by({ 'https://a.example/flisk-site-CODE.txt': page('CODE') })).toBeNull();
  expect(await by({ 'https://a.example/': `<title>A</title><!-- ${tag} --><textarea>${tag}</textarea>` })).toBeNull();
  expect(await by({ 'https://a.example/': page('A', tag.replace('CODE', 'OTHER')) }, { 'a.example': ['"flisk-site=OTHER"'] })).toBeNull();
  expect(await by({ 'https://a.example/': { to: 'https://b.example/' }, 'https://b.example/': page('B', tag), 'https://a.example/flisk-site-CODE.txt': { to: 'https://b.example/c.txt' }, 'https://b.example/c.txt': 'CODE' })).toBeNull();
  // The name of a server says nothing about one folder of it.
  expect(await by({}, { 'a.example': ['"flisk-site=CODE"'] }, { ...claim, prefix: 'https://a.example/shop/' })).toBeNull();
});

test('nobody sees or changes the site of another person', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites') }));
  const [ana, bob] = [await w.as(1), await w.as(2)];
  const id = await owned(w, ana);
  await w.work();
  expect((await bob('GET', '/sites')).body.sites).toEqual([]);
  for (const [method, path, body] of [['GET', ''], ['DELETE', ''], ['POST', '/proof'], ['GET', '/pages'], ['POST', '/pages', { url: 'https://kites.example/' }], ['DELETE', '/pages?url=https://kites.example/'], ['POST', '/inspect', { url: 'https://kites.example/' }], ['GET', '/sitemaps'], ['PUT', '/sitemaps', { url: null }]]) {
    const { status, code } = await bob(method, `/sites/${id}${path}`, body);
    expect([method, path, status, code]).toEqual([method, path, 404, 'not_found']);
  }
  // Bob adds the same site: it is his only with a proof of his own, and then Ana still has hers.
  const his = (await bob('POST', '/sites', { url: 'https://kites.example/' })).body;
  expect([his.state, (await bob('POST', `/sites/${his.id}/proof`)).code]).toEqual(['unproven', 'no_proof']);
  await owned(w, bob);
  expect((await ana('DELETE', `/sites/${id}`)).status).toBe(200);
  expect(await w.found('kites')).toEqual(['https://kites.example/']);
  expect((await bob('DELETE', `/sites/${his.id}`)).status).toBe(200);
  expect(await w.found('kites')).toEqual([]);
  expect(w.DB.raw.query("SELECT (SELECT COUNT(*) FROM search_claims) + (SELECT COUNT(*) FROM search_owners) + (SELECT COUNT(*) FROM search_sites) + (SELECT COUNT(*) FROM search_pages) AS n").get().n).toBe(0);
});

test('a page is taken out, stays out, and comes back when it is asked for', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites', '<meta name="robots" content="index">'), 'https://kites.example/secret': page('Kites secret'), 'https://kites.example/hidden': page('Hidden', '<meta name="robots" content="noindex">') }));
  w.net.pages['https://kites.example/sitemap.xml'] = '<urlset><url><loc>https://kites.example/secret</loc></url><url><loc>https://kites.example/hidden</loc></url></urlset>';
  const me = await w.as(7);
  const id = await owned(w, me);
  await w.work();
  const list = (await me('GET', `/sites/${id}/pages`)).body;
  expect(list.pages.map((p) => [p.url.split('/').pop(), p.state, p.why])).toEqual([['', 'in', null], ['hidden', 'out', 'the page says noindex'], ['secret', 'in', null]]);
  const secret = 'https://kites.example/secret';
  expect((await me('DELETE', `/sites/${id}/pages?url=${encodeURIComponent(secret)}`)).status).toBe(200);
  expect(await w.found('secret')).toEqual([]);
  await w.work(Date.now() + 40 * DAY);
  expect(await w.found('secret')).toEqual([]);
  expect((await me('GET', `/sites/${id}/pages?state=out`)).body.pages.map((p) => p.reason)).toEqual(['noindex', 'removed']);
  expect((await me('POST', `/sites/${id}/pages`, { url: secret })).body.state).toBe('waiting');
  await w.work();
  expect(await w.found('secret')).toEqual([secret]);
  const seen = (await me('POST', `/sites/${id}/inspect`, { url: secret })).body;
  expect(seen).toMatchObject({ url: secret, title: 'Kites secret', text: 'Kites secret text', state: 'in', reason: null });
});

test('a new page is read when it is asked for, but not one of another site, and not again and again', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites'), 'https://kites.example/new': page('Fresh') }));
  const me = await w.as(7);
  const id = await owned(w, me);
  await w.work();
  expect((await me('POST', `/sites/${id}/inspect`, { url: 'https://kites.example/new' })).code).toBe('not_known');
  expect((await me('POST', `/sites/${id}/pages`, { url: '/new' })).status).toBe(202);
  await w.work();
  expect(await w.found('fresh')).toEqual(['https://kites.example/new']);
  expect((await me('POST', `/sites/${id}/pages`, { url: '/new' })).code).toBe('just_read');
  for (const url of ['https://other.example/', 'https://kites.example.evil.com/', 'https://kites.example/a.png', 7]) expect((await me('POST', `/sites/${id}/pages`, { url })).code).toBe('bad_address');
  w.DB.raw.transaction(() => { for (let n = 0; n < 98; n++) w.DB.raw.run("INSERT INTO search_pages (site_id, url, next_at) SELECT site_id, ?, '9999' FROM search_pages LIMIT 1", [`https://kites.example/p${n}`]); })();
  expect((await me('POST', `/sites/${id}/pages`, { url: '/more' })).code).toBe('full');
});

test('the owner names a sitemap, on the same site only', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites'), 'https://kites.example/deep/box': page('Box kite'), 'https://kites.example/list.xml': '<urlset><loc>https://kites.example/deep/box</loc></urlset>' }));
  const me = await w.as(7);
  const id = await owned(w, me);
  await w.work();
  expect((await me('GET', `/sites/${id}/sitemaps`)).body).toEqual({ sitemap: null, isFound: false });
  expect((await me('PUT', `/sites/${id}/sitemaps`, { url: 'https://other.example/list.xml' })).code).toBe('bad_address');
  expect((await me('PUT', `/sites/${id}/sitemaps`, { url: '/list.xml' })).body.sitemap).toBe('https://kites.example/list.xml');
  await w.work();
  expect((await me('GET', `/sites/${id}/sitemaps`)).body).toEqual({ sitemap: 'https://kites.example/list.xml', isFound: true });
  expect(await w.found('box kite')).toEqual(['https://kites.example/deep/box']);
});

test('the proof is looked for every 30 days, and a site without it goes after a week', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites') }));
  const me = await w.as(7);
  const id = await owned(w, me);
  await w.work();
  let now = Date.now() + DAY;
  expect(await checkOneProof(w.DB, now, w.net.deps)).toBeGreaterThan(now + 28 * DAY);
  now += 30 * DAY;
  expect(await checkOneProof(w.DB, now, w.net.deps)).toBe(now + 30 * DAY);
  now += 30 * DAY;
  const file = Object.keys(w.net.pages).find((a) => a.includes('flisk-site'));
  const value = w.net.pages[file];
  delete w.net.pages[file];
  for (let n = 1; n < MAX_MISSES; n++) { expect(await checkOneProof(w.DB, now, w.net.deps)).toBe(now + DAY); now += DAY; }
  expect((await me('GET', `/sites/${id}`)).body.state).toBe('proven');
  expect(await checkOneProof(w.DB, now, w.net.deps)).toBe(Infinity);
  expect((await me('GET', `/sites/${id}`)).body.state).toBe('unproven');
  expect(await w.found('kites')).toEqual([]);
  w.net.pages[file] = value;
  expect((await me('POST', `/sites/${id}/proof`)).body.state).toBe('proven'); // the same code still counts
});

test('an app on Ship is in the list, and is turned off on Ship', async () => {
  const w = await start();
  const me = await w.as(7);
  const now = Date.now();
  await addApp(w.DB, { appId: 'app1', prefix: 'https://owl.flisk.sh/', sleeps: true, userId: 7, liveAt: now - DAY }, now);
  expect((await me('GET', '/sites')).body.sites).toMatchObject([{ id: 'app1', address: 'https://owl.flisk.sh/', state: 'proven', proof: 'ship' }]);
  expect((await me('DELETE', '/sites/app1')).code).toBe('on_ship');
  expect((await me('POST', '/sites/app1/pages', { url: 'https://owl.flisk.sh/' })).code).toBe('asleep');
  // A page that its owner took out stays out after the next deploy.
  w.DB.raw.run("INSERT INTO search_pages (site_id, url, state, reason, next_at) SELECT id, 'https://owl.flisk.sh/x', 'out', 'removed', '9999' FROM search_sites");
  await addApp(w.DB, { appId: 'app1', prefix: 'https://owl.flisk.sh/', sleeps: true, userId: 7 }, now);
  expect(w.DB.raw.query("SELECT next_at FROM search_pages WHERE reason = 'removed'").get().next_at).toBe('9999');
});

test('one of our own sites can have an owner, and stays when they leave', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites') }));
  await addSites(w.DB, ['https://kites.example/'], 'own', Date.now());
  const me = await w.as(7);
  const id = await owned(w, me);
  await w.work();
  await me('DELETE', `/sites/${id}`);
  expect(await w.found('kites')).toEqual(['https://kites.example/']);
});

test('the number of sites is limited, reading is free and a change is counted', async () => {
  const w = await start();
  const me = await w.as(7);
  for (let n = 0; n < MAX_SITES; n++) expect((await me('POST', '/sites', { url: `https://s${n}.example` })).status).toBe(201);
  expect((await me('POST', '/sites', { url: 'https://more.example' })).code).toBe('too_many_sites');
  expect((await me('GET', '/usage')).body.person.calls).toBe(MAX_SITES + 1);
  expect((await me('GET', '/sites')).body.sites).toHaveLength(MAX_SITES);
  expect((await me('GET', '/usage')).body.person.calls).toBe(MAX_SITES + 1);
  expect((await me('POST', '/sites', { address: 'x' })).code).toBe('unknown_field');
  expect((await me('PATCH', '/sites', {})).status).toBe(405);
});

test('openapi.json says what each call takes and gives', async () => {
  const doc = openapi('https://search.flisk.si');
  const fits = (value, schema, where) => {
    const s = schema.$ref ? doc.components.schemas[schema.$ref.split('/').pop()] : schema;
    if (Array.isArray(value)) return value.forEach((v) => fits(v, s.items, where));
    if (value === null || typeof value !== 'object') return expect([where, s.enum ? s.enum.includes(value) : [s.type].flat().includes(value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value)]).toEqual([where, true]);
    for (const k of s.required) expect([where, k, k in value]).toEqual([where, k, true]);
    return Object.entries(value).forEach(([k, v]) => { expect([where, k, Boolean(s.properties[k])]).toEqual([where, k, true]); fits(v, s.properties[k], `${where}.${k}`); });
  };
  for (const [path, methods] of Object.entries(ROUTES)) {
    for (const [method, call] of Object.entries(methods)) {
      const said = doc.paths[`/v1${path}`][method.toLowerCase()];
      expect([path, method, Object.keys(said.requestBody?.content['application/json'].schema.properties ?? {})]).toEqual([path, method, call.body ?? []]);
      expect([path, method, (said.parameters ?? []).filter((p) => p.in === 'query').map((p) => p.name)]).toEqual([path, method, call.query ?? []]);
    }
  }
  const w = await start(web({ 'https://kites.example/': page('Kites') }));
  const me = await w.as(7);
  const url = 'https://kites.example/';
  const check = async (method, path, body, template = path.replace(/^\/sites\/[^/?]+/, '/sites/{id}').replace(/\?.*/, '')) => {
    const { status, body: out } = await me(method, path, body);
    fits(out, doc.paths[`/v1${template}`][method.toLowerCase()].responses[status].content['application/json'].schema, `${method} ${template}`);
  };
  await check('POST', '/sites', { url });
  const id = await owned(w, me);
  await w.work();
  w.DB.raw.run("UPDATE search_pages SET read_at = '2026-01-01T00:00:00.000Z'");
  for (const [method, path, body] of [['GET', '/sites'], ['GET', `/sites/${id}`], ['POST', `/sites/${id}/proof`], ['GET', `/sites/${id}/pages`], ['POST', `/sites/${id}/inspect`, { url }], ['POST', `/sites/${id}/pages`, { url }], ['GET', `/sites/${id}/sitemaps`], ['PUT', `/sites/${id}/sitemaps`, { url: null }], ['DELETE', `/sites/${id}/pages?url=${url}`], ['DELETE', `/sites/${id}`]]) await check(method, path, body);
});

test('a page that is taken out while it is read stays out, and so does the same text at another address', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites', '<a href="/s">1</a><a href="/s/">2</a>').replace('</body>', '<a href="/s">1</a><a href="/s/">2</a></body>'), 'https://kites.example/s': page('Secret'), 'https://kites.example/s/': page('Secret') }));
  const me = await w.as(7);
  const id = await owned(w, me);
  await w.work();
  const [shown] = await w.found('secret');
  const takeOut = () => me('DELETE', `/sites/${id}/pages?url=${encodeURIComponent(shown)}`);
  expect((await takeOut()).status).toBe(200);
  expect(await w.found('secret')).toEqual([]);
  await me('POST', `/sites/${id}/pages`, { url: shown });
  // The site is slow, and its owner takes the page out before it answers.
  const slow = { ...w.net.deps, memo: new Map(), fetch: async (a) => { if (a === shown) await takeOut(); return w.net.deps.fetch(a); } };
  expect((await step(w.DB, Date.now(), slow)).did).toBe('page');
  expect(await w.found('secret')).toEqual([]);
  expect(w.DB.raw.query('SELECT state, reason FROM search_pages WHERE url = ?').get(shown)).toEqual({ state: 'out', reason: 'removed' });
});

test('a site that is removed while we look for its proof does not go in', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites') }));
  const me = await w.as(7);
  const { id, proofs } = (await me('POST', '/sites', { url: 'https://kites.example' })).body;
  const get = w.net.deps.fetch;
  w.net.deps.fetch = async (a) => { if (String(a) === proofs[0].address) { await me('DELETE', `/sites/${id}`); return new Response(proofs[0].value, { headers: { 'content-type': 'text/plain' } }); } return get(a); };
  expect((await me('POST', `/sites/${id}/proof`)).code).toBe('not_found');
  expect(w.DB.raw.query('SELECT (SELECT COUNT(*) FROM search_sites) + (SELECT COUNT(*) FROM search_owners) AS n').get().n).toBe(0);
});

test('a folder that is a site of its own has its pages, also when the whole host is one', async () => {
  const w = await start(web({ 'https://a.example/': page('Home').replace('</body>', '<a href="/shop/">s</a><a href="/shop/x">x</a><a href="/y">y</a></body>'), 'https://a.example/shop/': page('Shop'), 'https://a.example/shop/x': page('Box'), 'https://a.example/y': page('Yarn') }));
  const [ana, bob] = [await w.as(1), await w.as(2)];
  const all = await owned(w, ana, 'https://a.example/');
  await w.work();
  const shop = await owned(w, bob, 'https://a.example/shop/');
  const listed = async (who, id) => (await who('GET', `/sites/${id}/pages`)).body.pages.map((p) => new URL(p.url).pathname);
  expect([await listed(ana, all), await listed(bob, shop)]).toEqual([['/', '/y'], ['/shop/', '/shop/x']]);
  expect((await ana('POST', `/sites/${all}/pages`, { url: '/shop/z' })).code).toBe('other_site');
  await w.work(Date.now() + 8 * DAY);
  expect([await listed(ana, all), await listed(bob, shop)]).toEqual([['/', '/y'], ['/shop/', '/shop/x']]);
  expect((await bob('DELETE', `/sites/${shop}/pages?url=/shop/x`)).status).toBe(200);
});

test('a site that is blocked later leaves the index', async () => {
  const w = await start(web({ 'https://kites.example/': page('Kites') }));
  await owned(w, await w.as(7));
  await w.work();
  await blocking('other.example');
  await removeBlocked(w.DB);
  expect(await w.found('kites')).toHaveLength(1);
  await blocking('kites.example');
  await removeBlocked(w.DB);
  expect(await w.found('kites')).toEqual([]);
  await blocking();
});

test('a page that is asked for sees new rules in robots.txt at once, and a full site stays at its limit', async () => {
  const net = web({ 'https://kites.example/': page('Kites'), 'https://kites.example/robots.txt': 'User-agent: *\nDisallow: /new' });
  const kept = new Map();
  net.deps.cache = { match: async (r) => kept.get(r.url)?.clone(), put: async (r, v) => { kept.set(r.url, v); } };
  net.pages['https://kites.example/new'] = page('Fresh');
  const w = await start(net);
  const me = await w.as(7);
  const id = await owned(w, me);
  await me('POST', `/sites/${id}/pages`, { url: '/new' });
  await w.work();
  expect((await me('GET', `/sites/${id}/pages?state=out`)).body.pages[0].reason).toBe('robots');
  net.pages['https://kites.example/robots.txt'] = 'User-agent: *\nDisallow:';
  w.DB.raw.run("UPDATE search_pages SET read_at = '2026-01-01T00:00:00.000Z'");
  await me('POST', `/sites/${id}/pages`, { url: '/new' });
  await w.work();
  expect(await w.found('fresh')).toHaveLength(1);
  await me('DELETE', `/sites/${id}/pages?url=/new`);
  w.DB.raw.transaction(() => { for (let n = 0; n < 99; n++) w.DB.raw.run("INSERT INTO search_pages (site_id, url, next_at) SELECT site_id, ?, '9999' FROM search_pages LIMIT 1", [`https://kites.example/p${n}`]); })();
  expect((await me('POST', `/sites/${id}/pages`, { url: '/new' })).code).toBe('full');
});

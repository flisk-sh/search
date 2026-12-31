// The cabinet behind /console: who may read and change what.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CSP } from '../src/cabinet.js';
import { handle } from '../src/index.js';
import { CALLS_PER_PERSON } from '../src/keys.js';
import { fliskSession } from '../web/kit/server/flisk-session.js';
import { fakeD1 } from './d1.js';

const ORIGIN = 'https://search.flisk.si';
const auth = fliskSession({ slug: 'search' });
const newEnv = () => ({ DB: fakeD1(), PUBLIC_ORIGIN: ORIGIN, SESSION_SECRET: 's'.repeat(32), LOGIN_PUBLIC_KEY: 'x', ASSETS: { fetch: async (req) => (new URL(req.url).pathname === '/_console/' ? new Response('<title>Flisk Search</title>') : new Response('', { status: 404 })) } });
const wiki = { cache: null, fetch: async (url) => (String(url).includes('wikipedia') ? Response.json({ query: { search: [{ title: 'React deploy', snippet: 'react deploy' }] } }) : Response.json({})) };
async function as(env, user) {
  const cookie = user && (await auth.cookie(env, user)).split(';')[0];
  return (path, { method = 'GET', body, account = user?.id, origin = ORIGIN } = {}) => handle(new Request(ORIGIN + path, { method, headers: { ...(cookie ? { cookie } : {}), ...(account ? { 'x-flisk-account': String(account) } : {}), ...(method === 'GET' ? {} : { origin }) }, body: body && JSON.stringify(body) }), env, wiki);
}
const ANA = { login: 'ana', id: 1 };

test('a key is made, shown once, works in the API, and stops when it is removed', async () => {
  const env = newEnv();
  const ana = await as(env, ANA);
  const made = await ana('/api/console/keys', { method: 'POST', body: { name: '  my   app ' } });
  const { key, id, name } = await made.json();
  expect([made.status, name]).toEqual([201, 'my app']);
  expect(await (await ana('/api/console/keys')).text()).not.toContain(key);
  const usage = () => handle(new Request(`${ORIGIN}/v1/usage`, { headers: { authorization: `Bearer ${key}` } }), env, {});
  expect((await usage()).status).toBe(200);
  expect((await ana(`/api/console/keys/${id}`, { method: 'DELETE' })).status).toBe(200);
  expect((await usage()).status).toBe(401);
});

test('one person cannot see or remove the keys of another', async () => {
  const env = newEnv();
  const { id } = await (await (await as(env, ANA))('/api/console/keys', { method: 'POST', body: { name: 'a' } })).json();
  const bob = await as(env, { login: 'bob', id: 2 });
  expect((await (await bob('/api/console/keys')).json()).keys).toEqual([]);
  expect((await bob(`/api/console/keys/${id}`, { method: 'DELETE' })).status).toBe(404);
  expect((await (await (await as(env, ANA))('/api/console/keys')).json()).keys).toHaveLength(1);
});

test('nothing without a sign-in, from another site, or for an account that was switched', async () => {
  const env = newEnv();
  const nobody = await as(env, null);
  for (const path of ['/api/console/keys', '/api/console/use']) expect((await nobody(path)).status).toBe(401);
  const ana = await as(env, ANA);
  expect((await ana('/api/console/keys', { method: 'POST', body: { name: 'a' }, origin: 'https://evil.com' })).status).toBe(403);
  expect((await ana('/api/console/keys', { method: 'POST', body: { name: 'a' }, account: 2 })).status).toBe(409);
  expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM search_keys').get().n).toBe(0);
});

test('a question tried here is a real search, and counts', async () => {
  const ana = await as(newEnv(), ANA);
  const { results } = await (await ana('/api/console/try', { method: 'POST', body: { query: 'react deploy' } })).json();
  expect(results[0].title).toBe('React deploy');
  const bad = await ana('/api/console/try', { method: 'POST', body: { query: '' } });
  expect([bad.status, typeof (await bad.json()).error]).toEqual([400, 'string']);
  const use = await (await ana('/api/console/use')).json();
  expect([use.today.left, use.days.map((d) => [d.keyId, d.calls])]).toEqual([CALLS_PER_PERSON - 1, [['console', 1]]]);
});

test('a database that fails is said in the form that the cabinet reads', async () => {
  const env = newEnv();
  const ana = await as(env, ANA);
  env.DB = { prepare() { throw new Error('D1 is down'); } };
  const res = await ana('/api/console/keys');
  expect([res.status, (await res.json()).error]).toEqual([500, 'Something broke on our side. Try again.']);
});

test('the built file has the same protection as the page', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  expect(headers).toContain(`Content-Security-Policy: ${CSP}`);
  expect(headers).toContain('X-Frame-Options: DENY');
});

test('the pages, and where a sign-in ends', async () => {
  const env = newEnv();
  const go = await as(env, null);
  const page = await go('/keys');
  expect([page.status, page.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"), await page.text()]).toEqual([200, true, '<title>Flisk Search</title>']);
  expect((await go('/console/nope')).status).toBe(404);
  expect((await handle(new Request(`${ORIGIN}/console`), {}, {})).status).toBe(503);
  // The home page of the site has no accounts, so both a good and a bad sign-in end in the cabinet.
  expect((await go('/auth/start?switch=1&next=%2F')).headers.getSetCookie()[0]).toContain('%2Fconsole');
  expect((await go('/auth/done?s=x')).headers.get('location')).toBe('/console?signin=failed');
});

test('the robot has a page, and crawlers may read what is meant for them', async () => {
  for (const path of ['/bot', '/llms.txt', '/openapi.json']) expect([path, (await handle(new Request(ORIGIN + path, { headers: { 'user-agent': 'GPTBot' } }), {}, {})).status]).toEqual([path, 200]);
  expect(await (await handle(new Request(`${ORIGIN}/bot`), {}, {})).text()).toContain('FliskSearchBot');
});

test('the search pages lead to the cabinet, and offer "Sign in" only without a session', async () => {
  const env = newEnv();
  const [nobody, ana] = [await as(env), await as(env, ANA)];
  for (const path of ['/', '/?q=react%20deploy']) {
    const [out, signedIn] = [await (await nobody(path)).text(), await (await ana(path)).text()];
    expect(out).toContain('<a href="/console">Sites and API</a>');
    expect(out).toContain('href="/auth/start?next=%2Fconsole"');
    expect(signedIn).toContain('<a href="/console">Sites and API</a>');
    expect(signedIn).not.toContain('/auth/start');
  }
  // A sign-in that was started and a session that was ended are not sessions.
  for (const cookie of ['__Host-flisk_search_state=a.b', '__Host-flisk_search=']) {
    const page = await handle(new Request(`${ORIGIN}/`, { headers: { cookie } }), env, wiki);
    expect(await page.text()).toContain('/auth/start');
  }
});

test('old addresses lead to the new ones', async () => {
  for (const [old, now] of [['/console/use', '/usage'], ['/console/keys?lang=uk', '/keys?lang=uk'], ['/?q=a&tab=images&lang=fr', '/images?q=a&lang=fr'], ['/zh/?q=a&tab=web', '/web?q=a&lang=zh'], ['/?q=a&tab=all', '/?q=a'], ['/?tab=web', '/']]) {
    const res = await handle(new Request(`${ORIGIN}${old}`), {}, {});
    expect([res.status, res.headers.get('location')]).toEqual([301, now]);
  }
});

// The cabinet at /console (docs/adr/0007): sign-in, and what its pages read and change. The pages are static files built from web/. The
// sign-in and the checks before a call are those of every Flisk portal (web/kit/server/portal.ts, copied from flisk-sh/portal-template).
import { createWorker, fail, json } from '../web/kit/server/portal.ts';
import { failed } from '../web/kit/server/trace.js';
import { CONSOLE, createKey, history, listKeys, MAX_KEYS, MAX_NAME, nameOf, removeKey, today } from './keys.js';
import { startReader } from './reader.js';
import { ROUTES as SITES, routeOf } from './sites.js';
import { ApiError, bodyOf, counted, search, searchInput, siteCall } from './v1.js';

async function change(work) {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return fail(e.status, [e.message, e.hint].filter(Boolean).join(' '));
  }
}

async function api({ req, env, url, user, now, deps }) {
  const { pathname: path } = url;
  const { method } = req;
  if (!path.startsWith('/api/console/')) return null;
  if (!env.DB) return fail(503, 'The cabinet is not ready yet.');
  if (path === '/api/console/keys' && method === 'GET') return json({ keys: await listKeys(env.DB, user.id), max: MAX_KEYS });
  if (path === '/api/console/keys' && method === 'POST') return change(async () => {
    const name = nameOf((await bodyOf(req)).name);
    if (!name || name.length > MAX_NAME) return fail(400, `Give the key a name of 1 to ${MAX_NAME} characters.`);
    const made = await createKey(env.DB, user.id, name, now);
    return made ? json(made, 201) : fail(409, `You have ${MAX_KEYS} keys, which is the most. Remove one first.`);
  });
  const one = /^\/api\/console\/keys\/([A-Za-z0-9]{16})$/.exec(path);
  if (one && method === 'DELETE') return (await removeKey(env.DB, user.id, one[1])) ? json({ ok: true }) : fail(404, 'This key is gone already.');
  if (path === '/api/console/use' && method === 'GET') {
    const { calls, limit, left, resetsAt, day } = await today(env.DB, user.id, CONSOLE, now);
    return json({ today: { day, calls, limit, left, resetsAt }, days: await history(env.DB, user.id, now), keys: await listKeys(env.DB, user.id) });
  }
  const site = routeOf(path.slice('/api/console'.length));
  const call = site && SITES[site.path][method];
  if (call) return change(async () => {
    const wake = async () => { if (env.READER) await startReader(env.READER); };
    const { status = 200, body } = await siteCall({ call, id: site.id, request: req, env, userId: user.id, keyId: CONSOLE, deps, now, wake });
    return json(body, status);
  });
  // The same search as the API, counted the same. It runs without a key, so nobody has to paste one into a page.
  if (path === '/api/console/try' && method === 'POST') return change(async () => {
    const input = searchInput(await bodyOf(req));
    return json(await counted(env, user.id, CONSOLE, () => search(input, deps), now, deps.waitUntil));
  });
  return null;
}

const portal = createWorker({ slug: 'search', api });

export const isCabinetCall = (path) => path.startsWith('/auth/') || path === '/api/me' || path.startsWith('/api/console/');
const PAGE = /^\/(?:keys|usage|console(?:\/sites(?:\/[A-Za-z0-9_-]{1,64})?)?)\/?$/;
export const isCabinetPage = (path) => PAGE.test(path);

/** If the browser has a session here, by name only: enough to choose a link, never to let somebody in. */
export const hasSession = (request) => /(?:^|;\s*)(?:__Host-)?flisk_search=[^;\s]/.test(request.headers.get('cookie') ?? '');

/** The search pages have no cabinet of their own, so a sign-in that has no other place to go ends in the cabinet. */
export async function cabinetCall(request, env, deps) {
  const url = new URL(request.url);
  const asked = request;
  if (url.pathname === '/auth/start' && ['', '/'].includes(url.searchParams.get('next') ?? '')) {
    url.searchParams.set('next', '/console');
    request = new Request(url, request);
  }
  let res;
  try {
    res = await portal.handle(request, { ...env, LOGIN_ORIGIN: env.LOGIN_ORIGIN || 'https://login.flisk.si' }, { waitUntil: deps.waitUntil ?? (() => {}) }, deps);
  } catch (e) {
    console.error('cabinet', e instanceof Error ? e.stack : e);
    failed(asked, e);
    return fail(500, 'Something broke on our side. Try again.');
  }
  if (res.headers.get('location') === '/?signin=failed') res.headers.set('location', '/console?signin=failed');
  return res;
}

export const CSP = "default-src 'none'; script-src 'self' https://flisk.si https://flisk.sh; style-src 'self' 'unsafe-inline' https://flisk.si; img-src 'self' data: https://github.com https://avatars.githubusercontent.com https://flisk.si; font-src https://raw.githubusercontent.com https://flisk.si; connect-src 'self' https://analytics.flisk.si; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** Every page of the cabinet is the same file: its script draws the page that the address names. */
export async function cabinetPage(request, env) {
  const file = await env.ASSETS?.fetch(new Request(new URL('/_console/', request.url))).catch(() => null);
  if (!file?.ok) return new Response('The cabinet could not be opened. Reload to try again.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  return new Response(request.method === 'HEAD' ? null : file.body, {
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'content-security-policy': CSP, 'referrer-policy': 'strict-origin-when-cross-origin',
      'strict-transport-security': 'max-age=31536000; includeSubDomains', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex',
    },
  });
}

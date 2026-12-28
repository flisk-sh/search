// Other Flisk services that call Search, each with a signed token (flisk-sh/connectors ADR 0171):
//   GET    /fs1/check            flisk-sh/secrets tests a new key here before the caller gets it
//   PUT    /service/apps/<id>    Ship: this app is up at { url, sleeps }
//   DELETE /service/apps/<id>    Ship: this app is gone, or its owner does not want it in Search
//   GET    /service/keys         Platform, for a person: their keys and calls
//   POST   /service/keys         Platform, for a person who pressed a button: a new key, shown once
//   DELETE /service/keys/<id>    the same: a key ends
//   GET    /service/sites        Platform, for a person: their sites, and how many pages are in. /<id>/pages gives the pages with the reasons
//   POST   /service/sites        Platform, for a person who pressed a button: a site is added, to be proved here in the cabinet
//   POST   /service/sites/<id>/pages  the same: a page is read again. Platform cannot prove a site, or take out a site or a page
//   GET, DELETE /person-data     Flisk Account: a person downloads or deletes what Search keeps about them (person-data.js)
// The public keys are Worker secrets that flisk-sh/secrets sets (FS1_PUB_<CALLER>_<time>). A caller without one is refused.
import { ApiError } from './api-error.js';
import { createKey, history, listKeys, MAX_KEYS, MAX_NAME, nameOf, removeKey, today, CONSOLE } from './keys.js';
import { readRules } from './gate.js';
import { addApp, removeApp, removeSite } from './pages.js';
import { CALLERS as PERSON_CALLERS, PATH as PERSON_PATH, personData } from './person-data.js';
import { startReader } from './reader.js';
import * as jwt from './service-jwt.js';
import { ROUTES as SITES } from './sites.js';
import { siteCall } from './v1.js';

export const CALLERS = {
  // Only about apps that Ship runs (`appAddress` below). `cleanup`: it says again that an app is gone.
  ship: { actions: ['app_live', 'app_gone'], why: ['person', 'cleanup'] },
  // Every change comes from a button that the person pressed there.
  platform: { actions: ['key_list', 'key_create', 'key_revoke', 'site_list', 'page_list', 'site_add', 'page_read_again'], why: ['person'] },
};
const ROUTES = [
  ['PUT', /^\/service\/apps\/([A-Za-z0-9_-]{1,64})$/, 'app_live'],
  ['DELETE', /^\/service\/apps\/([A-Za-z0-9_-]{1,64})$/, 'app_gone'],
  ['GET', /^\/service\/keys$/, 'key_list'],
  ['POST', /^\/service\/keys$/, 'key_create'],
  ['DELETE', /^\/service\/keys\/([A-Za-z0-9]{16})$/, 'key_revoke'],
  ['GET', /^\/service\/sites$/, 'site_list'],
  ['POST', /^\/service\/sites$/, 'site_add'],
  ['GET', /^\/service\/sites\/([A-Za-z0-9_-]{1,64})\/pages$/, 'page_list'],
  ['POST', /^\/service\/sites\/([A-Za-z0-9_-]{1,64})\/pages$/, 'page_read_again'],
];
const HOUR = 3600;
export const GONE = 'gone:';

const answer = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const refuse = (status, code, message) => answer({ error: { code, message } }, status);
const audience = (env) => String(env.PUBLIC_ORIGIN || 'https://search.flisk.si').replace(/\/+$/, '');

export const isService = (path) => path === '/fs1/check' || path === PERSON_PATH || path.startsWith('/service/');

/** The address of an app on Ship, or '' for any other: so Ship's key cannot bring in somebody's own website. */
export function appAddress(address) {
  try {
    const u = new URL(address);
    const isApp = /^[a-z0-9-]+\.app\.flisk\.si$/.test(u.hostname) || /^[a-z0-9-]+\.flisk\.sh$/.test(u.hostname);
    return isApp && u.protocol === 'https:' && !u.port && !u.username ? `${u.origin}/` : '';
  } catch { return ''; }
}

/** The same call as in the cabinet (sites.js), counted the same. A mistake of the person is said in the words of the API. */
const siteWork = (path, method) => async ({ env, request, id, userId, now, deps }) => {
  const wake = async () => { if (env.READER) await startReader(env.READER); };
  try {
    const { status = 200, body } = await siteCall({ call: SITES[path][method], id, request, env, userId, keyId: CONSOLE, deps, now, wake });
    return answer(body, status);
  } catch (e) {
    if (e instanceof ApiError) return e.answer();
    throw e;
  }
};

async function firstUse(db, { jti, exp }, now) {
  await db.prepare('DELETE FROM search_service_tokens WHERE exp <= ?').bind(now).run();
  return (await db.prepare('INSERT OR IGNORE INTO search_service_tokens (jti, exp) VALUES (?, ?)').bind(jti, exp).run()).meta.changes === 1;
}

const RUN = {
  async app_live({ env, id, body, userId, now, deps }) {
    const prefix = appAddress(body.url);
    if (!prefix) return refuse(400, 'bad_address', 'This is not the address of an app on Ship.');
    await readRules(deps.fetch);
    if (!(await addApp(env.DB, { appId: id, prefix, sleeps: Boolean(body.sleeps), userId }, now))) return refuse(409, 'taken', 'This address is a site of our own.');
    if (env.READER) await startReader(env.READER);
    return answer({ ok: true });
  },
  async app_gone({ env, id, now }) {
    // For an hour, so that a list of Ship's that was made before this does not bring it back (ship-apps.js).
    await env.DB.prepare('INSERT INTO search_service_tokens (jti, exp) VALUES (?, ?) ON CONFLICT(jti) DO UPDATE SET exp = excluded.exp').bind(GONE + id, Math.floor(now / 1000) + HOUR).run();
    await removeApp(env.DB, id);
    return answer({ ok: true });
  },
  async key_list({ env, userId, now }) {
    const { calls, limit, left, resetsAt, day } = await today(env.DB, userId, CONSOLE, now);
    return answer({ keys: await listKeys(env.DB, userId), max: MAX_KEYS, today: { day, calls, limit, left, resetsAt }, days: await history(env.DB, userId, now) });
  },
  async key_create({ env, body, userId, now }) {
    const name = nameOf(body.name);
    if (!name || name.length > MAX_NAME) return refuse(400, 'bad_name', `Give the key a name of 1 to ${MAX_NAME} characters.`);
    const made = await createKey(env.DB, userId, name, now);
    return made ? answer(made, 201) : refuse(409, 'too_many_keys', `You have ${MAX_KEYS} keys, which is the most. Remove one first.`);
  },
  async key_revoke({ env, id, userId }) { return (await removeKey(env.DB, userId, id)) ? answer({ ok: true }) : refuse(404, 'not_found', 'This key is gone already.'); },
  site_list: siteWork('/sites', 'GET'),
  site_add: siteWork('/sites', 'POST'),
  page_list: siteWork('/sites/{id}/pages', 'GET'),
  page_read_again: siteWork('/sites/{id}/pages', 'POST'),
};

async function checkKey(env, request, seconds) {
  const testers = Object.fromEntries(Object.entries(jwt.callersWithKeys({ ...CALLERS, ...PERSON_CALLERS }, env)).map(([iss, { keys }]) => [iss, { keys, actions: ['check'], why: ['cleanup'] }]));
  try {
    const token = jwt.serviceJwtOf(request);
    return Boolean(token && await jwt.verifyServiceJwt(token, { callers: testers, aud: audience(env), action: 'check', now: seconds }));
  } catch (e) {
    if (e instanceof jwt.ServiceJwtError) return false;
    throw e;
  }
}

const rows = async (stmt) => (await stmt.all()).results ?? [];
const recent = async (db, seconds) => (await db.prepare("SELECT COUNT(*) AS n FROM search_service_tokens WHERE jti LIKE 'person:%' AND exp > ?").bind(seconds).first()).n;
function person(request, env, now) {
  const { DB: db } = env;
  const seconds = Math.floor(now / 1000);
  return personData(request, {
    jwt, env, now, service: 'search', origin: audience(env),
    read: async ({ githubId }) => ({
      keys: await listKeys(db, githubId),
      calls: await rows(db.prepare('SELECT day, key_id, calls FROM search_usage WHERE user_id = ? ORDER BY day').bind(githubId)),
      sites: await rows(db.prepare('SELECT s.prefix AS address, o.proof, o.proven_at FROM search_owners o JOIN search_sites s ON s.id = o.site_id WHERE o.user_id = ? ORDER BY s.prefix').bind(githubId)),
      added_sites: await rows(db.prepare('SELECT prefix AS address, added_at FROM search_claims WHERE user_id = ? ORDER BY prefix').bind(githubId)),
      not_in_this_file: ['The keys themselves: Search keeps only a hash of each.', 'The text of the pages of your sites, which is public on them.'],
    }),
    remove: async ({ githubId }) => {
      const sites = await rows(db.prepare("SELECT site_id FROM search_owners WHERE user_id = ?1 AND NOT EXISTS (SELECT 1 FROM search_owners o WHERE o.site_id = search_owners.site_id AND o.user_id <> ?1) AND site_id NOT IN (SELECT id FROM search_sites WHERE kind = 'own')").bind(githubId));
      for (const { site_id: id } of sites) await removeSite(db, id);
      await db.batch(['search_keys', 'search_usage', 'search_owners', 'search_claims'].map((table) => db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(githubId)));
      const until = new Date(now + 30 * 86_400_000).toISOString().slice(0, 10);
      return { status: 'completed', stays: [{ what: "Copies in our provider's backups", why: 'They cannot be deleted one by one. They expire by themselves.', until }] };
    },
    firstUse: (used) => firstUse(db, used, seconds),
    countDelete: async ({ githubId }) => {
      await db.prepare('INSERT INTO search_service_tokens (jti, exp) VALUES (?, ?) ON CONFLICT(jti) DO UPDATE SET exp = excluded.exp').bind(`person:${githubId}`, seconds + HOUR).run();
      return recent(db, seconds);
    },
    recent: () => recent(db, seconds),
  });
}

export async function handleService(request, env, deps = {}, now = Date.now()) {
  if (!env.DB) return refuse(503, 'not_ready', 'Search is not ready yet.');
  const { pathname } = new URL(request.url);
  const seconds = Math.floor(now / 1000);
  if (pathname === '/fs1/check') return request.method === 'GET' ? new Response(null, { status: (await checkKey(env, request, seconds)) ? 204 : 401 }) : refuse(405, 'method', 'Use GET.');
  if (pathname === PERSON_PATH) return person(request, env, now);

  const route = ROUTES.find(([method, path]) => method === request.method && path.test(pathname));
  if (!route) return refuse(404, 'not_found', 'There is no such call.');
  const [, path, action] = route;
  let who;
  try {
    const token = jwt.serviceJwtOf(request);
    if (!token) return refuse(401, 'no_token', 'Only other Flisk services can ask this.');
    who = await jwt.verifyServiceJwt(token, { callers: jwt.callersWithKeys(CALLERS, env), aud: audience(env), action, now: seconds });
  } catch (e) {
    if (!(e instanceof jwt.ServiceJwtError)) throw e;
    console.warn(JSON.stringify({ service: 'refused', action, reason: e.reason }));
    return refuse(401, 'token', 'This token is not accepted here.');
  }
  // A name can pass to somebody else, so the number says whose rows these are. That an app is gone is about nobody.
  if (!who.githubId && action !== 'app_gone') return refuse(403, 'no_github_id', 'The token does not say the GitHub id.');
  if (request.method !== 'GET' && !(await firstUse(env.DB, who, seconds))) return refuse(401, 'used', 'This token was used before.');
  const body = request.method === 'PUT' || request.method === 'POST' ? await request.clone().json().catch(() => null) : {};
  if (!body || typeof body !== 'object') return refuse(400, 'bad_body', 'The body is not JSON.');
  console.log(JSON.stringify({ service: who.iss, action, why: who.why, jti: who.jti }));
  return RUN[action]({ env, request, deps, id: path.exec(pathname)[1], body, userId: who.githubId, now });
}

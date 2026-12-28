// Once a day Search asks Ship which apps their people included (flisk-sh/ship ADR 0057, flisk-sh/connectors ADR 0171), and makes its list the
// same. So a call from Ship that was lost is found again. Search asks as itself, for no person, and is told no name of one.
// An app that comes in this way has no owner here until Ship's next call. Ship takes it out itself when its person deletes their account.
import { isBlocked, readRules } from './gate.js';
import { addApp, AWAKE, removeApp } from './pages.js';
import { newestKey, signServiceJwt } from './service-jwt.js';
import { appAddress, GONE } from './services.js';

const SHIP = 'https://ship.flisk.si';
const WAIT_MS = 10_000;
const MOST_PARTS = 40; // of 500 apps each
const PER_RUN = 5;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const DAY = 86_400_000;
export const RETRY = 3_600_000;

/** Every app of Ship's list, or an error: with half a list, the other half would look as if it were gone. */
async function readList(key, fetchImpl) {
  await readRules(fetchImpl);
  const apps = [];
  let after = '';
  for (let part = 0; part < MOST_PARTS; part++) {
    const jwt = await signServiceJwt({ iss: 'search', kid: key.kid, aud: SHIP, login: 'flisk-search', action: 'app_list', why: 'cleanup' }, key.privateKey, Date.now() / 1000);
    const res = await fetchImpl(`${SHIP}/service/apps${after ? `?after=${encodeURIComponent(after)}` : ''}`, {
      headers: { authorization: `Bearer ${jwt}`, 'user-agent': 'flisk-search' }, redirect: 'manual', signal: AbortSignal.timeout(WAIT_MS),
    });
    if (!res.ok) { await res.body?.cancel(); throw new Error(`Ship answered ${res.status}`); }
    const said = await res.json();
    if (!Array.isArray(said?.apps)) throw new Error('Ship gave no list');
    apps.push(...said.apps.filter((a) => ID.test(a?.id) && appAddress(a.url) && !isBlocked(a.url) && !Number.isNaN(Date.parse(a.since))));
    if (!said.next) return apps;
    after = said.next;
  }
  throw new Error('The list of Ship does not end');
}

const awake = (app, now) => !app.sleeps || now - Date.parse(app.since) < AWAKE;

async function match(env, now, key, fetchImpl) {
  const listed = await readList(key, fetchImpl);
  const rows = async (sql) => (await env.DB.prepare(sql).all()).results;
  const known = new Map((await rows("SELECT app_id, prefix, sleeps, live_at FROM search_sites WHERE kind = 'app'")).map((s) => [s.app_id, s]));
  const gone = new Set((await rows(`SELECT jti FROM search_service_tokens WHERE jti LIKE '${GONE}%'`)).map((r) => r.jti.slice(GONE.length)));
  const wanted = new Set(listed.map((a) => a.id));
  const work = [...known.keys()].filter((id) => !wanted.has(id)).map((id) => () => removeApp(env.DB, id, now));
  for (const app of listed) {
    // One that is asleep cannot be read, so it stays as it is. Ship tells when it is up.
    if (app.state !== 'live' || gone.has(app.id) || !awake(app, now)) continue;
    const have = known.get(app.id);
    const prefix = appAddress(app.url);
    if (have && have.prefix === prefix && Boolean(have.sleeps) === Boolean(app.sleeps) && Date.parse(app.since) <= Date.parse(have.live_at)) continue;
    work.push(() => addApp(env.DB, { appId: app.id, prefix, sleeps: Boolean(app.sleeps), liveAt: app.sleeps ? Date.parse(app.since) : now }, now));
  }
  // Each takes several questions to the database, and one run may ask only so many.
  for (const job of work.slice(0, PER_RUN)) await job();
  return work.length > PER_RUN ? now + 60_000 : now + DAY;
}

/** Returns when to ask next. Without a key from flisk-sh/secrets nothing is asked. Never throws: the reader has other work. */
export async function matchApps(env, now, fetchImpl) {
  const key = newestKey(env);
  if (!key) return now + RETRY;
  try { return await match(env, now, key, fetchImpl); } catch (e) {
    console.error('ship apps', e instanceof Error ? e.message : e);
    return now + RETRY;
  }
}

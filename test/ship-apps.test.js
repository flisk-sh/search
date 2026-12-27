// Once a day Search makes its list of apps the same as Ship's (src/ship-apps.js).
import { expect, test } from 'bun:test';
import { addApp, addSites } from '../src/pages.js';
import { callersWithKeys, verifyServiceJwt } from '../src/service-jwt.js';
import { DAY, matchApps, RETRY } from '../src/ship-apps.js';
import { fakeD1 } from './d1.js';

const KID = '202612270000';
const NOW = Date.now();
const b64 = (buffer) => Buffer.from(buffer).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const KEY = b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
const PUB = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
const app = (id, name, o = {}) => ({ id, url: `https://${name}.app.flisk.si`, sleeps: false, state: 'live', since: new Date(NOW - 2 * DAY).toISOString(), ...o });
const env0 = () => ({ DB: fakeD1(), [`FS1_KEY_${KID}`]: KEY });
// Ship, which checks the token as it really does, and gives its list in parts.
const ship = (...parts) => async (address, { headers }) => {
  const callers = callersWithKeys({ search: { actions: ['app_list'], why: ['cleanup'], logins: ['flisk-search'] } }, { [`FS1_PUB_SEARCH_${KID}`]: PUB });
  await verifyServiceJwt(headers.authorization.slice(7), { callers, aud: 'https://ship.flisk.si', action: 'app_list', now: NOW / 1000 });
  const { pathname, searchParams } = new URL(address);
  expect(pathname).toBe('/service/apps');
  const part = Number(searchParams.get('after') ?? 0);
  return parts[part] ? Response.json({ apps: parts[part], next: part + 1 < parts.length ? String(part + 1) : null }) : new Response('', { status: 503 });
};
const sites = (env) => env.DB.raw.query("SELECT app_id, prefix, sleeps FROM search_sites WHERE kind = 'app' ORDER BY app_id").all().map((s) => [s.app_id, s.prefix, s.sleeps]);

test('an app that was lost comes in, one that is gone goes out, and one that moved gets its new address', async () => {
  const env = env0();
  await addSites(env.DB, ['https://flisk.si/'], 'own', NOW - DAY);
  for (const [id, name] of [['stays', 'stays'], ['gone', 'gone'], ['moved', 'before']]) await addApp(env.DB, { appId: id, prefix: `https://${name}.app.flisk.si/`, sleeps: false, userId: 7 }, NOW - DAY);
  const list = ship([app('stays', 'stays'), app('moved', 'after')], [app('lost', 'lost', { sleeps: true, since: new Date(NOW - 60_000).toISOString() }), app('late', 'late', { sleeps: true }), app('asleep', 'asleep', { state: 'asleep' }), { id: 'evil', url: 'https://example.com', state: 'live' }]);
  expect(await matchApps(env, NOW, list)).toBe(NOW + DAY);
  expect(sites(env)).toEqual([['lost', 'https://lost.app.flisk.si/', 1], ['moved', 'https://after.app.flisk.si/', 0], ['stays', 'https://stays.app.flisk.si/', 0]]);
  // Nothing changed for the one that stays, the one that moved keeps its owner, and the list names none for a new one.
  expect(env.DB.raw.query('SELECT s.app_id FROM search_owners o JOIN search_sites s ON s.id = o.site_id').all()).toEqual([{ app_id: 'stays' }, { app_id: 'moved' }]);
  expect(env.DB.raw.query("SELECT live_at FROM search_sites WHERE app_id = 'stays'").get().live_at).toBe(new Date(NOW - DAY).toISOString());
  expect(env.DB.raw.query("SELECT COUNT(*) AS n FROM search_sites WHERE kind = 'own'").get().n).toBe(1);
});

test('a deploy that Ship could not tell about is read again, and a sleeping app keeps its old address', async () => {
  const env = env0();
  for (const id of ['a', 'b', 'c']) await addApp(env.DB, { appId: id, prefix: `https://${id}.app.flisk.si/`, sleeps: true, userId: 7 }, NOW - DAY);
  const fresh = new Date(NOW - 5 * 60_000).toISOString();
  await matchApps(env, NOW, ship([app('a', 'a', { sleeps: true, since: fresh }), app('b', 'b'), app('c', 'other', { sleeps: true, state: 'asleep' })]));
  expect(sites(env)).toEqual([['a', 'https://a.app.flisk.si/', 1], ['b', 'https://b.app.flisk.si/', 0], ['c', 'https://c.app.flisk.si/', 1]]);
  expect(env.DB.raw.query('SELECT live_at FROM search_sites ORDER BY app_id').all().map((s) => s.live_at)).toEqual([fresh, new Date(NOW).toISOString(), new Date(NOW - DAY).toISOString()]);
});

test('an app that was taken out while the list was on its way does not come back', async () => {
  const env = env0();
  env.DB.raw.run('INSERT INTO search_service_tokens (jti, exp) VALUES (?, ?)', ['gone:a', 1]);
  await matchApps(env, NOW, ship([app('a', 'a')]));
  expect(sites(env)).toEqual([]);
});

test('many changes are spread over several runs', async () => {
  const env = env0();
  const list = ship([1, 2, 3, 4, 5, 6, 7].map((n) => app(`a${n}`, `a${n}`)));
  expect(await matchApps(env, NOW, list)).toBe(NOW + 60_000);
  expect(sites(env)).toHaveLength(5);
  expect(await matchApps(env, NOW + 60_000, list)).toBe(NOW + 60_000 + DAY);
  expect(sites(env)).toHaveLength(7);
});

test('two apps that swapped their addresses both stay', async () => {
  const env = env0();
  for (const [id, name] of [['a', 'one'], ['b', 'two']]) await addApp(env.DB, { appId: id, prefix: `https://${name}.app.flisk.si/`, sleeps: false, userId: 7 }, NOW - DAY);
  await matchApps(env, NOW, ship([app('a', 'two'), app('b', 'one')]));
  expect(sites(env)).toEqual([['a', 'https://two.app.flisk.si/', 0], ['b', 'https://one.app.flisk.si/', 0]]);
});

test('half a list, an error or no answer changes nothing, and it is asked again in an hour', async () => {
  for (const list of [ship(), ship([], undefined), async () => { throw new Error('down'); }, async () => Response.json({ apps: null })]) {
    const env = env0();
    await addApp(env.DB, { appId: 'a', prefix: 'https://a.app.flisk.si/', sleeps: false, userId: 7 }, NOW - DAY);
    expect(await matchApps(env, NOW, list)).toBe(NOW + RETRY);
    expect(sites(env)).toHaveLength(1);
  }
});

test('an app that Ship told about while the list was on its way is left alone', async () => {
  const env = env0();
  await matchApps(env, NOW, async (...args) => {
    await addApp(env.DB, { appId: 'new', prefix: 'https://new.app.flisk.si/', sleeps: false, userId: 7 }, NOW + 5);
    return ship([])(...args);
  });
  expect(sites(env)).toHaveLength(1);
});

test('without a key nothing is asked', async () => {
  expect(await matchApps({ DB: fakeD1() }, NOW, () => { throw new Error('it asked'); })).toBe(NOW + RETRY);
});

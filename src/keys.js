// Keys of the API and the calls made with them (docs/adr/0007). A key is random and long, so a plain SHA-256 of it is enough to keep:
// nobody can try all of them. Nothing here ever sees a question.
export const CALLS_PER_PERSON = 200;
export const CALLS_FOR_ALL = 5000;
export const MAX_KEYS = 10;
export const MAX_NAME = 40;
export const CONSOLE = 'console'; // the "key" of questions tried in the cabinet
const KEEP_DAYS = 31;
const DAY = 86_400_000;

/** The name of a key as it is kept, or ''. */
export const nameOf = (raw) => (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '');

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const KEY = /^search_[A-Za-z0-9]{40}$/;

export const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
/** When the counting starts again: 00:00 UTC. */
export const nextDay = (now) => new Date((Math.floor(now / DAY) + 1) * DAY);

export function randomLetters(n) {
  let out = '';
  // 248 is the last multiple of 62 in a byte: a larger one is thrown away, so every letter is as likely.
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 248 && out.length < n) out += LETTERS[b % 62];
  return out;
}
const hashOf = async (key) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const rows = async (stmt) => (await stmt.all()).results ?? [];

/** The new key, shown this one time, or null when the person has MAX_KEYS already. */
export async function createKey(db, userId, name, now = Date.now()) {
  const key = `search_${randomLetters(40)}`;
  const row = { id: randomLetters(16), name, last4: key.slice(-4), createdAt: new Date(now).toISOString(), lastUsed: null };
  const made = await db.prepare('INSERT INTO search_keys (id, user_id, name, last4, hash, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM search_keys WHERE user_id = ?2) < ?7')
    .bind(row.id, userId, name, row.last4, await hashOf(key), row.createdAt, MAX_KEYS).run();
  return made.meta.changes ? { ...row, key } : null;
}

export const listKeys = (db, userId) => rows(db.prepare('SELECT id, name, last4, created_at AS createdAt, last_used AS lastUsed FROM search_keys WHERE user_id = ? ORDER BY created_at').bind(userId));

export async function removeKey(db, userId, id) {
  return (await db.prepare('DELETE FROM search_keys WHERE id = ? AND user_id = ?').bind(id, userId).run()).meta.changes === 1;
}

/** Whose key this is: { id, name, userId }, or null. */
export async function findKey(db, key) {
  if (!KEY.test(key)) return null;
  return db.prepare('SELECT id, name, user_id AS userId FROM search_keys WHERE hash = ?').bind(await hashOf(key)).first();
}

const callsOf = async (db, userId, day) => (await db.prepare('SELECT COALESCE(SUM(calls), 0) AS n FROM search_usage WHERE user_id = ? AND day = ?').bind(userId, day).first()).n;

/** Counts one call before it is made. 'ok', or whose limit is reached: 'person' or 'all'. One statement, so calls at once cannot pass a person's limit together. */
export async function charge(db, userId, keyId, now = Date.now()) {
  const day = dayOf(now);
  const added = await db.prepare(`INSERT INTO search_usage (day, user_id, key_id, calls) SELECT ?1, ?2, ?3, 1
    WHERE (SELECT COALESCE(SUM(calls), 0) FROM search_usage WHERE user_id = ?2 AND day = ?1) < ?4 AND COALESCE((SELECT calls FROM search_days WHERE day = ?1), 0) < ?5
    ON CONFLICT(user_id, day, key_id) DO UPDATE SET calls = calls + 1`).bind(day, userId, keyId, CALLS_PER_PERSON, CALLS_FOR_ALL).run();
  if (!added.meta.changes) return (await callsOf(db, userId, day)) >= CALLS_PER_PERSON ? 'person' : 'all';
  const total = await db.prepare('INSERT INTO search_days (day, calls) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1 RETURNING calls').bind(day).first();
  if (keyId !== CONSOLE) await db.prepare('UPDATE search_keys SET last_used = ? WHERE id = ?').bind(new Date(now).toISOString(), keyId).run();
  if (total?.calls === 1) {
    const old = dayOf(now - KEEP_DAYS * DAY);
    await db.batch([db.prepare('DELETE FROM search_usage WHERE day < ?').bind(old), db.prepare('DELETE FROM search_days WHERE day < ?').bind(old)]);
  }
  return 'ok';
}

/** Gives a call back that failed on our side. */
export async function giveBack(db, userId, keyId, now = Date.now()) {
  const day = dayOf(now);
  await db.batch([
    db.prepare('UPDATE search_usage SET calls = calls - 1 WHERE user_id = ? AND day = ? AND key_id = ? AND calls > 0').bind(userId, day, keyId),
    db.prepare('UPDATE search_days SET calls = calls - 1 WHERE day = ? AND calls > 0').bind(day),
  ]);
}

/** What a key and its person used today. */
export async function today(db, userId, keyId, now = Date.now()) {
  const day = dayOf(now);
  const key = await db.prepare('SELECT calls FROM search_usage WHERE user_id = ? AND day = ? AND key_id = ?').bind(userId, day, keyId).first();
  const calls = await callsOf(db, userId, day);
  return { day, keyCalls: key?.calls ?? 0, calls, limit: CALLS_PER_PERSON, left: Math.max(0, CALLS_PER_PERSON - calls), resetsAt: nextDay(now).toISOString() };
}

/** Calls for each day and key of the last 30 days: [{ day, keyId, calls }]. */
export const history = (db, userId, now = Date.now()) => rows(db.prepare('SELECT day, key_id AS keyId, calls FROM search_usage WHERE user_id = ? AND day > ? AND calls > 0 ORDER BY day, key_id').bind(userId, dayOf(now - 30 * DAY)));

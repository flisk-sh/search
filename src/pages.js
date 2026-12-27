// The index of our own, in D1 (docs/adr/0008): sites, their pages and the words in them. `step` does one piece of work, one site's list or one
// page, and src/reader.js calls it once a second while there is work.
import { lookAt, mapOf, MAX_PAGES, reasonOf } from './index-page.js';
import { BLOCKED, isBlocked } from './blocked.js';
import { OWN_SITES } from './own-sites.js';
import { ReadError } from './read-page.js';
import { topicWords } from './words.js';

const DAY = 86_400_000;
const AGAIN = 7 * DAY; // a page that was read is read again after a week
const RETRY = DAY;
export const NEVER = '9999'; // after every date: only a new word from Ship brings it back
export const AWAKE = 25 * 60_000; // Ship stops an app that sleeps 30 minutes after its deploy
const MAX_ROWS = 3 * MAX_PAGES; // of one site, with the addresses that are out
const FORGET = 30 * DAY;
// A free D1 database holds 500 MB, and ours is shared with Ranker, which has to go on writing. `meta` comes with each answer of D1.
export const isFull = (meta) => meta?.size_after > 350e6;
const MOST_ON_SITE = 2; // of one site for one question
const at = (ms) => new Date(ms).toISOString();
// Before every date, and another one each time: a reading that is under way then sees that it was asked for again.
export const soon = (now) => `0${at(now)}`;
export const isAsleep = (row, now) => Boolean(row.sleeps) && now - Date.parse(row.live_at) > AWAKE;

/** Puts sites in, and leaves those that are there alone. */
export const addSites = (db, prefixes, kind, now) => db.batch(prefixes.map((p) => db.prepare('INSERT OR IGNORE INTO search_sites (prefix, kind, added_at, map_at) VALUES (?, ?, ?, ?)').bind(p, kind, at(now), at(now))));

// The words leave the index with the values they went in with, so this comes before any change of the row.
const wordsOut = (db, id) => db.prepare("INSERT INTO search_page_words (search_page_words, rowid, title, description, body) SELECT 'delete', id, title, description, body FROM search_pages_in WHERE id = ?").bind(id);
const wordsIn = (db, id) => db.prepare("INSERT INTO search_page_words (rowid, title, description, body) SELECT id, title, description, body FROM search_pages_in WHERE id = ?").bind(id);

// A page leaves with its words, and with the numbers that say what it is about (meaning.js).
const leaves = (db, id) => [wordsOut(db, id), db.prepare('DELETE FROM search_vectors WHERE page_id = ?').bind(id)];

/** Puts a duplicate in the place of a page that left with this text, if there is one. */
async function promote(db, hash) {
  const next = hash && await db.prepare("SELECT id FROM search_pages WHERE hash = ?1 AND reason = 'duplicate' AND NOT EXISTS (SELECT 1 FROM search_pages WHERE hash = ?1 AND state = 'in') ORDER BY id LIMIT 1").bind(hash).first();
  if (next) await db.batch([db.prepare("UPDATE search_pages SET state = 'in', reason = NULL WHERE id = ? AND state = 'out'").bind(next.id), wordsIn(db, next.id)]);
}

/** Takes a site out with all that is known of it. */
export async function removeSite(db, id) {
  const { results } = await db.prepare("SELECT hash FROM search_pages WHERE site_id = ? AND state = 'in'").bind(id).all();
  await db.batch([
    db.prepare("INSERT INTO search_page_words (search_page_words, rowid, title, description, body) SELECT 'delete', id, title, description, body FROM search_pages WHERE site_id = ? AND state = 'in'").bind(id),
    db.prepare('DELETE FROM search_vectors WHERE page_id IN (SELECT id FROM search_pages WHERE site_id = ?)').bind(id),
    db.prepare('DELETE FROM search_pages WHERE site_id = ?').bind(id),
    db.prepare('DELETE FROM search_owners WHERE site_id = ?').bind(id),
    db.prepare('DELETE FROM search_site_maps WHERE site_id = ?').bind(id),
    db.prepare('DELETE FROM search_sites WHERE id = ?').bind(id),
  ]);
  for (const { hash } of results) await promote(db, hash);
}

/** A site that somebody reported and that we blocked since then leaves the index. */
export async function removeBlocked(db, list = BLOCKED) {
  if (!list.length) return;
  const { results } = await db.prepare('SELECT id, prefix FROM search_sites').all();
  for (const s of results) if (isBlocked(s.prefix, list)) await removeSite(db, s.id);
}

/** Makes our own sites those of the list: new ones go in, and one that left the list goes out. */
export async function setOwnSites(db, now, list = OWN_SITES) {
  await removeBlocked(db);
  const { results } = await db.prepare("SELECT id, prefix FROM search_sites WHERE kind = 'own'").all();
  const known = new Set(results.map((s) => s.prefix));
  const more = list.filter((p) => !known.has(p));
  if (more.length) await addSites(db, more, 'own', now);
  for (const s of results) if (!list.includes(s.prefix)) await removeSite(db, s.id);
}

/** An app on Ship is up at this address: its pages are read now, before all others. False when the address is a site of our own or a blocked one.
 *  Ship's daily list does not say whose an app is (src/ship-apps.js). Then it keeps the owner it had. */
export async function addApp(db, { appId, prefix, sleeps, userId, liveAt }, now) {
  if (isBlocked(prefix)) return false;
  const owner = userId ?? (await db.prepare('SELECT o.user_id FROM search_owners o JOIN search_sites s ON s.id = o.site_id WHERE s.app_id = ?').bind(appId).first())?.user_id;
  // It moved, for example to a short name, or another app had this address before.
  const { results } = await db.prepare("SELECT id FROM search_sites WHERE kind = 'app' AND ((app_id = ?1 AND prefix <> ?2) OR (app_id <> ?1 AND prefix = ?2))").bind(appId, prefix).all();
  for (const { id } of results) await removeSite(db, id);
  await db.prepare(`INSERT INTO search_sites (prefix, kind, added_at, map_at, app_id, sleeps, live_at) VALUES (?1, 'app', ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT(prefix) DO UPDATE SET map_at = excluded.map_at, sleeps = excluded.sleeps, live_at = excluded.live_at WHERE kind = 'app'`).bind(prefix, at(now), soon(now), appId, sleeps ? 1 : 0, at(liveAt ?? now)).run();
  const site = await db.prepare('SELECT id FROM search_sites WHERE app_id = ?').bind(appId).first();
  if (!site) return false;
  await db.batch([
    db.prepare("UPDATE search_pages SET next_at = ? WHERE site_id = ? AND reason IS NOT 'removed'").bind(soon(now), site.id),
    ...(owner ? [
      db.prepare('DELETE FROM search_owners WHERE site_id = ?').bind(site.id),
      db.prepare("INSERT INTO search_owners (user_id, site_id, proof, proven_at) VALUES (?, ?, 'ship', ?)").bind(owner, site.id, at(now)),
    ] : []),
  ]);
  return true;
}
/** `before`: only when Ship has not said since then that it is up. */
export async function removeApp(db, appId, before = Infinity) {
  const site = await db.prepare('SELECT id FROM search_sites WHERE app_id = ? AND live_at < ?').bind(appId, before === Infinity ? NEVER : at(before)).first();
  if (site) await removeSite(db, site.id);
}

// A folder that was added as a site of its own has its pages, also when all of the host is a site too: the longest address wins.
const INSIDE = 'x.prefix > s.prefix AND x.prefix < s.prefix || char(65535)';
/** The sites inside this one: their addresses. */
export const sitesInside = async (db, siteId) => (await db.prepare(`SELECT x.prefix FROM search_sites s JOIN search_sites x ON ${INSIDE} WHERE s.id = ?`).bind(siteId).all()).results.map((r) => r.prefix);
/** Gives a new site the pages under its address that a wider site has. */
export const takeInside = (db, prefix) => db.prepare(`UPDATE search_pages SET site_id = (SELECT id FROM search_sites WHERE prefix = ?1)
  WHERE url >= ?1 AND url < ?1 || char(65535) AND site_id IN (SELECT s.id FROM search_sites s JOIN search_sites x ON ${INSIDE} WHERE x.prefix = ?1)`).bind(prefix);

async function addPages(db, siteId, urls, now, when = at(now)) {
  if (!urls.length) return;
  const inside = await sitesInside(db, siteId);
  const rows = (await db.prepare('SELECT url, state FROM search_pages WHERE site_id = ?').bind(siteId).all()).results;
  // An address that only leads to another one takes no place, so a sitemap full of them still gives its pages.
  const room = Math.min(MAX_PAGES - rows.filter((r) => r.state !== 'out').length, MAX_ROWS - rows.length);
  const known = new Set(rows.map((r) => r.url));
  const more = [...new Set(urls)].filter((u) => !known.has(u) && !inside.some((prefix) => u.startsWith(prefix))).slice(0, Math.max(0, room));
  if (more.length) await db.batch(more.map((u) => db.prepare('INSERT OR IGNORE INTO search_pages (site_id, url, next_at) SELECT id, ?, ? FROM search_sites WHERE id = ?').bind(u, when, siteId)));
}

async function readMap(db, site, now, deps) {
  let urls;
  const named = await db.prepare('SELECT url FROM search_site_maps WHERE site_id = ?').bind(site.id).first();
  try { urls = await mapOf(site.prefix, deps, named?.url); } catch (e) { if (!(e instanceof ReadError)) throw e; }
  // A site that is down keeps what we know about its map, and is asked again tomorrow.
  const isDown = urls === undefined;
  await db.prepare('UPDATE search_sites SET map_at = CASE WHEN map_at = ?1 THEN ?2 ELSE map_at END, has_map = ?3 WHERE id = ?4').bind(site.map_at, at(now + (isDown ? RETRY : AGAIN)), isDown ? site.has_map : Number(Boolean(urls)), site.id).run();
  await addPages(db, site.id, [site.prefix, ...(urls ?? [])], now, site.kind === 'app' ? soon(now) : undefined);
}

// The time of the next reading, unless somebody asked for one while this one was under way.
const NEXT = 'next_at = CASE WHEN next_at = ? THEN ? ELSE next_at END';

// Its owner can take a page out while it is read. That stays: the last reading then changes nothing.
const STAYS = "reason IS NOT 'removed'";

async function out(db, page, reason, now, next, failingSince = null) {
  await db.batch([
    ...leaves(db, page.id),
    db.prepare(`UPDATE search_pages SET state = 'out', reason = ?, title = '', description = '', body = '', lang = NULL, published_at = NULL, hash = NULL, read_at = ?, ${NEXT}, failing_since = ? WHERE id = ? AND ${STAYS}`).bind(reason, at(now), page.next_at, next, failingSince, page.id),
  ]);
  if (page.state === 'in') await promote(db, page.hash);
}

/** Its owner takes a page out. It is not read again until they ask for it. */
export async function removePage(db, { id, site_id: siteId, hash }, now) {
  // The same text at another address of the site would come in its place, so that goes too.
  const all = [id, ...(hash ? (await db.prepare("SELECT id FROM search_pages WHERE site_id = ? AND hash = ? AND reason = 'duplicate' AND id <> ?").bind(siteId, hash, id).all()).results.map((r) => r.id) : [])];
  await db.batch(all.flatMap((one) => [
    ...leaves(db, one),
    db.prepare(`UPDATE search_pages SET state = 'out', reason = 'removed', title = '', description = '', body = '', lang = NULL, published_at = NULL, hash = NULL, next_at = ?, failing_since = NULL WHERE id = ?`).bind(NEVER, one),
  ]));
  await promote(db, hash);
}

/** Its owner asks for a page: it is read next, also one that they took out or that we did not know. False when the site is full. */
export async function askAgain(db, siteId, url, now) {
  const known = await db.prepare(`UPDATE search_pages SET next_at = ?, state = CASE WHEN reason = 'removed' THEN 'waiting' ELSE state END, reason = CASE WHEN reason = 'removed' THEN NULL ELSE reason END
    WHERE site_id = ? AND url = ? AND (reason IS NOT 'removed' OR (SELECT COUNT(*) FROM search_pages x WHERE x.site_id = search_pages.site_id AND x.state <> 'out') < ?)`).bind(soon(now), siteId, url, MAX_PAGES).run();
  if (known.meta.changes) return true;
  await addPages(db, siteId, [url], now, soon(now));
  return Boolean(await db.prepare(`SELECT 1 AS there FROM search_pages WHERE site_id = ? AND url = ? AND ${STAYS}`).bind(siteId, url).first());
}

/** A page that could not be read. One that is in stays in while its site is down, and leaves at once when it is gone or closed. */
async function failed(db, page, code, now) {
  const since = page.failing_since ?? at(now);
  if (now - Date.parse(since) >= FORGET) {
    await db.batch([...leaves(db, page.id), db.prepare(`DELETE FROM search_pages WHERE id = ? AND ${STAYS}`).bind(page.id)]);
    if (page.state === 'in') await promote(db, page.hash);
    return;
  }
  if (page.state === 'in' && code === 'unreachable') {
    await db.prepare(`UPDATE search_pages SET reason = ?, ${NEXT}, failing_since = ? WHERE id = ? AND ${STAYS}`).bind(code, page.next_at, at(now + RETRY), page.sleeps ? null : since, page.id).run();
    return;
  }
  // "robots" and "not_text" are answers and not faults: the page stays on the list, so that its owner can see why it is out.
  const isFault = ['unreachable', 'not_found', 'forbidden'].includes(code);
  await out(db, page, code, now, at(now + (isFault ? RETRY : AGAIN)), isFault && !page.sleeps ? since : null);
}

async function readOne(db, page, now, deps) {
  let seen;
  try { seen = await lookAt(page.url, page.prefix, deps); } catch (e) { if (!(e instanceof ReadError)) throw e; await failed(db, page, reasonOf(e), now); return; }
  const again = at(now + AGAIN);
  if (seen.state === 'out') {
    await out(db, page, seen.reason, now, again);
    if (seen.also) await addPages(db, page.site_id, [seen.also], now, page.sleeps ? soon(now) : undefined);
    return;
  }
  // One page of each text: many people deploy the same repository.
  const isTwin = Boolean(await db.prepare("SELECT 1 AS x FROM search_pages WHERE hash = ? AND state = 'in' AND id <> ?").bind(seen.hash, page.id).first());
  if (page.state === 'in' && page.hash === seen.hash && !isTwin) {
    await db.prepare(`UPDATE search_pages SET reason = NULL, read_at = ?, ${NEXT}, failing_since = NULL WHERE id = ? AND ${STAYS}`).bind(at(now), page.next_at, again, page.id).run();
  } else {
    await db.batch([
      wordsOut(db, page.id),
      db.prepare(`UPDATE search_pages SET state = ?, reason = ?, title = ?, description = ?, body = ?, lang = ?, published_at = ?, hash = ?, read_at = ?, ${NEXT}, failing_since = NULL WHERE id = ? AND ${STAYS}`)
        .bind(isTwin ? 'out' : 'in', isTwin ? 'duplicate' : null, seen.title, seen.description, seen.body, seen.lang, seen.publishedAt, seen.hash, at(now), page.next_at, again, page.id),
      wordsIn(db, page.id),
    ]);
    if (page.state === 'in' && page.hash !== seen.hash) await promote(db, page.hash);
  }
  if (!page.has_map && !isTwin) await addPages(db, page.site_id, seen.links, now, page.sleeps ? soon(now) : undefined);
}

/** Does the next piece of work. While the database is full, only pages that are in are read again, and the rest waits. Returns what it was ('site', 'page' or null) and when there is more (a time, or null). */
export async function step(db, now, deps) {
  const { results: [first], meta } = await db.prepare('SELECT * FROM search_sites WHERE map_at <= ? ORDER BY map_at LIMIT 1').bind(at(now)).all();
  const full = isFull(meta);
  const site = full ? null : first;
  const page = site ? null : await db.prepare("SELECT p.*, s.prefix, s.has_map, s.kind, s.sleeps, s.live_at FROM search_pages p JOIN search_sites s ON s.id = p.site_id WHERE p.next_at <= ? AND (p.state = 'in' OR NOT ?) ORDER BY p.next_at LIMIT 1").bind(at(now), Number(full)).first();
  const due = site ?? page;
  if (due && isAsleep(due, now)) {
    // Its turn came too late, or a reading of it failed. Ship says when it is up again.
    await db.batch([db.prepare('UPDATE search_sites SET map_at = ? WHERE id = ? AND live_at = ?').bind(NEVER, page?.site_id ?? site.id, due.live_at), db.prepare('UPDATE search_pages SET next_at = ? WHERE site_id = ? AND EXISTS (SELECT 1 FROM search_sites WHERE id = site_id AND live_at = ?)').bind(NEVER, page?.site_id ?? site.id, due.live_at)]);
  } else if (due) {
    // The rules can be new since the last deploy of an app, or since its owner asked for a page, so they are not taken from the cache.
    const given = due.kind === 'app' || (site?.map_at ?? page.next_at).startsWith('0') ? { ...deps, cache: null } : deps;
    try {
      await (site ? readMap(db, site, now, given) : readOne(db, page, now, given));
    } catch (e) {
      // Whatever is wrong with this one, the next one gets its turn.
      console.error('index', due.prefix, page?.url ?? '', e instanceof Error ? e.stack : e);
      await db.prepare(site ? 'UPDATE search_sites SET map_at = ? WHERE id = ?' : 'UPDATE search_pages SET next_at = ? WHERE id = ?').bind(at(now + RETRY), due.id).run();
    }
  }
  if (full && !page) {
    console.error('the index is full: new pages wait');
    return { did: null, next: now + RETRY };
  }
  const { next } = await db.prepare('SELECT MIN(t) AS next FROM (SELECT MIN(map_at) AS t FROM search_sites UNION ALL SELECT MIN(next_at) FROM search_pages)').first();
  return { did: site ? 'site' : page ? 'page' : null, next: !next || next === NEVER ? null : next.startsWith('0') ? now : Date.parse(next) };
}

/** How big the index is: { sites, pages: { in, waiting, out } }. */
export async function indexSize(db) {
  const { sites } = await db.prepare('SELECT COUNT(*) AS sites FROM search_sites').first();
  const pages = { in: 0, waiting: 0, out: 0 };
  for (const r of (await db.prepare('SELECT state, COUNT(*) AS n FROM search_pages GROUP BY state').all()).results) pages[r.state] = r.n;
  // Pages that search by meaning can find (meaning.js).
  const { ready } = await db.prepare("SELECT COUNT(*) AS ready FROM search_vectors v JOIN search_pages p ON p.id = v.page_id AND p.hash = v.hash WHERE p.state = 'in' AND v.bits <> ''").first();
  return { sites, pages, byMeaning: ready };
}

/** Pages that have every word of the question, and one of them in the title or description. Best first: [{ title, url, snippet, words }]. */
export async function findPages(db, question, { isWanted, limit = 8 } = {}) {
  const words = topicWords(question).slice(0, 8);
  if (!words.length) return [];
  // Some sites only: chosen before the best pages are, or pages of other sites would take all the places.
  let ids = null;
  if (isWanted) ids = (await db.prepare('SELECT id, prefix FROM search_sites').all()).results.filter((s) => isWanted(s.prefix)).map((s) => s.id);
  if (ids && !ids.length) return [];
  // In quotes a word is only a word, whatever is in it. A longer one also finds its other endings: deploy, deploys.
  const terms = words.map((w) => `"${w.replaceAll('"', '""')}"${w.length > 3 ? '*' : ''}`);
  const match = `{title description} : (${terms.join(' OR ')}) AND ${terms.join(' AND ')}`;
  const { results } = await db.prepare(`SELECT p.url, p.title, p.description, snippet(search_page_words, 2, '', '', '…', 32) AS found FROM search_page_words JOIN search_pages p ON p.id = search_page_words.rowid WHERE search_page_words MATCH ? ${ids ? 'AND p.site_id IN (SELECT value FROM json_each(?))' : ''} ORDER BY bm25(search_page_words, 10.0, 4.0, 1.0) LIMIT 40`)
    .bind(match, ...(ids ? [JSON.stringify(ids)] : [])).all();
  const perSite = new Map();
  return results.filter((r) => {
    const { host } = new URL(r.url);
    perSite.set(host, (perSite.get(host) ?? 0) + 1);
    return perSite.get(host) <= MOST_ON_SITE;
  }).slice(0, limit).map(({ url, title, description, found }) => {
    const says = (s) => words.filter((w) => s.toLowerCase().includes(w)).length;
    return { url, title: title || url, snippet: (says(description) >= says(found) && description ? description : found).replace(/\s+/g, ' ').trim(), words };
  });
}

// The index of our own, in D1 (docs/adr/0008): sites, their pages and the words in them. `step` does one piece of work, one site's list or one
// page, and src/reader.js calls it once a second while there is work.
import { lookAt, mapOf, MAX_PAGES, reasonOf } from './index-page.js';
import { OWN_SITES } from './own-sites.js';
import { ReadError } from './read-page.js';
import { topicWords } from './words.js';

const DAY = 86_400_000;
const AGAIN = 7 * DAY; // a page that was read is read again after a week
const RETRY = DAY;
const MAX_ROWS = 3 * MAX_PAGES; // of one site, with the addresses that are out
const FORGET = 30 * DAY;
const MOST_ON_SITE = 2; // of one site for one question
const at = (ms) => new Date(ms).toISOString();

/** Puts sites in, and leaves those that are there alone. */
export const addSites = (db, prefixes, kind, now) => db.batch(prefixes.map((p) => db.prepare('INSERT OR IGNORE INTO sites (prefix, kind, added_at, map_at) VALUES (?, ?, ?, ?)').bind(p, kind, at(now), at(now))));

// The words leave the index with the values they went in with, so this comes before any change of the row.
const wordsOut = (db, id) => db.prepare("INSERT INTO page_words (page_words, rowid, title, description, body) SELECT 'delete', id, title, description, body FROM pages_in WHERE id = ?").bind(id);
const wordsIn = (db, id) => db.prepare("INSERT INTO page_words (rowid, title, description, body) SELECT id, title, description, body FROM pages_in WHERE id = ?").bind(id);

/** Takes a site out with all that is known of it. */
export const removeSite = (db, id) => db.batch([
  db.prepare("INSERT INTO page_words (page_words, rowid, title, description, body) SELECT 'delete', id, title, description, body FROM pages WHERE site_id = ? AND state = 'in'").bind(id),
  db.prepare('DELETE FROM pages WHERE site_id = ?').bind(id),
  db.prepare('DELETE FROM sites WHERE id = ?').bind(id),
]);

/** Makes our own sites those of the list: new ones go in, and one that left the list goes out. */
export async function setOwnSites(db, now, list = OWN_SITES) {
  const { results } = await db.prepare("SELECT id, prefix FROM sites WHERE kind = 'own'").all();
  const known = new Set(results.map((s) => s.prefix));
  const more = list.filter((p) => !known.has(p));
  if (more.length) await addSites(db, more, 'own', now);
  for (const s of results) if (!list.includes(s.prefix)) await removeSite(db, s.id);
}

async function addPages(db, siteId, urls, now) {
  if (!urls.length) return;
  const rows = (await db.prepare('SELECT url, state FROM pages WHERE site_id = ?').bind(siteId).all()).results;
  // An address that only leads to another one takes no place, so a sitemap full of them still gives its pages.
  const room = Math.min(MAX_PAGES - rows.filter((r) => r.state !== 'out').length, MAX_ROWS - rows.length);
  const known = new Set(rows.map((r) => r.url));
  const more = [...new Set(urls)].filter((u) => !known.has(u)).slice(0, Math.max(0, room));
  if (more.length) await db.batch(more.map((u) => db.prepare('INSERT OR IGNORE INTO pages (site_id, url, next_at) VALUES (?, ?, ?)').bind(siteId, u, at(now))));
}

async function readMap(db, site, now, deps) {
  let urls;
  try { urls = await mapOf(site.prefix, deps); } catch (e) { if (!(e instanceof ReadError)) throw e; }
  // A site that is down keeps what we know about its map, and is asked again tomorrow.
  const isDown = urls === undefined;
  await db.prepare('UPDATE sites SET map_at = ?, has_map = ? WHERE id = ?').bind(at(now + (isDown ? RETRY : AGAIN)), isDown ? site.has_map : Number(Boolean(urls)), site.id).run();
  await addPages(db, site.id, [site.prefix, ...(urls ?? [])], now);
}

const out = (db, id, reason, now, next, failingSince = null) => db.batch([
  wordsOut(db, id),
  db.prepare("UPDATE pages SET state = 'out', reason = ?, title = '', description = '', body = '', lang = NULL, published_at = NULL, hash = NULL, read_at = ?, next_at = ?, failing_since = ? WHERE id = ?").bind(reason, at(now), at(next), failingSince, id),
]);

/** A page that could not be read. One that is in stays in while its site is down, and leaves at once when it is gone or forbidden. */
async function failed(db, page, code, now) {
  const since = page.failing_since ?? at(now);
  if (now - Date.parse(since) >= FORGET) return db.batch([wordsOut(db, page.id), db.prepare('DELETE FROM pages WHERE id = ?').bind(page.id)]);
  if (page.state === 'in' && code === 'unreachable') return db.prepare('UPDATE pages SET reason = ?, next_at = ?, failing_since = ? WHERE id = ?').bind(code, at(now + RETRY), since, page.id).run();
  // "robots" and "not_text" are answers and not faults: the page stays on the list, so that its owner can see why it is out.
  const isFault = ['unreachable', 'not_found', 'forbidden'].includes(code);
  return out(db, page.id, code, now, now + (isFault ? RETRY : AGAIN), isFault ? since : null);
}

async function readOne(db, page, now, deps) {
  let seen;
  try { seen = await lookAt(page.url, page.prefix, deps); } catch (e) { if (!(e instanceof ReadError)) throw e; await failed(db, page, reasonOf(e), now); return; }
  if (seen.state === 'in') {
    const twin = await db.prepare("SELECT 1 AS x FROM pages WHERE site_id = ? AND hash = ? AND state = 'in' AND id <> ?").bind(page.site_id, seen.hash, page.id).first();
    if (twin) seen = { state: 'out', reason: 'duplicate' };
  }
  if (seen.state === 'out') {
    await out(db, page.id, seen.reason, now, now + AGAIN);
    if (seen.also) await addPages(db, page.site_id, [seen.also], now);
    return;
  }
  if (page.state === 'in' && page.hash === seen.hash) {
    await db.prepare('UPDATE pages SET reason = NULL, read_at = ?, next_at = ?, failing_since = NULL WHERE id = ?').bind(at(now), at(now + AGAIN), page.id).run();
  } else {
    await db.batch([
      wordsOut(db, page.id),
      db.prepare("UPDATE pages SET state = 'in', reason = NULL, title = ?, description = ?, body = ?, lang = ?, published_at = ?, hash = ?, read_at = ?, next_at = ?, failing_since = NULL WHERE id = ?")
        .bind(seen.title, seen.description, seen.body, seen.lang, seen.publishedAt, seen.hash, at(now), at(now + AGAIN), page.id),
      wordsIn(db, page.id),
    ]);
  }
  if (!page.has_map) await addPages(db, page.site_id, seen.links, now);
}

/** Does the next piece of work. Returns what it was ('site', 'page' or null) and when there is more (a time, or null). */
export async function step(db, now, deps) {
  const site = await db.prepare('SELECT * FROM sites WHERE map_at <= ? ORDER BY map_at LIMIT 1').bind(at(now)).first();
  const page = site ? null : await db.prepare('SELECT p.*, s.prefix, s.has_map FROM pages p JOIN sites s ON s.id = p.site_id WHERE p.next_at <= ? ORDER BY p.next_at LIMIT 1').bind(at(now)).first();
  if (site || page) {
    try {
      await (site ? readMap(db, site, now, deps) : readOne(db, page, now, deps));
    } catch (e) {
      // Whatever is wrong with this one, the next one gets its turn.
      console.error('index', site?.prefix ?? page.url, e instanceof Error ? e.stack : e);
      await db.prepare(site ? 'UPDATE sites SET map_at = ? WHERE id = ?' : 'UPDATE pages SET next_at = ? WHERE id = ?').bind(at(now + RETRY), (site ?? page).id).run();
    }
  }
  const { next } = await db.prepare('SELECT MIN(t) AS next FROM (SELECT MIN(map_at) AS t FROM sites UNION ALL SELECT MIN(next_at) FROM pages)').first();
  return { did: site ? 'site' : page ? 'page' : null, next: next ? Date.parse(next) : null };
}

/** How big the index is: { sites, pages: { in, waiting, out } }. */
export async function indexSize(db) {
  const { sites } = await db.prepare('SELECT COUNT(*) AS sites FROM sites').first();
  const pages = { in: 0, waiting: 0, out: 0 };
  for (const r of (await db.prepare('SELECT state, COUNT(*) AS n FROM pages GROUP BY state').all()).results) pages[r.state] = r.n;
  return { sites, pages };
}

/** Pages that have every word of the question, and one of them in the title or description. Best first: [{ title, url, snippet, words }]. */
export async function findPages(db, question, { isWanted, limit = 8 } = {}) {
  const words = topicWords(question).slice(0, 8);
  if (!words.length) return [];
  // Some sites only: chosen before the best pages are, or pages of other sites would take all the places.
  let ids = null;
  if (isWanted) ids = (await db.prepare('SELECT id, prefix FROM sites').all()).results.filter((s) => isWanted(s.prefix)).map((s) => s.id);
  if (ids && !ids.length) return [];
  // In quotes a word is only a word, whatever is in it. A longer one also finds its other endings: deploy, deploys.
  const terms = words.map((w) => `"${w.replaceAll('"', '""')}"${w.length > 3 ? '*' : ''}`);
  const match = `{title description} : (${terms.join(' OR ')}) AND ${terms.join(' AND ')}`;
  const { results } = await db.prepare(`SELECT p.url, p.title, p.description, snippet(page_words, 2, '', '', '…', 32) AS found FROM page_words JOIN pages p ON p.id = page_words.rowid WHERE page_words MATCH ? ${ids ? 'AND p.site_id IN (SELECT value FROM json_each(?))' : ''} ORDER BY bm25(page_words, 10.0, 4.0, 1.0) LIMIT 40`)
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

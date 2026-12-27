// The sites a person adds to our own index, and their pages (docs/adr/0008): proof that the site is theirs, what is in and why something is
// not, reading again and taking out. One list of calls, ROUTES, for the API (v1.js) and for the cabinet (cabinet.js).
import { publicUrl, txtOf } from './address.js';
import { ApiError } from './api-error.js';
import { isBlocked } from './blocked.js';
import { MAX_PAGES, pageOf, tagsOf } from './index-page.js';
import { randomLetters } from './keys.js';
import { askAgain, isAsleep, NEVER, removePage, removeSite, sitesInside, soon, takeInside } from './pages.js';
import { openPage } from './read-page.js';

export const MAX_SITES = 10;
export const PER_PART = 100;
const DAY = 86_400_000;
const CHECK_AGAIN = 30 * DAY;
export const MAX_MISSES = 7; // days in a row without the proof, before the site is taken from its person
const WAIT_MS = 10 * 60_000; // between two readings of one page that somebody asks for
const at = (ms) => new Date(ms).toISOString();
const rows = async (stmt) => (await stmt.all()).results ?? [];

export const WHY = {
  robots: 'robots.txt says no',
  noindex: 'the page says noindex',
  duplicate: 'the same text as another page',
  canonical: 'the page names another address as the main one',
  redirect: 'it leads to another address of the site',
  leads_away: 'it leads to another site',
  not_found: 'it is not there (404)',
  forbidden: 'it is closed: the site answered that we may not read it',
  unreachable: 'the site did not answer, or answered with an error',
  not_text: 'it is a file and not a page',
  empty: 'it has no text',
  bad_address: 'it leads to an address that is not public',
  removed: 'you took it out',
};

const blocked = () => new ApiError(403, 'blocked', 'This site is kept out of Flisk Search.', { hint: 'If that is a mistake, open an issue at https://github.com/flisk-sh/search/issues.' });

/** The start of every address of a site, from what a person typed: https://example.com/ or https://name.github.io/shop/. */
export function sitePrefix(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const u = text.length <= 300 ? publicUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`) : null;
  if (!u) throw new ApiError(400, 'bad_address', 'This is not the address of a public site.', { hint: 'Write it as in the browser, such as https://example.com.' });
  const host = u.hostname.replace(/\.$/, '');
  if (/\.(app\.flisk\.si|flisk\.sh)$/.test(host)) throw new ApiError(400, 'on_ship', 'Apps on Flisk Ship need no proof.', { hint: 'Turn on "Show in Flisk Search" for the app on https://ship.flisk.si, under Links.' });
  const parts = u.pathname.split('/');
  // A page of the site, such as /shop/index.html, stands for its folder.
  if (parts.at(-1) === '' || /\.(html?|php|aspx?|jsp|xml|txt)$/i.test(parts.at(-1))) parts.pop();
  const prefix = `${u.protocol}//${host}${parts.join('/')}/`;
  if (isBlocked(prefix)) throw blocked();
  return prefix;
}

const isWhole = (prefix) => new URL(prefix).pathname === '/';
/** The ways to prove a site. One is enough. */
const proofsOf = ({ prefix, code }) => [
  { kind: 'file', address: `${prefix}flisk-site-${code}.txt`, value: code },
  { kind: 'meta', address: prefix, value: `<meta name="flisk-site" content="${code}">` },
  // A name of a server speaks for all of it, so it cannot prove only a folder.
  ...(isWhole(prefix) ? [{ kind: 'dns', address: new URL(prefix).hostname, value: `flisk-site=${code}` }] : []),
];

/** Looks for the proof in every place: 'file', 'meta', 'dns' or null. A page that leads to another site proves nothing. */
export async function lookForProof(claim, given) {
  const deps = { ...given, memo: new Map() };
  const { prefix, code } = claim;
  const open = async (address) => { const page = await openPage(address, deps); return page.url.startsWith(prefix) ? page.body : ''; };
  const ways = {
    file: async () => (await open(`${prefix}flisk-site-${code}.txt`)).trim() === code,
    meta: async () => tagsOf(await open(prefix), ['meta']).some((t) => t.get('name').toLowerCase() === 'flisk-site' && t.get('content') === code),
    dns: async () => isWhole(prefix) && (await txtOf(new URL(prefix).hostname, deps.fetch)).includes(`flisk-site=${code}`),
  };
  const found = await Promise.all(Object.entries(ways).map(async ([kind, look]) => ((await look().catch(() => false)) ? kind : null)));
  return found.find(Boolean) ?? null;
}

// A site as its person sees it. `c` is what they added, and `s` the site in the index once it is proven. An app on Ship has no claim.
const MINE = `SELECT c.id, c.prefix, c.code, c.added_at, c.misses, o.proof, o.proven_at, s.id AS site_id, s.kind, s.has_map, s.sleeps, s.live_at
    FROM search_claims c LEFT JOIN search_sites s ON s.prefix = c.prefix AND EXISTS (SELECT 1 FROM search_owners x WHERE x.site_id = s.id AND x.user_id = c.user_id)
    LEFT JOIN search_owners o ON o.site_id = s.id AND o.user_id = c.user_id WHERE c.user_id = ?1
  UNION ALL SELECT s.app_id, s.prefix, NULL, s.added_at, 0, o.proof, o.proven_at, s.id, s.kind, s.has_map, s.sleeps, s.live_at
    FROM search_owners o JOIN search_sites s ON s.id = o.site_id WHERE o.user_id = ?1 AND s.kind = 'app'`;

// One question for all sites: a request may ask the database only so many.
async function countsOf(db, siteIds) {
  const counts = new Map(siteIds.map((id) => [id, { in: 0, waiting: 0, out: 0 }]));
  for (const r of await rows(db.prepare('SELECT site_id, state, COUNT(*) AS n FROM search_pages WHERE site_id IN (SELECT value FROM json_each(?)) GROUP BY site_id, state').bind(JSON.stringify(siteIds)))) counts.get(r.site_id)[r.state] = r.n;
  return counts;
}
async function allShown(db, sites) {
  const counts = await countsOf(db, sites.map((s) => s.site_id).filter(Boolean));
  return sites.map((s) => shownSite(s, counts.get(s.site_id)));
}
const shown = async (db, site) => (await allShown(db, [site]))[0];
const shownSite = (s, pages) => ({
  id: s.id,
  address: s.prefix,
  state: s.site_id ? 'proven' : 'unproven',
  addedAt: s.added_at,
  proof: s.proof ?? null,
  ...(s.site_id ? { pages } : { proofs: proofsOf(s) }),
});

async function mine(db, userId, id) {
  const site = await db.prepare(`SELECT * FROM (${MINE}) WHERE id = ?2`).bind(userId, id).first();
  if (!site) throw new ApiError(404, 'not_found', 'You have no such site.', { hint: 'GET /v1/sites lists yours.' });
  return site;
}
async function proven(db, userId, id) {
  const site = await mine(db, userId, id);
  if (!site.site_id) throw new ApiError(409, 'unproven', 'Prove first that this site is yours.', { hint: 'GET /v1/sites/{id} says how, and POST /v1/sites/{id}/proof looks for it.' });
  return site;
}
/** The one spelling of an address of the site. */
function pageOn(site, raw) {
  const url = typeof raw === 'string' ? pageOf(raw.trim(), site.prefix, site.prefix) : '';
  if (!url) throw new ApiError(400, 'bad_address', `This is not a page under ${site.prefix}.`);
  return url;
}
const pageRow = (db, site, url) => db.prepare('SELECT * FROM search_pages WHERE site_id = ? AND url = ?').bind(site.site_id, url).first();
const shownPage = (p) => ({ url: p.url, title: p.title, state: p.state, reason: p.state === 'in' ? null : p.reason, why: p.state === 'in' ? null : WHY[p.reason] ?? null, readAt: p.read_at });

async function add({ db, userId, body, now }) {
  const prefix = sitePrefix(body.url);
  const id = randomLetters(16);
  const made = await db.prepare(`INSERT OR IGNORE INTO search_claims (id, user_id, prefix, code, added_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM search_claims WHERE user_id = ?2) < ?6`)
    .bind(id, userId, prefix, randomLetters(24), at(now), MAX_SITES).run();
  if (made.meta.changes) return { status: 201, body: await shown(db, await mine(db, userId, id)) };
  const had = await db.prepare('SELECT id FROM search_claims WHERE user_id = ? AND prefix = ?').bind(userId, prefix).first();
  if (!had) throw new ApiError(409, 'too_many_sites', `You have ${MAX_SITES} sites, which is the most. Remove one first.`);
  return { body: await shown(db, await mine(db, userId, had.id)) };
}

async function prove({ db, userId, id, deps, now, wake }) {
  const site = await mine(db, userId, id);
  if (isBlocked(site.prefix)) throw blocked();
  if (!site.site_id) {
    // Its owner may have changed robots.txt just now, so that is not taken from the cache.
    const proof = await lookForProof(site, { ...deps, cache: null });
    if (!proof) throw new ApiError(409, 'no_proof', 'We did not find the proof.', { hint: 'A new page can take a few minutes to be online, and a DNS record up to an hour.' });
    // Only while the person still has it in their list: they can remove it, or their account, while we look.
    const HAS = 'EXISTS (SELECT 1 FROM search_claims WHERE id = ?)';
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO search_sites (prefix, kind, added_at, map_at) SELECT ?, 'added', ?, ? WHERE ${HAS}`).bind(site.prefix, at(now), at(now), id),
      db.prepare(`INSERT OR REPLACE INTO search_owners (user_id, site_id, proof, proven_at) SELECT ?, id, ?, ? FROM search_sites WHERE prefix = ? AND ${HAS}`).bind(userId, proof, at(now), site.prefix, id),
      takeInside(db, site.prefix),
      db.prepare('UPDATE search_claims SET check_at = ?, misses = 0 WHERE id = ?').bind(at(now + CHECK_AGAIN), id),
    ]);
    await wake();
  }
  return { body: await shown(db, await mine(db, userId, id)) };
}

/** Takes the site from this person. When nobody else has proved it, its pages leave the index. */
async function release(db, { userId, prefix }, change) {
  await db.batch([change, db.prepare('DELETE FROM search_owners WHERE user_id = ? AND site_id IN (SELECT id FROM search_sites WHERE prefix = ?)').bind(userId, prefix)]);
  const free = await db.prepare("SELECT id FROM search_sites WHERE prefix = ? AND kind = 'added' AND NOT EXISTS (SELECT 1 FROM search_owners WHERE site_id = search_sites.id)").bind(prefix).first();
  if (free) await removeSite(db, free.id);
}

async function remove({ db, userId, id }) {
  const site = await mine(db, userId, id);
  if (site.kind === 'app' && !site.code) throw new ApiError(409, 'on_ship', 'This app comes from Flisk Ship.', { hint: 'Turn off "Show in Flisk Search" for it on https://ship.flisk.si, under Links.' });
  await release(db, { userId, prefix: site.prefix }, db.prepare('DELETE FROM search_claims WHERE id = ? AND user_id = ?').bind(id, userId));
  return { body: { ok: true } };
}

async function pages({ db, userId, id, query }) {
  const site = await proven(db, userId, id);
  const { state = null, after = '' } = query;
  if (state !== null && !['in', 'waiting', 'out'].includes(state)) throw new ApiError(400, 'bad_request', '"state" is in, waiting or out.');
  const list = await rows(db.prepare('SELECT url, title, state, reason, read_at FROM search_pages WHERE site_id = ?1 AND (?2 IS NULL OR state = ?2) AND url > ?3 ORDER BY url LIMIT ?4').bind(site.site_id, state, after, PER_PART));
  return { body: { pages: list.map(shownPage), next: list.length === PER_PART ? list.at(-1).url : null } };
}

async function readAgain({ db, userId, id, body, now, wake }) {
  const site = await proven(db, userId, id);
  const url = pageOn(site, body.url);
  if (isAsleep(site, now)) throw new ApiError(409, 'asleep', 'The app is asleep, so we cannot read it.', { hint: 'Open the app. We read it by ourselves when it is up.' });
  const page = await pageRow(db, site, url);
  if (page?.read_at && page.reason !== 'removed' && now - Date.parse(page.read_at) < WAIT_MS) throw new ApiError(409, 'just_read', 'We read this page in the last 10 minutes.', { hint: 'Try again a little later.' });
  const inside = (await sitesInside(db, site.site_id)).find((prefix) => url.startsWith(prefix));
  if (inside) throw new ApiError(409, 'other_site', `This page belongs to ${inside}, which is a site of its own.`);
  if (!(await askAgain(db, site.site_id, url, now))) throw new ApiError(409, 'full', `A site can have ${MAX_PAGES} pages in Search.`, { hint: 'Take one out first.' });
  await wake();
  return { status: 202, body: shownPage(await pageRow(db, site, url)) };
}

async function takeOut({ db, userId, id, query, now }) {
  const site = await proven(db, userId, id);
  const page = await pageRow(db, site, pageOn(site, query.url));
  if (!page) throw new ApiError(404, 'not_known', 'We do not know this page.');
  await removePage(db, page, now);
  return { body: { ok: true } };
}

async function inspect({ db, userId, id, body }) {
  const site = await proven(db, userId, id);
  const page = await pageRow(db, site, pageOn(site, body.url));
  if (!page) throw new ApiError(404, 'not_known', 'We do not know this page yet.', { hint: 'Ask us to read it: POST /v1/sites/{id}/pages.' });
  // A time in the past, or before all others, means "now". One after all others means "not again".
  return { body: { ...shownPage(page), description: page.description, text: page.body, lang: page.lang, publishedDate: page.published_at, nextReadAt: page.next_at === NEVER || page.next_at.startsWith('0') ? null : page.next_at } };
}

const mapRow = async (db, site) => ({ sitemap: (await db.prepare('SELECT url FROM search_site_maps WHERE site_id = ?').bind(site.site_id).first())?.url ?? null, isFound: Boolean(site.has_map) });
async function setMap({ db, userId, id, body, wake, now }) {
  const site = await proven(db, userId, id);
  if (body.url === null) await db.prepare('DELETE FROM search_site_maps WHERE site_id = ?').bind(site.site_id).run();
  else {
    const u = typeof body.url === 'string' && body.url.length <= 500 ? publicUrl(body.url.trim(), site.prefix) : null;
    if (!u || u.hostname !== new URL(site.prefix).hostname) throw new ApiError(400, 'bad_address', 'The sitemap has to be on the same site.', { hint: 'null goes back to the one that robots.txt names, or /sitemap.xml.' });
    await db.prepare('INSERT OR REPLACE INTO search_site_maps (site_id, url) VALUES (?, ?)').bind(site.site_id, u.href).run();
  }
  if (!isAsleep(site, now)) await db.prepare('UPDATE search_sites SET map_at = ? WHERE id = ?').bind(soon(now), site.site_id).run();
  await wake();
  return { body: await mapRow(db, site) };
}

/** Every call about sites: what it takes and what it does. `free`: it only reads, and is not counted as a call. */
export const ROUTES = {
  '/sites': {
    GET: { free: true, run: async ({ db, userId }) => ({ body: { sites: await allShown(db, await rows(db.prepare(`${MINE} ORDER BY 2`).bind(userId))), max: MAX_SITES } }) },
    POST: { body: ['url'], run: add },
  },
  '/sites/{id}': { GET: { free: true, run: async ({ db, userId, id }) => ({ body: await shown(db, await mine(db, userId, id)) }) }, DELETE: { run: remove } },
  '/sites/{id}/proof': { POST: { run: prove } },
  '/sites/{id}/pages': { GET: { free: true, query: ['state', 'after'], run: pages }, POST: { body: ['url'], run: readAgain }, DELETE: { query: ['url'], run: takeOut } },
  '/sites/{id}/inspect': { POST: { body: ['url'], run: inspect } },
  '/sites/{id}/sitemaps': { GET: { free: true, run: async ({ db, userId, id }) => ({ body: await mapRow(db, await proven(db, userId, id)) }) }, PUT: { body: ['url'], run: setMap } },
};
const PATTERNS = Object.keys(ROUTES).map((path) => ({ path, match: new RegExp(`^${path.replace('{id}', '([A-Za-z0-9_-]{1,64})')}$`) }));
/** The route of an address such as /sites/abc/pages: { path, id }, or null. */
export function routeOf(address) {
  for (const { path, match } of PATTERNS) { const m = match.exec(address); if (m) return { path, id: m[1] }; }
  return null;
}

/** Looks again at one proof that is due, from the reader. Returns when the next one is due (ms), or Infinity. */
export async function checkOneProof(db, now, deps) {
  const claim = await db.prepare('SELECT c.*, s.id AS site_id FROM search_claims c JOIN search_sites s ON s.prefix = c.prefix WHERE c.check_at <= ? ORDER BY c.check_at LIMIT 1').bind(at(now)).first();
  if (claim) {
    const proof = await lookForProof(claim, deps);
    if (proof) {
      await db.batch([
        db.prepare('UPDATE search_claims SET check_at = ?, misses = 0 WHERE id = ?').bind(at(now + CHECK_AGAIN), claim.id),
        db.prepare('UPDATE search_owners SET proof = ?, proven_at = ? WHERE user_id = ? AND site_id = ?').bind(proof, at(now), claim.user_id, claim.site_id),
      ]);
    } else if (claim.misses + 1 < MAX_MISSES) {
      await db.prepare('UPDATE search_claims SET check_at = ?, misses = misses + 1 WHERE id = ?').bind(at(now + DAY), claim.id).run();
    } else {
      await release(db, { userId: claim.user_id, prefix: claim.prefix }, db.prepare('UPDATE search_claims SET check_at = NULL, misses = 0 WHERE id = ?').bind(claim.id));
    }
  }
  const { next } = await db.prepare('SELECT MIN(c.check_at) AS next FROM search_claims c JOIN search_sites s ON s.prefix = c.prefix').first();
  return next ? Date.parse(next) : Infinity;
}

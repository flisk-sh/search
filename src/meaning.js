// Search by meaning in our own index (docs/adr/0008, P2): "send a parcel" finds a page that says "ship a package".
// A model turns a text into 1,024 numbers, and texts that mean the same get numbers that point the same way. They are in D1 next to the pages.
// Comparing all of them with a question would take too long for a free Worker, so one bit of each number is compared first, for every page
// (kept in memory), and the numbers only for the best few.
import { isQuota } from './share.js';
import { isFull } from './pages.js';

export const MODEL = '@cf/baai/bge-m3';
const SIZE = 1024;
const TEXT_CHARS = 2000; // of a page: its title, its description and how it starts
const AT_ONCE = 8;
const MOST_PAGES = 2000; // more would take the first question after a pause too long
const FIRST = 30; // chosen by their bits
/** How alike a page and a question must be, from 0 to 1. Measured on 2026-12-27 with PROBES (docs/adr/0008): right pages had 0.57 to 0.66, and questions without an answer 0.46 at most. */
export const ALIKE = 0.55;
const KEEP_MS = 5 * 60_000;

const base64 = (bytes) => btoa(String.fromCharCode(...bytes));
// A plain loop: with a function for each byte, the first question after a pause took five times as long.
function bytesOf(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** The two forms that are kept: { bits, nums }. Each number becomes a whole one from -127 to 127. */
export function pack(vector) {
  const most = Math.max(...vector.map(Math.abs)) || 1;
  const nums = Int8Array.from(vector, (n) => Math.round((n / most) * 127));
  const bits = new Uint8Array(vector.length / 8);
  vector.forEach((n, i) => { if (n > 0) bits[i >> 3] |= 1 << (i & 7); });
  return { bits: base64(bits), nums: base64(new Uint8Array(nums.buffer)) };
}
const wordsOfBits = (bits) => new Uint32Array(bytesOf(bits).buffer);
function differ(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    let x = a[i] ^ b[i];
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    sum += Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }
  return sum;
}
/** From -1 to 1: how much two lists of numbers point the same way. */
export function alike(a, b) {
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / (Math.sqrt(aa * bb) || 1);
}

async function vectorsOf(ai, texts) {
  const { data } = await ai.run(MODEL, { text: texts, truncate_inputs: true });
  if (!Array.isArray(data) || data.length !== texts.length || data.some((v) => v.length !== SIZE)) throw new Error('the model gave no numbers');
  return data;
}

const NONE = { bits: '', nums: '' };
/** Numbers for each text. When one of them breaks the model, the others still get theirs, and that one gets none until its text is new. */
async function packed(ai, texts) {
  try { return (await vectorsOf(ai, texts)).map(pack); } catch (e) {
    if (isQuota(e) || texts.length === 1) throw e;
    const each = await Promise.allSettled(texts.map(async (t) => pack((await vectorsOf(ai, [t]))[0])));
    if (!each.some((r) => r.status === 'fulfilled')) throw e; // the model is down
    return each.map((r) => (r.status === 'fulfilled' ? r.value : NONE));
  }
}

/** Gives numbers to pages that are in and have none, or have another text since. Returns how many it did, 0 when there is nothing to do. */
export async function addVectors(db, ai) {
  const { results, meta } = await db.prepare(`SELECT p.id, p.hash, p.title, p.description, substr(p.body, 1, ?) AS body FROM search_pages p LEFT JOIN search_vectors v ON v.page_id = p.id AND v.hash = p.hash
    WHERE p.state = 'in' AND v.page_id IS NULL ORDER BY p.id LIMIT ?`).bind(TEXT_CHARS, AT_ONCE).all();
  if (!results.length || isFull(meta)) return 0;
  // Cut at a character, never through the middle of an emoji.
  const made = await packed(ai, results.map((p) => [p.title, p.description, p.body].filter(Boolean).join('\n').slice(0, TEXT_CHARS).toWellFormed()));
  // Only for a page that is still in with this text.
  await db.batch(results.map((p, i) => db.prepare("INSERT OR REPLACE INTO search_vectors (page_id, hash, bits, nums) SELECT id, hash, ?, ? FROM search_pages WHERE id = ? AND hash = ? AND state = 'in'").bind(made[i].bits, made[i].nums, p.id, p.hash)));
  return results.length;
}

// The bits of every page, read again after five minutes. A page that left meanwhile is not found: the second question asks if it is still in.
const kept = new WeakMap();
async function allBits(db, now) {
  const have = kept.get(db);
  if (have && now - have.at < KEEP_MS) return have.rows;
  const { results } = await db.prepare("SELECT v.page_id, v.bits, p.url FROM search_vectors v JOIN search_pages p ON p.id = v.page_id WHERE v.bits <> '' LIMIT ?").bind(MOST_PAGES).all();
  const rows = results.map((r) => ({ id: r.page_id, url: r.url, bits: wordsOfBits(r.bits) }));
  kept.set(db, { at: now, rows });
  return rows;
}

/** The pages that mean about the same as the question, best first: [{ url, title, snippet, alike }]. */
export async function nearPages(db, ai, question, { least = ALIKE, limit = 3, isWanted = () => true, now = Date.now() } = {}) {
  // Chosen before the best are, or pages of other sites would take all the places.
  const rows = (await allBits(db, now)).filter((r) => isWanted(r.url));
  if (!rows.length) return [];
  const [vector] = await vectorsOf(ai, [question]);
  const asked = wordsOfBits(pack(vector).bits);
  const best = rows.map((r) => ({ id: r.id, far: differ(r.bits, asked) })).sort((a, b) => a.far - b.far).slice(0, FIRST);
  const { results } = await db.prepare("SELECT p.url, p.title, p.description, substr(p.body, 1, 200) AS starts, v.nums FROM search_vectors v JOIN search_pages p ON p.id = v.page_id AND p.hash = v.hash WHERE p.state = 'in' AND v.page_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(best.map((b) => b.id))).all();
  return results.map((p) => ({ url: p.url, title: p.title || p.url, snippet: p.description || p.starts, alike: alike(new Int8Array(bytesOf(p.nums).buffer), vector) }))
    .filter((p) => p.alike >= least).sort((a, b) => b.alike - a.alike).slice(0, limit);
}

const PLACE = 3;
const MOST_ON_SITE = 2; // as in pages.js, now together with the pages that were found by their words
const hostOf = (r) => new URL(r.url).host;
/** Puts pages that only mean the same after the first three results: a page with the words of the question is the safer answer. */
export const withNear = (ranked, near, isSame, limit) => {
  const more = [];
  for (const n of near) {
    const all = [...ranked, ...more];
    if (!all.some((r) => isSame(r.url, n.url)) && all.filter((r) => hostOf(r) === hostOf(n)).length < MOST_ON_SITE) more.push(n);
  }
  return [...ranked.slice(0, PLACE), ...more, ...ranked.slice(PLACE)].slice(0, limit);
};

// Questions to measure ALIKE with: the first have an answer on one of our own sites, in other words, and the last have none.
export const PROBES = ['turn wifi password into a picture to scan', 'is my npm dependency abandoned', 'put my github repo online for free', 'will it rain tomorrow in my town', 'say this sentence in japanese',
  'how many people visited my website', 'why do my emails land in spam', 'walk from the station to the castle', 'cheap computer in the cloud for an ai agent', 'does my page look good when shared in slack',
  'height of mount everest', 'chocolate cake recipe', 'who won the world cup in 1998', 'symptoms of the flu', 'used car prices'];
/** The three nearest pages of each, with how alike they are. */
export async function probe(db, ai) {
  const vectors = await vectorsOf(ai, PROBES);
  const answers = [];
  for (const [i, question] of PROBES.entries()) {
    const near = await nearPages(db, { run: async () => ({ data: [vectors[i]] }) }, question, { least: -1 });
    answers.push({ question, near: near.map((p) => ({ url: p.url, alike: Math.round(p.alike * 1000) / 1000 })) });
  }
  return answers;
}

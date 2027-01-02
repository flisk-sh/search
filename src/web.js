// Web results for search.flisk.si, taken from chat.flisk.si (flisk-sh/chat src/search.js at b9e3ea793). This is our own engine, with no paid search API and no key:
//   1. a fan-out to free public APIs that do not block Workers (Wikipedia, Hacker News, GitHub, Stack Overflow, arXiv,
//      DuckDuckGo's page as one best-effort source);
//   2. our own bm25 ranking over all of it, with junk dropped (a result must match the question), dedupe by address;
//   3. the answer is kept for an hour in the Cache API (free, no database, no KV), so a repeated question costs nothing.
// Serverless and free-plan friendly. The one database it reads is our own index of pages (pages.js), when `db` is given.

import { HOW, subjectWords, topicWords } from './words.js';
import { lookupProducts } from './ranker.js';
import { isPeoples, isSiteOf } from './site-of.js';
import { nearPages, withNear } from './meaning.js';
import { findPages } from './pages.js';
import { isBlocked, isOurs, isTrusted, readRules, trustedFirst } from './gate.js';

export const MAX_RESULTS = 8;
export const MAX_QUERY = 200;

export const cleanQuery = (q) => String(q ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);

const text = (s, n) => String(s ?? '').split("<").map((part, i) => (!i ? part : /^[\s\d=-]/.test(part) ? "<" + part : part.slice(part.indexOf(">") + 1))).join("").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().slice(0, n);

// Only http(s) links, so a result can never become a javascript: link on the page.
const safeUrl = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
};

// DuckDuckGo wraps each link as //duckduckgo.com/l/?uddg=<real url>.
export function parseDuckDuckGo(html) {
  const out = [];
  // One block per result: from one result link to the next, so a missing snippet cannot leak into the neighbour.
  const blocks = String(html).split(/(?=<a[^>]*class="result__a")/);
  for (const b of blocks) {
    if (out.length >= MAX_RESULTS) break;
    const a = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(b);
    if (!a) continue;
    let href = a[1].replace(/&amp;/g, '&');
    if (href.startsWith('//')) href = `https:${href}`;
    try {
      const u = new URL(href);
      if (u.searchParams.get('uddg')) href = u.searchParams.get('uddg');
    } catch {}
    const url = safeUrl(href);
    const snip = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(b);
    if (url) out.push({ title: text(a[2], 120), url, snippet: text(snip?.[1], 300) });
  }
  return out;
}


// Sources that answer with their closest page rather than a search of the web: Wikipedia matches words anywhere in a
// long article, so "coffee near Ljubljana" brought back "Brussels Airport" (a Starbucks by the check-in desks). From
// these, a page counts only when a topic word is in its title.
const CLOSEST_PAGE = new Set(['wikipedia', 'github', 'hackernews', 'stackoverflow', 'arxiv']);
export function titled(q, r) {
  const words = topicWords(q);
  if (!words.length) return true;
  const have = new Set(String(r.title).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []);
  return words.some((w) => have.has(w));
}

// Some sources (Wikipedia, GitHub) always answer with their closest page, even a wrong one ("latest bun release" ->
// "The Latest", a repo that says "bundle"). A wrong source is worse than none: keep a result only when whole words of
// the question (not generic ones) appear in it, at least 60% of them.
export function relevant(q, r) {
  const words = topicWords(q);
  if (!words.length) return true;
  const have = new Set((String(`${r.title} ${r.snippet}`).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).concat(r.words ?? []));
  return words.filter((w) => have.has(w)).length >= Math.max(1, Math.ceil(words.length * 0.6));
}


// Bing gives data centres in the US a reduced answer: pages for the first word only. "dentist Amsterdam" brought dentists in
// Texas (2026-12-25; searxng/searxng#6671 and serpapi/public-roadmap#4523 describe the same). Asking for another region
// (language=en-GB) brought unrelated pages for every question, so do not send one. An engine whose pages name the first topic
// word but never any other did not read the question: its pages get `matchesOnly: "dentist"`, and the page says so or leaves
// them out. Judged per engine, on 3 pages or more. The first 4 letters count as naming a word: "Ljubljani" is Ljubljana.
// A right answer can use another name for a short, numbered or accented word (NYC, 3.12, Köln): such a question is not judged.
// A year has no other name, so it counts next to an ordinary word ("Slovenia public holidays 2027"); alone it does not (LA28 for "Olympics 2028").
const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const saysWord = (r, w) => (plain(`${r.title} ${r.snippet} ${r.url}`).match(/[\p{L}\p{N}]+/gu) || []).some((t) => t.startsWith(w.slice(0, 4)));
export function markFirstWordOnly(q, results) {
  // "official site" is what brandQuery adds; a vendor's own pages rarely say it.
  const [first, ...rest] = topicWords(q).filter((w) => w !== 'official' && w !== 'site');
  const judged = rest.some((w) => /^[a-z]{4,}$/.test(w)) && rest.every((w) => /^([a-z]{4,}|(19|20)\d\d)$/.test(w));
  const pages = new Map(); // SearXNG lists a page once, with every engine that found it
  for (const r of results) for (const e of r.engines) pages.set(e, [...(pages.get(e) || []), r]);
  const misread = (rs) => rs.length >= 3 && rs.some((r) => saysWord(r, plain(first))) && !rs.some((r) => rest.some((w) => saysWord(r, w)));
  return results.map(({ engines, ...r }) => (judged && engines.every((e) => misread(pages.get(e))) ? { ...r, matchesOnly: first } : r));
}

const TIMEOUT_MS = 4000;
const SEARX_TIMEOUT_MS = 6000;
const UA = { 'user-agent': 'flisk-search/1.0 (+https://search.flisk.si)' };
const json = async (fetch, url, init) => {
  const r = await fetch(url, { ...init, headers: { ...UA, accept: 'application/json', ...(init?.headers || {}) } });
  return r.ok ? r.json().catch(() => null) : null;
};

// searx.flisk.si (flisk-sh/searx): our own SearXNG, off Cloudflare, so Google, Bing and DuckDuckGo answer it.
// Used only when the Worker has SEARXNG_URL and SEARXNG_TOKEN; without them search works as before.
export const searxFrom = (env = {}) => {
  const url = String(env.SEARXNG_URL || '').replace(/\/+$/, '');
  return /^(https:\/\/[^/]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(url) && env.SEARXNG_TOKEN ? { url, token: String(env.SEARXNG_TOKEN) } : null;
};

// Stack Exchange counts calls per address, and Workers share theirs with others. Over its limit it answers 400 or 429 and says how long to
// stay away, and every call before that is refused too (367 of them on 2026-12-26). So the source rests that long, for the whole data centre.
const REST_KEY = 'https://search.flisk.si/cache/rest/stackoverflow';
const REST_MAX = 6 * 3600;
export function stackExchangeRest(r, body) {
  if (r.ok) return Number(body?.backoff) || 0; // an answer can ask for a pause too
  if (r.status !== 429 && body?.error_name !== 'throttle_violation') return 0;
  const said = Number(/available in (\d+) second/.exec(String(body?.error_message))?.[1]) || Number(r.headers.get('retry-after')) || 3600;
  return Math.min(REST_MAX, Math.max(60, said));
}

// "latest bun release" and "bun changelog" ask for a release of a program; "version control" and "press release" do not.
const RELEASE_WORD = /^(releases?|versions?|changelog)$/i;
// GitHub counts calls of its API by address, and Workers share theirs with others. Its fixed link to the latest release has no such limit.
async function latestRelease(fetch, name) {
  const rel = await json(fetch, `https://api.github.com/repos/${name}/releases/latest`).catch(() => null);
  if (rel?.html_url) return { tag: rel.tag_name, name: rel.name || rel.tag_name, url: safeUrl(rel.html_url), date: String(rel.published_at || '').slice(0, 10), text: rel.body || '' };
  const to = await fetch(`https://github.com/${name}/releases/latest`, { method: 'HEAD', redirect: 'manual', headers: UA }).then((r) => r.headers.get('location')).catch(() => null);
  const tag = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/tag\/([^/?#]+)$/.exec(to || '')?.[1];
  if (!tag) return null;
  let plainTag = tag;
  try { plainTag = decodeURIComponent(tag); } catch {}
  return { tag: plainTag, name: plainTag, url: to, date: '', text: '' };
}
const asksRelease = (q) => !/\b(press release|versions? (control|history))/i.test(q) && (/\b(changelog|(releases?|versions?)\W*$)/i.test(q) || (/\b(latest|newest|current|new)\b/i.test(q) && /\b(releases?|versions?)\b/i.test(q)));

// A snippet of Wikipedia is a piece from the middle of a page; what the page is about stands in its first paragraph. Somebody who cannot open
// the page (an AI that writes an answer) gets that for the best three.
const EXTRACT_MS = 1500;
async function withExtracts(results, fetch) {
  // By address: the general web index finds these pages too, and its copy is the one we keep.
  const pages = results.filter((r) => /^https:\/\/[a-z-]+\.wikipedia\.org\/wiki\/[^?#]+$/.test(r.url)).slice(0, 3);
  const got = new Map(await Promise.all(pages.map(async (r) => {
    const j = await json(fetch, r.url.replace('/wiki/', '/api/rest_v1/page/summary/')).catch(() => null);
    return [r.url, text(j?.extract, 600)];
  })));
  return results.map((r) => ((got.get(r.url) || '').length > r.snippet.length ? { ...r, snippet: got.get(r.url) } : r));
}

// Each source: (query, fetch, searx, cache) -> [{ title, url, snippet }]. A source that fails or is blocked just returns nothing.
const SOURCES = {
  searxng: async (q, fetch, searx) => {
    if (!searx) return [];
    const j = await json(fetch, `${searx.url}/search?format=json&safesearch=1&q=${encodeURIComponent(q)}`, { headers: { authorization: `Bearer ${searx.token}` } });
    // Some engines answer with redirect stubs like "http:///go/v1/..." that lead nowhere: keep only links with a real host.
    const found = (j?.results || []).map((x) => ({ title: text(x.title, 120), url: safeUrl(x.url), snippet: text(x.content, 300), engines: x.engines?.length ? x.engines : [String(x.engine || '')] })).filter((x) => /^https?:\/\/[^/?#]+\.[^/?#]+/.test(x.url));
    const marked = markFirstWordOnly(q, found);
    return [...marked.filter((r) => !r.matchesOnly), ...marked.filter((r) => r.matchesOnly)].slice(0, MAX_RESULTS * 2);
  },
  wikipedia: async (q, fetch) => {
    const j = await json(fetch, `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${MAX_RESULTS}&srsearch=${encodeURIComponent(q)}`);
    return (j?.query?.search || []).map((x) => ({ title: text(x.title, 120), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(x.title).replace(/ /g, '_'))}`, snippet: text(x.snippet, 300) })).filter((x) => relevant(q, x)); // it always answers with its closest page, even a wrong one
  },
  hackernews: async (q, fetch) => {
    const j = await json(fetch, `https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=${MAX_RESULTS}&query=${encodeURIComponent(q)}`);
    return (j?.hits || []).map((x) => ({ title: text(x.title, 120), url: safeUrl(x.url) || `https://news.ycombinator.com/item?id=${x.objectID}`, snippet: text(`${x.points ?? 0} points, ${x.num_comments ?? 0} comments on Hacker News. ${x.story_text || ''}`, 300) }));
  },
  github: async (q, fetch) => {
    const find = async (words) => {
      const j = await json(fetch, `https://api.github.com/search/repositories?per_page=${MAX_RESULTS - 2}&q=${encodeURIComponent(words)}`);
      return (j?.items || []).map((x) => ({ title: text(x.full_name, 120), url: safeUrl(x.html_url), snippet: text(`${x.stargazers_count ?? 0} stars. ${x.description || ''}`, 300) })).filter((x) => relevant(words, x));
    };
    // The search for repos matches names and descriptions: "latest bun release" finds nothing there, "bun" finds the repo.
    const subject = asksRelease(q) ? topicWords(q).filter((w) => !RELEASE_WORD.test(w)).join(' ') : '';
    const repos = subject ? (await find(subject)).filter((x) => titled(subject, x)) : [];
    if (!repos.length) return find(q);
    // The answer is then the latest release of the first repo: one more question. Without it the repos are still an answer.
    const name = repos[0].title;
    const rel = await latestRelease(fetch, name);
    if (rel) repos.unshift({ title: text(`${name} latest release: ${rel.name}`, 120), url: rel.url, snippet: text(`Version ${rel.tag}${rel.date ? `, released ${rel.date}` : ''}. ${rel.text}`, 300) });
    // They were matched by the subject, so they answer the whole question. The release counts twice: it is what was asked, and a repo that says
    // more about itself must not go before it.
    const words = topicWords(q);
    return repos.map((r) => ({ ...r, words: r.url === rel?.url ? [...words, ...words] : words }));
  },
  stackoverflow: async (q, fetch, _searx, cache) => {
    if (await cache?.match(REST_KEY).catch(() => null)) return [];
    const r = await fetch(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=${MAX_RESULTS - 2}&q=${encodeURIComponent(q)}`, { headers: { ...UA, accept: 'application/json' } });
    const j = await r.json().catch(() => null);
    const pause = stackExchangeRest(r, j);
    if (pause) await cache?.put(REST_KEY, new Response('1', { headers: { 'cache-control': `public, max-age=${pause}` } })).catch(() => {});
    return (j?.items || []).map((x) => ({ title: text(x.title, 120), url: safeUrl(x.link), snippet: text(`${x.is_answered ? 'Answered' : 'Unanswered'}, ${x.score ?? 0} votes. Tags: ${(x.tags || []).join(', ')}`, 300) }));
  },
  arxiv: async (q, fetch) => {
    const r = await fetch(`https://export.arxiv.org/api/query?max_results=3&search_query=all:${encodeURIComponent(q)}`, { headers: UA });
    if (!r.ok) return [];
    const xml = await r.text();
    return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({
      title: text(/<title>([\s\S]*?)<\/title>/.exec(m[1])?.[1], 120),
      url: safeUrl(text(/<id>([\s\S]*?)<\/id>/.exec(m[1])?.[1], 200)),
      snippet: text(/<summary>([\s\S]*?)<\/summary>/.exec(m[1])?.[1], 300),
    }));
  },
  // Products from ranker.flisk.si: the homepage and the GitHub repo of a tool named by a word of the question (see ranker.js).
  ranker: async (q, fetch) => lookupProducts(q, { fetch }),
  // Our own index (docs/adr/0008). It is small, so when it finds nothing that is no answer about the web (see `answered`).
  flisk: async (q, _fetch, _searx, _cache, { db, isWanted }) => (db ? findPages(db, q, { isWanted, limit: MAX_RESULTS }) : []),
  // kp=-1 is its moderate safe search, as safesearch=1 is for SearXNG (docs/adr/0010).
  duckduckgo: async (q, fetch) => {
    const r = await fetch(`https://html.duckduckgo.com/html/?kp=-1&q=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; flisk-search)' } });
    // 202 is DuckDuckGo's bot challenge page: a failure, not "no results".
    return r.status === 200 ? parseDuckDuckGo(await r.text()) : [];
  },
};
// A small prior for how much to trust a source when two results score the same.
const PRIOR = { searxng: 0.5, wikipedia: 0.3, github: 0.1, stackoverflow: 0.1, hackernews: 0, arxiv: 0, duckduckgo: 0.4, ranker: 0.8, flisk: 0.2 };

// Real search engines: they rank for the question themselves, so their results skip the word-match filter.
// The ranker is trusted too: it matched each product by its exact name (see ranker.js), not by a word of the text.
// So is our own index: it looked in the whole text for every word (`words`), and a snippet shows only a part. It gets no better place (docs/adr/0008).
const TRUSTED = new Set(['searxng', 'duckduckgo', 'ranker', 'flisk']);

/** A product that the question names (ranker.js). */
const isProduct = (r) => r.source === 'ranker';

const tokens = (s) => String(s ?? '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];

// Share of the question's topic words (generic ones like "best", "near", "how" do not count) that a result has.
const coverage = (query, have) => {
  const w = topicWords(query);
  return w.length ? w.filter((x) => have.has(x)).length / w.length : 1;
};
export const covers = (q, r) => coverage(q, new Set(tokens(`${r.title} ${r.snippet}`).concat(r.words ?? [])));

// The product's own site answers an install or setup question best. A host with a query word as a whole label (docs.kiro.dev
// for "kiro", github.com/kirodotdev is not one) counts as the brand's own; on a docs-style host or path, and when the
// question asks to install or set something up, it counts more. kiro7.com is not kiro: whole labels only.
export function official(query, url) {
  let u;
  try { u = new URL(url); } catch { return 1; }
  const words = subjectWords(query).filter((w) => w.length >= 3);
  const labels = u.hostname.toLowerCase().replace(/^www\./, '').split('.');
  if (!words.some((w) => labels.includes(w) || isSiteOf(w, url)) || isPeoples(url)) return 1;
  const wantsDocs = tokens(query).some((w) => HOW.has(w));
  const isDocs = labels[0] === 'docs' || /^\/(docs?|documentation|guide|install)/i.test(u.pathname);
  return wantsDocs && isDocs ? 3 : wantsDocs ? 1.8 : 1.5;
}

// A page on the site of a product that the question names ("stripe webhook signature" -> docs.stripe.com). Most words are also the name of some
// company ("indian visa requirements"). So the page has every word of the question, or the ranker knows the product (`known`: the sites of
// those it found) and the page has most of them.
const isOwnPage = (q, r, known) => {
  const names = subjectWords(q).filter((w) => w.length >= 3 && isSiteOf(w, r.url));
  return names.length > 0 && (covers(q, { ...r, snippet: `${r.snippet} ${names.join(' ')}` }) === 1 || (relevant(q, r) && known.some((url) => names.some((w) => isSiteOf(w, url)))));
};
const isHome = (url) => { try { return new URL(url).pathname === '/'; } catch { return false; } };
// Places in the top group: a page of the product's own site about the question, the product's home page, other trusted pages, its code.
// A question that is only the name wants the home page.
function firstPlace(q, r, isOwn) {
  const isCode = r.source === 'ranker' && /^https:\/\/github\.com\//.test(r.url);
  if (isCode || (!isOwn && r.source !== 'ranker')) return isCode ? 3 : 2;
  const justName = subjectWords(q).length <= 1;
  return (r.source === 'ranker' || isHome(r.url)) === justName ? 0 : 1;
}

// Anybody can put up a repository with the words of a question in its name. Few stars: nobody has said yet that it is good.
const FEW_STARS = 100;
const unproven = (d) => d.source === 'github' && Number(/^(\d+) stars/.exec(d.snippet)?.[1] ?? FEW_STARS) < FEW_STARS;

// docs.kiro.dev says "kiro" even when its title and snippet do not.
const hostLabels = (url) => { try { return new URL(url).hostname.replace(/^www\./, '').split('.').slice(0, -1).join(' '); } catch { return ''; } };

// For "kiro amazon install" the engines answer with news and mirrors, and the vendor's own site is not among them. One more
// question, "kiro official site", brings it back. The brand is the first topic word that is not an action word.
export function brandQuery(q) {
  const all = tokens(q);
  if (!all.some((w) => HOW.has(w))) return '';
  const brand = topicWords(q).find((w) => w.length >= 3 && !HOW.has(w) && !PLATFORM.has(w));
  return brand ? `${brand} official site` : '';
}
const PLATFORM = new Set('windows mac macos linux ubuntu debian android ios docker amazon aws google microsoft apple on for'.split(' '));

// bm25 over the candidate set (title counts three times). Documents with no query word at all score 0 and are dropped.
export function bm25Rank(query, docs) {
  const q = [...new Set(tokens(query))];
  if (!q.length || !docs.length) return [];
  const bags = docs.map((d) => tokens(`${d.title} ${d.title} ${d.title} ${d.snippet} ${hostLabels(d.url)}`).concat(d.words ?? []));
  const avg = bags.reduce((n, b) => n + b.length, 0) / bags.length || 1;
  const df = (w) => bags.filter((b) => b.includes(w)).length;
  const k1 = 1.5;
  const b = 0.75;
  return docs
    .map((d, i) => {
      let score = 0;
      for (const w of q) {
        const f = bags[i].filter((t) => t === w).length;
        if (!f) continue;
        const n = df(w);
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * bags[i].length) / avg)));
      }
      // A page naming only one word of a three-word question ("kiro" in KIRO-TV for "kiro amazon install") is a weak
      // answer: scale by the share of the question's words it covers.
      const have = new Set(bags[i]);
      // A ranker product matched by its exact name already covers the question's topic: its coverage is 1.
      const cover = isProduct(d) ? 1 : coverage(query, have);
      return { ...d, score: score ? (score + (PRIOR[d.source] || 0)) * cover * official(query, d.url) * (unproven(d) ? 0.5 : 1) : 0 };
    })
    .filter((d) => d.score > 0)
    .map((d, _, all) => {
      // The brand word ("kiro") is in every candidate, so bm25 gives it almost nothing and the other word ("install") decides:
      // small repos that say "install" beat Kiro's own site. A ranker product is named by the question itself, so it goes
      // above every other result; among products, their own scores keep the order (the homepage before the repo).
      if (!isProduct(d)) return d;
      const best = Math.max(...all.filter((x) => !isProduct(x)).map((x) => x.score), 0);
      return { ...d, score: best + d.score };
    })
    .sort((x, y) => y.score - x.score);
}

// Without a general web index a few repos that repeat the word push everything else out ("lighthouse" gave no page about lighthouses). So the
// article that is named like the question goes first, and no source gets more than three places while another one waits.
const PLACES = 3;
export function inTurns(query, ranked) {
  const asked = topicWords(query);
  const isNamed = (d) => { const t = topicWords(d.title); return d.source === 'wikipedia' && asked.length > 0 && t.length === asked.length && asked.every((w) => t.includes(w)); };
  const named = ranked.some((d) => d.source === 'ranker') ? null : ranked.find(isNamed); // a product with that very name stays first
  const taken = new Map();
  const [now, later] = [[], []];
  for (const d of named ? [named, ...ranked.filter((x) => x !== named)] : ranked) {
    const n = (taken.get(d.source) || 0) + 1;
    taken.set(d.source, n);
    (n > PLACES ? later : now).push(d);
  }
  return [...now, ...later];
}

// Six repositories with the words in their names left no room for what the web index had found. So these sources get three places at first too.
const REPOS_AND_STORIES = new Set(['github', 'hackernews']);
function fewOfEach(ranked) {
  const taken = new Map();
  const [now, later] = [[], []];
  for (const d of ranked) {
    const n = (taken.get(d.source) || 0) + 1;
    taken.set(d.source, n);
    (REPOS_AND_STORIES.has(d.source) && n > PLACES ? later : now).push(d);
  }
  return [...now, ...later];
}

/** The pages that were found, best first. `hasWeb`: a general web index was asked too. */
export function putInOrder(q, merged, hasWeb = true) {
  // Trusted places first, the rest below (docs/adr/0010). A page of a trusted place that is about something else gets no better place for it.
  // A product that is named in the question stays first, as before.
  // `trusted` is for a page that fits: an AI answer is written from those alone (bestSources), so a weak page must not count there either.
  const fits = (r) => r.recommended || (isTrusted(r.url) && !isOurs(r.url) && !r.matchesOnly && relevant(q, r));
  const known = merged.filter(isProduct).map((r) => r.url);
  const ownPage = (r) => !r.matchesOnly && isOwnPage(q, r, known);
  const own = (r) => isProduct(r) || ownPage(r);
  const inOrder = bm25Rank(q, merged).map((r) => (fits(r) ? { ...r, trusted: true } : r));
  const top = (r) => (r.trusted || own(r) ? firstPlace(q, r, ownPage(r)) : 4);
  const scored = trustedFirst(inOrder.sort((x, y) => top(x) - top(y)), (r) => r.trusted || own(r));
  const byScore = hasWeb ? fewOfEach(scored) : inTurns(q, scored);
  return [...byScore.filter((r) => !r.matchesOnly), ...byScore.filter((r) => r.matchesOnly)];
}

// "https://www.x.com/a/?utm=1#top" and "http://x.com/a" are the same page.
const sameUrl = (u) => String(u).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');

// ---- cache: the Cache API of the Worker's data centre (free, no binding, nothing to create) ----
const CACHE_SECONDS = 3600;
const NEAR_MS = 1500;
// Other sources, sites or another number of results is another answer. They are a part of the key of their own, so no question can be
// written that is kept as an answer of the API.
const cacheKey = (q, { only, sites, notSites, limit = MAX_RESULTS, extracts } = {}) => new Request(`https://search.flisk.si/cache/web/v12?q=${encodeURIComponent(q.toLowerCase())}${only || sites?.length || notSites?.length || limit !== MAX_RESULTS || extracts ? `&for=${encodeURIComponent(JSON.stringify([only, limit, sites, notSites, ...(extracts ? ['extracts'] : [])]))}` : ''}`);

// The API can ask for pages of some sites only, or for none of some (docs/adr/0007). "example.com" is also its subdomains.
export const onSites = (url, sites) => { try { const h = new URL(url).hostname.toLowerCase(); return sites.some((s) => h === s || h.endsWith(`.${s}`)); } catch { return false; } };
async function cacheGet(cache, q, options) {
  try {
    const hit = await cache?.match(cacheKey(q, options));
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}
async function cachePut(cache, q, options, answer, seconds) {
  try {
    await cache?.put(cacheKey(q, options), new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${seconds}` } }));
  } catch {}
}

// Settles when every job is done, or `grace` ms after the first job that brought results, whichever is first. A job still
// running at that point is left out (its result is dropped, its own timeout ends it). Returns one array per job, [] for a late one.
export const SOFT_GRACE_MS = 700;
// Our search engine gets this long before the quick sources may close the answer; a sleeping sandbox wakes in about a second.
export const SEARX_GATE_MS = 3000;
// `gate` is the index of a job that must settle before the grace period may start (our own search engine: it should not be cut
// off because Wikipedia answered first). -1 means no gate.
// `own` is the index of our own index: it answers at once, and one page in it is no reason to stop waiting for the web.
export function gather(jobs, grace, gate = -1, gateMs = 0, own = -1) {
  return new Promise((resolve) => {
    const out = jobs.map(() => []);
    let left = jobs.length;
    let timer = null;
    let closed = false;
    let gateDone = gate < 0;
    const finish = () => { if (!closed) { closed = true; clearTimeout(timer); const done = out.map((r) => r.slice()); done.partial = left > 0; resolve(done); } };
    const arm = () => { if (timer === null && grace >= 0 && gateDone && out.some((r, i) => r.length && i !== own)) timer = setTimeout(finish, grace); };
    if (!left) return finish();
    // The gate stops holding the grace period after gateMs, but its job is NOT replaced: when nothing else has answered, the slow
    // engine is the only answer and the page waits for it (its own timeout ends it). Dropping it left "ljubljana old town walk" with 0 results.
    if (gate >= 0 && gateMs > 0) setTimeout(() => { gateDone = true; arm(); }, gateMs);
    jobs.forEach((job, i) => job.then((rs) => {
      if (closed) return;
      out[i] = rs;
      if (i === gate) gateDone = true;
      arm();
      if (--left === 0) finish();
    }, () => { if (!closed) { if (i === gate) gateDone = true; arm(); if (--left === 0) finish(); } }));
  });
}

// A model code typed with two characters swapped ("3fa" for "F3A") matches nothing, and the page came back empty.
// Only a word mixing letters and digits counts as a code. Returns the other spellings to try, and the question without it.
export function codeRetries(q) {
  const words = q.split(' ');
  const i = words.findIndex((w) => /^(?=.*\p{L})(?=.*\p{N})[\p{L}\p{N}]{3,5}$/u.test(w));
  if (i < 0) return { swapped: [], without: '' };
  const w = words[i].toLowerCase();
  const swapped = [...new Set([...w].slice(1).map((c, j) => w.slice(0, j) + c + w[j] + w.slice(j + 2)))].filter((x) => x !== w);
  const rest = words.filter((_, j) => j !== i).join(' ');
  return { swapped: swapped.slice(0, 2).map((x) => words.map((y, j) => (j === i ? x : y)).join(' ')), without: topicWords(rest).length ? rest : '' };
}
// Retries ask only these, so an empty search stays well inside the Worker's subrequest limit.
const RETRY_SOURCES = ['searxng', 'duckduckgo', 'hackernews'];

// Returns { results: [{ title, url, snippet, source }], shownFor? } or { error }. `shownFor` is set when the question found
// nothing and the results are for other words. `cache` defaults to the data centre's Cache API.
export async function searchWeb(query, given = {}) {
  const options = { ...given, ruled: readRules(given.fetch) }; // read while the sources are asked
  // Asked at the same time, and added last: whether a code was mistyped is decided by what the other sources found.
  const [answer, near] = await Promise.all([withRetries(query, options), nearTo(query, options)]);
  await options.ruled;
  const more = near.filter((r) => !isBlocked(r.url));
  if (!more.length || answer.error === 'upstream_unavailable') return answer;
  const { error, ...rest } = answer;
  return { ...rest, results: withNear(answer.results ?? [], more, (a, b) => sameUrl(a) === sameUrl(b), options.limit ?? MAX_RESULTS) };
}

/** Pages of our own index that say the same in other words (meaning.js), when `near` is the model. Slow or used up, the answer goes without. */
async function nearTo(query, { near = null, db = null, only, cache = globalThis.caches?.default, sites = [], notSites = [], waitUntil = null }) {
  const q = cleanQuery(query);
  if (!near || !db || !q || (only && !only.includes('flisk'))) return [];
  const key = new Request(`https://search.flisk.si/cache/near/v1?q=${encodeURIComponent(q.toLowerCase())}&in=${encodeURIComponent(sites)}&out=${encodeURIComponent(notSites)}`);
  const hit = await cache?.match(key).then((r) => r?.json()).catch(() => null);
  if (hit) return hit;
  const isWanted = (url) => (!sites.length || onSites(url, sites)) && !onSites(url, notSites);
  const looked = (async () => {
    const pages = (await nearPages(db, near, q, { isWanted })).map(({ title, url, snippet }) => ({ title, url, snippet, source: 'flisk' }));
    // Not longer than five minutes: a page can leave at any time.
    await cache?.put(key, Response.json(pages, { headers: { 'cache-control': 'public, max-age=300' } })).catch(() => {});
    return pages;
  })().catch((e) => {
    console.error(`near ${String(e)}`);
    return [];
  });
  // The answer does not wait longer than this. The lookup goes on and is kept, so the same question has it next time.
  waitUntil?.(looked);
  let timer;
  const late = new Promise((done) => { timer = setTimeout(done, NEAR_MS, null); });
  const pages = await Promise.race([looked, late]);
  clearTimeout(timer);
  if (!pages) console.warn('near slow'); // the designed way out, not a fault: Traces reads only errors
  return pages ?? [];
}

async function withRetries(query, options) {
  const first = await searchExact(query, options);
  if (!first.sources || first.results) return first;
  const q = cleanQuery(query);
  const { swapped, without } = codeRetries(q);
  const only = (options.only || RETRY_SOURCES).filter((n) => RETRY_SOURCES.includes(n));
  const retry = (text) => searchExact(text, { ...options, only, cache: null }).then((r) => ({ text, results: r.results || [] }));
  // A swapped spelling counts only when a page names every word of it: that is the evidence the code exists.
  const found = (await Promise.all(swapped.map(retry))).find((t) => t.results.some((r) => covers(t.text, r) === 1))
    || (without ? await retry(without) : null);
  if (!found?.results.length) return first;
  const answer = { results: found.results, shownFor: found.text };
  await cachePut(options.cache === undefined ? globalThis.caches?.default : options.cache, q, options, answer, 300);
  return { ...answer, sources: first.sources };
}

async function searchExact(query, { fetch = globalThis.fetch, only = null, cache = globalThis.caches?.default, searx = null, soft = SOFT_GRACE_MS, limit = MAX_RESULTS, sites = [], notSites = [], strict = false, db = null, extracts = false, ruled = null } = {}) {
  const q = cleanQuery(query);
  if (!q) return { error: 'the search needs words to look for' };
  const asked = { only, sites, notSites, limit, extracts };
  const saved = await cacheGet(cache, q, asked);
  if (saved) await ruled;
  const kept = saved?.results?.filter((r) => !isBlocked(r.url)); // a site can be blocked after the answer was kept
  if (kept?.length) return { ...saved, results: kept, cached: true };
  // searx sleeps on E2B when idle and its first answer after that takes about 1 s longer, so it gets more time.
  const timed = (ms) => (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  const names = (only || Object.keys(SOURCES)).filter((n) => SOURCES[n]);
  // The page used to wait for the slowest source (arXiv or a sleeping searx: 4 to 6 s) even when the fast ones had answered in
  // half a second. Once any source has useful results, the rest get SOFT_GRACE_MS more, then the answer goes out.
  // What each source did, for /api/search?debug=1: how many it returned, how many survived, or why it failed.
  const report = {};
  const gateIdx = searx ? names.indexOf('searxng') : -1;
  const eq = q.replace(/^(.+?)\s+(?:near|nearby|around|close to)\s+(.+)$/i, '$1 $2'); // web engines read "near" as a place of their own (Maricopa for "coffee near Ljubljana")
  const bq = brandQuery(q);
  // The sources that really got an answer. Some return an empty list without asking anyone, so "no error" is not enough.
  const answered = new Set();
  const refused = new Map(); // a source that said no (429, 500). The API (`strict`) says so; the page has always shown it as "nothing found"
  const heard = (tag, get) => async (url, init) => {
    const res = await get(url, init);
    if (res.ok) answered.add(tag);
    else refused.set(tag, res.status);
    return res;
  };
  const isWanted = (url) => (!sites.length || onSites(url, sites)) && !onSites(url, notSites);
  const isLimited = sites.length > 0 || notSites.length > 0;
  const run = (n, text, tag) => SOURCES[n](text, heard(tag, timed(n === 'searxng' ? SEARX_TIMEOUT_MS : TIMEOUT_MS)), searx, cache, { db, isWanted: isLimited ? isWanted : undefined }).then((rs) => {
    // Full search engines (our SearXNG, DuckDuckGo) already rank by relevance: a good result for "pizza in Maribor" need not name both words
    // in its title and snippet. Sources that answer with their closest page (Wikipedia, GitHub...) still must.
    const good = rs.filter((x) => x.url && x.title && isWanted(x.url) && (TRUSTED.has(n) || relevant(q, x))).map((x) => ({ ...x, source: x.byChance ? 'github' : n }));
    report[tag] = strict && !rs.length && refused.has(tag) && !answered.has(tag) ? { error: `answered ${refused.get(tag)}` } : { returned: rs.length, kept: good.length };
    return good;
  }).catch((e) => { report[tag] = { error: String(e?.name || e).slice(0, 60) }; return []; });
  const jobs = names.map((n) => run(n, eq, n));
  // The brand question ("kiro official site") finds nothing new for the ranker: it matches by the brand word, which is already in q.
  for (const n of bq ? names.filter((x) => TRUSTED.has(x) && x !== 'ranker' && x !== 'flisk') : []) jobs.push(run(n, bq, `${n}:brand`));
  const live = await gather(jobs, soft, gateIdx, SEARX_GATE_MS, names.indexOf('flisk'));
  await ruled;
  const seen = new Set();
  // Unlike chat.flisk.si, every source must be on topic here: from Cloudflare, DuckDuckGo often answers nothing, and
  // then arXiv papers matching one word ("roller coaster permutations" for "alpine coaster landgraaf") were all that was left.
  // "how to install bun on windows" must not fall back to HN stories about installing Clojure: a closest-page source has to
  // cover (nearly) every topic word, and a real engine's page at least one of them once the question has 3 or more.
  const many = topicWords(q).length >= 3;
  // Without a general web index the closest pages are all there is, so they need fewer of the words.
  const hasWeb = names.includes('searxng') || names.includes('duckduckgo');
  // The same page from two sources keeps the copy of the more trusted one: SearXNG's kiro.dev used to hide the ranker's.
  // A copy that matches the whole question goes before one marked matchesOnly.
  const merged = live.flat().filter((r) => !isBlocked(r.url)).sort((x, y) => Boolean(x.matchesOnly) - Boolean(y.matchesOnly) || (PRIOR[y.source] || 0) - (PRIOR[x.source] || 0)).filter((r) => (r.byChance ? relevant(q, r) || tokens(r.title).at(-1) === subjectWords(q)[0] : TRUSTED.has(r.source) ? !many || r.words || covers(q, r) > 0 : relevant(q, r) && titled(q, r) && (!CLOSEST_PAGE.has(r.source) || covers(q, r) >= (many ? (hasWeb ? 0.8 : 0.6) : 1)))).filter((r) => {
    const k = sameUrl(r.url);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const ranked = putInOrder(q, merged, hasWeb).slice(0, limit);
  const anyError = Object.values(report).some((r) => r.error);
  // An outage is no source answering at all. One that answers with nothing has still answered.
  if (!ranked.length) {
    return { error: anyError && !answered.size ? 'upstream_unavailable' : `no web results for "${q}"`, sources: report, ...(anyError ? { degraded: true } : {}) };
  }
  const plainResults = ranked.map(({ title, url, snippet, source, matchesOnly, trusted }) => ({ title, url, snippet, source, ...(trusted ? { trusted } : {}), ...(matchesOnly ? { matchesOnly } : {}) }));
  const results = extracts ? await withExtracts(plainResults, timed(EXTRACT_MS)) : plainResults;
  // An answer without a source (slow, or it failed) is kept 5 minutes, not an hour, so the next ask can have the full set.
  const answer = { results, ...(anyError || live.partial ? { degraded: true } : {}) };
  // A page of our own index can leave it at any time, when its owner says so. Then it should not stay in kept answers for long.
  await cachePut(cache, q, asked, answer, answer.degraded || results.some((r) => r.source === 'flisk') ? 300 : CACHE_SECONDS);
  return { ...answer, sources: report };
}

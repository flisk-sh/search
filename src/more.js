// The extra sections on a results page: images (the lead pictures of Wikipedia articles), the library (library.flisk.si), videos (videos.flisk.si)
// and the games catalog (games.flisk.si). Every source is free, needs no key, and fails soft: a slow or broken one just
// leaves its section out, and the page never waits for it longer than MORE_WAIT_MS.

import { isBlocked, readRules } from './gate.js';
import { covers } from './web.js';

export const MORE_WAIT_MS = 2500;
const UA = { 'user-agent': 'flisk-search/1.0 (+https://search.flisk.si)', accept: 'application/json' };
const LIMITS = { images: 8, library: 3, videos: 4, games: 4 };

const httpsUrl = (u, base) => {
  try {
    const x = new URL(u, base);
    return x.protocol === 'https:' ? x.href : '';
  } catch {
    return '';
  }
};
const clip = (s, n) => String(s ?? '').split("<").map((part, i) => (!i ? part : /^[\s\d=-]/.test(part) ? "<" + part : part.slice(part.indexOf(">") + 1))).join("").replace(/\s+/g, ' ').trim().slice(0, n);
const words = (q) => [...new Set(String(q).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])];

const getJson = async (fetch, url) => {
  const r = await fetch(url, { headers: UA });
  return r.ok ? r.json().catch(() => null) : null;
};

// "Kiro Linux" (a video) and "Katie Wilson, mayor of Seattle" matched one word of "kiro amazon install". On a question of
// two or more topic words a side result must hold at least 60% of them in its title and text.
const onTopic = (q) => (x) => covers(q, { title: x.title, snippet: x.text || x.channel || '' }) >= 0.6;

// Only pictures that stand for a Wikipedia article, so somebody has looked at them, and none of the other files of Wikimedia Commons
// (docs/adr/0010). A picture leads to its own page, which names who made it and the licence.
export async function searchImages(q, fetch) {
  const j = await getJson(fetch, `https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=0&gsrlimit=${LIMITS.images * 3}&gsrsearch=${encodeURIComponent(q)}&prop=pageimages%7Cdescription&piprop=thumbnail%7Cname&pithumbsize=320&pilimit=50`);
  return Object.values(j?.query?.pages || {})
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .map((p) => ({ src: httpsUrl(p.thumbnail?.source), href: p.pageimage ? `https://en.wikipedia.org/wiki/File:${encodeURIComponent(p.pageimage)}` : '', title: clip(p.title, 100), text: clip(p.description, 160) }))
    .filter((p) => p.src && p.href)
    .filter(onTopic(q))
    .slice(0, LIMITS.images)
    .map(({ src, href, title }) => ({ src, href, title }));
}

export async function searchLibrary(q, fetch) {
  const j = await getJson(fetch, `https://library.flisk.si/api/search?q=${encodeURIComponent(q)}`);
  return (j?.results || [])
    .map((x) => ({ title: clip(x.title, 100), text: clip(x.description || x.extract, 160), url: httpsUrl(x.url), thumb: httpsUrl(x.thumbnail?.src) }))
    .filter((x) => x.title && x.url)
    .filter(onTopic(q))
    .slice(0, LIMITS.library);
}

export async function searchVideos(q, fetch) {
  const j = await getJson(fetch, `https://videos.flisk.si/api/search?q=${encodeURIComponent(q)}`);
  return (j?.results || [])
    .map((x) => ({ title: clip(x.title, 100), channel: clip(x.channel, 60), thumb: httpsUrl(x.thumbnail), duration: Number(x.duration) || 0, url: httpsUrl(x.watch) || httpsUrl(x.url) }))
    .filter((x) => x.title && x.url)
    .filter(onTopic(q))
    .slice(0, LIMITS.videos);
}

// The catalog is one small JSON file with no search API, so it is filtered here: a game stays when it matches a word of the query.
export async function searchGames(q, fetch) {
  const list = await getJson(fetch, 'https://games.flisk.si/catalog.json');
  const w = words(q);
  if (!Array.isArray(list) || !w.length) return [];
  return list
    .map((g) => {
      const hay = new Set(`${g.title} ${g.category} ${g.description}`.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []);
      const title = String(g.title || '').toLowerCase();
      return { g, score: w.filter((x) => hay.has(x)).length + w.filter((x) => title.includes(x)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ g }) => ({ title: clip(g.title, 80), text: clip(g.description, 120), category: clip(g.category, 40), thumb: httpsUrl(g.thumb, 'https://games.flisk.si/'), url: httpsUrl(g.url) }))
    .filter((g) => g.title && g.url)
    .slice(0, LIMITS.games);
}

const SOURCES = { images: searchImages, library: searchLibrary, videos: searchVideos, games: searchGames };

// { images, library, videos, games }: each an array, empty when its source failed or did not answer in time.
export async function searchMore(q, { fetch = globalThis.fetch, waitMs = MORE_WAIT_MS, only = null } = {}) {
  const out = { images: [], library: [], videos: [], games: [] };
  if (!q) return out;
  const names = Object.keys(SOURCES).filter((n) => !only || only.includes(n));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), waitMs);
  const timed = (url, init) => fetch(url, { ...init, signal: ctl.signal });
  try {
    const ruled = readRules(fetch);
    await Promise.all(names.map(async (n) => { out[n] = await SOURCES[n](q, timed).catch(() => []); }));
    await ruled;
    for (const n of names) out[n] = out[n].filter((x) => !isBlocked(x.url ?? x.href));
  } finally {
    clearTimeout(timer);
  }
  return out;
}

/** The sites that the pictures of the videos come from. The page allows these and no others: which ones they are is up to videos.flisk.si. */
export const videoImageHosts = (videos = []) => {
  const hosts = new Set(videos.filter((v) => v.thumb).map((v) => new URL(v.thumb).host).filter((h) => /^[a-z0-9.-]+$/.test(h)));
  if (hosts.has('archive.org')) hosts.add('*.archive.org'); // it sends the browser on to one of its machines
  return [...hosts].map((h) => `https://${h}`);
};

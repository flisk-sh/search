// The extra sections on a results page: images (Wikimedia Commons), the library (library.flisk.si), videos (videos.flisk.si)
// and the games catalog (games.flisk.si). Every source is free, needs no key, and fails soft: a slow or broken one just
// leaves its section out, and the page never waits for it longer than MORE_WAIT_MS.

export const MORE_WAIT_MS = 2500;
const UA = { 'user-agent': 'flisk-search/1.0 (+https://search.flisk.si)', accept: 'application/json' };
const LIMITS = { images: 8, library: 3, videos: 4, games: 4, tools: 4 };

const httpsUrl = (u, base) => {
  try {
    const x = new URL(u, base);
    return x.protocol === 'https:' ? x.href : '';
  } catch {
    return '';
  }
};
const clip = (s, n) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const words = (q) => [...new Set(String(q).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])];

const getJson = async (fetch, url) => {
  const r = await fetch(url, { headers: UA });
  return r.ok ? r.json().catch(() => null) : null;
};

export async function searchImages(q, fetch) {
  const j = await getJson(fetch, `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=${LIMITS.images * 2}&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=320`);
  return Object.values(j?.query?.pages || {})
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .map((p) => ({ info: p.imageinfo?.[0], title: p.title }))
    .filter((p) => /^image\/(jpeg|png|webp|gif)$/.test(p.info?.mime || ''))
    .map((p) => ({ src: httpsUrl(p.info.thumburl), href: httpsUrl(p.info.descriptionurl), title: clip(String(p.title).replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '), 100) }))
    .filter((p) => p.src && p.href)
    .slice(0, LIMITS.images);
}

export async function searchLibrary(q, fetch) {
  const j = await getJson(fetch, `https://library.flisk.si/api/search?q=${encodeURIComponent(q)}`);
  return (j?.results || [])
    .map((x) => ({ title: clip(x.title, 100), text: clip(x.description || x.extract, 160), url: httpsUrl(x.url), thumb: httpsUrl(x.thumbnail?.src) }))
    .filter((x) => x.title && x.url)
    .slice(0, LIMITS.library);
}

export async function searchVideos(q, fetch) {
  const j = await getJson(fetch, `https://videos.flisk.si/api/search?q=${encodeURIComponent(q)}`);
  return (j?.results || [])
    .map((x) => ({ title: clip(x.title, 100), channel: clip(x.channel, 60), thumb: httpsUrl(x.thumbnail), duration: Number(x.duration) || 0, url: httpsUrl(x.watch) || httpsUrl(x.url) }))
    .filter((x) => x.title && x.url)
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

export async function searchTools(q, fetch) {
  const j = await getJson(fetch, `https://tools.flisk.si/api/tools?q=${encodeURIComponent(q)}`);
  return (j?.items || [])
    .map((x) => ({ title: clip(x.name, 80), text: clip(x.tagline || x.description, 140), category: clip(x.category, 40), url: httpsUrl(x.url) || httpsUrl(`https://tools.flisk.si/?q=${encodeURIComponent(x.name || '')}`) }))
    .filter((x) => x.title && x.url)
    .slice(0, LIMITS.tools);
}

const SOURCES = { images: searchImages, library: searchLibrary, videos: searchVideos, games: searchGames, tools: searchTools };

// { images, library, videos, games }: each an array, empty when its source failed or did not answer in time.
export async function searchMore(q, { fetch = globalThis.fetch, waitMs = MORE_WAIT_MS, only = null } = {}) {
  const out = { images: [], library: [], videos: [], games: [], tools: [] };
  if (!q) return out;
  const names = Object.keys(SOURCES).filter((n) => !only || only.includes(n));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), waitMs);
  const timed = (url, init) => fetch(url, { ...init, signal: ctl.signal });
  try {
    await Promise.all(names.map(async (n) => { out[n] = await SOURCES[n](q, timed).catch(() => []); }));
  } finally {
    clearTimeout(timer);
  }
  return out;
}

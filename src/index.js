// search.flisk.si: search the web and the map in one box.
//   GET /                 home, or all results with ?q=; /places, /web, /images, /library, /videos, /games?q= for one kind
//   GET /zh/              the same page in Chinese; /?lang=zh still works and names /zh/ as its address
//   GET /embed            the mini search bar that maps.flisk.si puts on its map (framed only by MAPS_ORIGIN)
//   GET /api/search       { q, web, places }       web + places
//   GET /api/places       { q, places }            places only (fast, for typing)
//   GET /api/reverse      { place }                what is at ?lat=&lon=
//   GET /api/overview     Server-Sent Events: the AI overview (steps, sources, streamed text) for ?q=
//   POST /mcp             read-only MCP server (JSON-RPC 2.0): search_web, search_places, reverse_geocode, place_details
//   GET /api/count        {"made": N}: the number of MCP tool calls so far (src/counter.js), read by GEL's endowment check
//   GET /api/index?probe=1  for some fixed questions, the pages of our own index that mean about the same, and how alike they are (src/meaning.js)
//   GET /api/index        { sites, pages: { in, waiting, out }, byMeaning }: how big our own index is (src/pages.js); asking keeps its reader going
//   GET /icon-512.png     the product icon (also /icon.svg and /favicon.ico)
//   GET /opensearch.xml   the OpenSearch descriptor: a browser can add the site as its default search engine
//   GET /api/details      { website, phone, hours, photos, ... }  for the place card (?osm=W1&name=&town=&lat=&lon=)
//   /v1/...               the API, with a key (src/v1.js), described at GET /openapi.json; GET /llms.txt names it for models
//   GET /console          the cabinet: try it, keys, use (src/cabinet.js), with /auth/... and /api/console/... behind it
//   /fs1/check, /service/..., /person-data   other Flisk services, with a signed token (src/services.js)
//   GET /bot              what the robot that reads pages for the API and for our own index does, for the owners of sites
// Searching here needs no account and nothing about it is kept: free public sources, answers cached in the Cache API. Stored are the count
// of MCP tool calls, how much of its share of the free AI the site used today (src/share.js), for the API hashes of keys with a count
// of calls a day (src/keys.js), and the text of the public pages in our own index (src/pages.js, filled by src/reader.js).
import { searchWeb, cleanQuery, searxFrom } from './web.js';
import { searchMore, videoImageHosts } from './more.js';
import { searchPlaces, reversePlace, coord, tileFor } from './places.js';
import { homePage, resultsPage, embedPage, botPage, TAB_KEYS } from './page.js';
import { pickLang, homePath, LANGS } from './i18n.js';
import { MAIN_CITY } from './main-city.js';
import { placeDetails } from './details.js';
import { overviewResponse } from './overview.js';
import { handleMcp } from './mcp.js';
import { searchProduct } from './mcp-tools.js';
import { ICON_SVG, FAVICON_ICO_BASE64, TOUCH_PNG_BASE64 } from './icon.js';
import { ICON_512_PNG_BASE64 } from './icon-512.js';
import { openSearchXml, OPENSEARCH_TYPE } from './opensearch.js';
import { guard } from './guard.js';
import { addCall, CallCounter, totalCalls } from './counter.js';
import { AiShare, sharedAI } from './share.js';
import { probe } from './meaning.js';
import { cabinetCall, cabinetPage, hasSession, isCabinetCall, isCabinetPage } from './cabinet.js';
import { handleApi, isApi } from './v1.js';
import { llmsText, openapi } from './openapi.js';
import { BOT } from './robots.js';
import { indexSize } from './pages.js';
import { Reader, startReader } from './reader.js';
import { handleService, isService } from './services.js';
import { traced } from '../web/kit/server/trace.js';

export { AiShare, CallCounter, Reader };

const origins = (env) => ({
  self: String(env.PUBLIC_ORIGIN || 'https://search.flisk.si').replace(/\/+$/, ''),
  maps: String(env.MAPS_ORIGIN || 'https://maps.flisk.si').replace(/\/+$/, ''),
  chat: String(env.CHAT_ORIGIN || 'https://chat.flisk.si').replace(/\/+$/, ''),
});

// The page of Inference that listens when somebody presses the microphone (flisk-sh/flisk-inference ADR 0010).
const VOICE = 'https://inference.flisk.si';

// Pages may be framed only by the Flisk analytics dashboard; /embed overrides this with maps.flisk.si.
// `images`: more sites that the pictures of this page come from.
export const csp = ({ framedBy = 'https://analytics.flisk.si', images = [] } = {}) =>
  [
    "default-src 'none'",
    "style-src 'unsafe-inline' https://flisk.si",
    // Flisk Sans: its stylesheet comes from flisk.si, its font files from GitHub. flisk.si also serves the bar's fonts.
    'font-src https://raw.githubusercontent.com https://flisk.si',
    "script-src 'self' 'unsafe-inline' https://flisk.si https://flisk.sh",
    `img-src 'self' data: https://flisk.si https://icons.duckduckgo.com https://tile.openstreetmap.org https://upload.wikimedia.org https://thumb.wikimedia.org https://games.flisk.si https://videos.flisk.si https://library.flisk.si${images.map((x) => ` ${x}`).join('')}`,
    "connect-src 'self' https://analytics.flisk.si https://flisk.sh",
    `frame-src ${VOICE}`, // the microphone (public/voice-mic.js)
    "form-action 'self'",
    `frame-ancestors ${framedBy}`,
    "base-uri 'none'",
  ].join('; ');

const BASE_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' };

// A page depends on the visitor (language, country), so only their own browser may keep it: "private".
export const html = (body, { status = 200, framedBy, images, cacheSeconds = 0 } = {}) =>
  new Response(body, {
    status,
    headers: { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp({ framedBy, images }), 'permissions-policy': `microphone=(self "${VOICE}")`, 'cache-control': cacheSeconds ? `private, max-age=${cacheSeconds}` : 'no-store', vary: 'Accept-Language, Cookie' },
  });

// Public data and no cookies, so any page may read it.
export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': status === 200 ? 'public, max-age=300' : 'no-store' } });

const near = (url) => ({ lat: coord(url.searchParams.get('lat'), 90), lon: coord(url.searchParams.get('lon'), 180) });

export const PLACES_WAIT_MS = 4000;
async function both(q, url, deps) {
  const { lat, lon } = near(url);
  // Photon, when it is slow or failing, takes up to 4 s plus Nominatim's one-a-second retries, and the page used to wait for all of it
  // even when the web results were in at once. Places get PLACES_WAIT_MS; past that the page shows the web results alone.
  // 2 s was too short for a first-time lookup: the page came back with no places and "0 results". 4 s covers it, and a page
  // that still ran out of time says so (slow) instead of claiming nothing was found.
  let timedOut = false;
  const slow = new Promise((resolve) => setTimeout(() => { timedOut = true; resolve([]); }, deps.placesWaitMs ?? PLACES_WAIT_MS));
  let sources = null;
  let webError = '';
  let shownFor = '';
  let degraded = false;
  let placesFailed = false;
  const emptyMore = { images: [], library: [], videos: [], games: [] };
  const [web, places, more] = await Promise.all([
    searchWeb(q, deps).then((r) => {
      sources = r.sources || null;
      webError = r.error || '';
      shownFor = r.shownFor || '';
      degraded = Boolean(r.degraded);
      return r.results || [];
    }),
    Promise.race([searchPlaces(q, { lat, lon, ...deps }).catch(() => { placesFailed = true; return []; }), slow]),
    searchMore(q, { fetch: deps.fetch }).catch(() => emptyMore)
  ]);
  return { web, webError, degraded, places, placesFailed, more, slow: timedOut && !places.length, sources, shownFor };
}

/** Addresses these pages had before. A redirect keeps the rest of the query. */
function movedTo(url) {
  const { pathname } = url;
  const page = { '/console/keys': '/keys', '/console/use': '/usage' }[pathname.replace(/\/$/, '')];
  if (page) return `${page}${url.search}`;
  if ((pathname !== '/' && pathname !== '/zh/') || !url.searchParams.has('tab')) return null;
  const params = new URLSearchParams(url.search);
  const tab = params.get('tab');
  params.delete('tab');
  if (pathname === '/zh/') params.set('lang', 'zh');
  const rest = params.toString();
  return `${TAB_KEYS.includes(tab) && cleanQuery(params.get('q')) ? `/${tab}` : '/'}${rest ? `?${rest}` : ''}`;
}

export async function handle(request, env = {}, deps = {}) {
  // Other Flisk services: a signed token decides, and they share one address, so no limit for each address.
  if (isService(new URL(request.url).pathname)) return handleService(request, env, deps);
  // Bots, floods and the AI-overview route are settled before any source is called (see src/guard.js).
  const refused = await guard(request, env);
  if (refused) return refused;
  deps = { searx: searxFrom(env), db: env.DB, near: env.MEANING === 'on' && env.DB && env.AI ? sharedAI(env, { waitUntil: deps.waitUntil }) : null, ...deps };
  const url = new URL(request.url);
  const o = origins(env);
  if (url.pathname === '/mcp') {
    // GEL's own checks (user agent "gel-...") are not someone using a tool.
    const counts = env.COUNTER && deps.waitUntil && !request.headers.get('user-agent')?.startsWith('gel-');
    return handleMcp(request, searchProduct, { ...deps, onCall: counts ? (tool) => deps.waitUntil(addCall(env.COUNTER, tool)) : undefined });
  }
  if (isApi(url.pathname)) return handleApi(request, env, deps);
  if (isCabinetCall(url.pathname)) return cabinetCall(request, env, deps);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  if (isCabinetPage(url.pathname)) return cabinetPage(request, env);
  const moved = movedTo(url);
  if (moved) return new Response(null, { status: 301, headers: { ...BASE_HEADERS, location: moved } });
  const q = cleanQuery(url.searchParams.get('q'));
  const tab = url.pathname.slice(1);
  if (TAB_KEYS.includes(tab) && !q) return new Response(null, { status: 302, headers: { ...BASE_HEADERS, location: '/' } });
  switch (TAB_KEYS.includes(tab) ? '/' : url.pathname) {
    case '/zh': // a relative Location, so it stays on this host in local runs too
      return new Response(null, { status: 301, headers: { ...BASE_HEADERS, location: `/zh/${url.search}` } });
    case '/':
    case '/zh/': {
      const langParam = url.pathname === '/zh/' ? 'zh' : url.searchParams.get('lang') || '';
      const lang = pickLang(request.headers.get('accept-language'), langParam, request.headers.get('cookie'));
      const explicit = LANGS.includes(langParam.toLowerCase().slice(0, 2));
      const isIn = hasSession(request);
      if (!q) return html(homePage({ ...o, lang, explicit, isIn, city: MAIN_CITY[request.cf?.country] || '' }), { cacheSeconds: 300 });
      const { web, webError, places, more, slow, shownFor } = await both(q, url, deps);
      const tile = places[0] ? tileFor(places[0].lat, places[0].lon, 15) : null;
      return html(resultsPage({ q, tab: tab || 'all', web, webError, places, more, slow, shownFor, tile, lang, explicit, isIn, ...o }), { images: videoImageHosts(more.videos) });
    }
    case '/embed':
      return html(embedPage({ q, ...o, lang: url.searchParams.get('lang') ? pickLang('', url.searchParams.get('lang')) : '' }), { framedBy: o.maps, cacheSeconds: q ? 0 : 300 });
    case '/api/search':
      if (!q) return json({ error: 'add ?q=' }, 400);
      {
        const { web, webError, degraded, places, placesFailed, more, sources, shownFor } = await both(q, url, deps);
        // The places lookup does not depend on the web sources: what it found still goes out with the outage.
        if (webError === 'upstream_unavailable') return json({ q, error: 'upstream_unavailable', web, places, ...more, sources }, 503);
        return json({ q, ...(shownFor ? { shownFor } : {}), web, places, ...more, ...(degraded || placesFailed ? { degraded: true } : {}), ...(url.searchParams.get('debug') ? { sources } : {}) });
      }
    case '/api/count': {
      const made = env.COUNTER ? await totalCalls(env.COUNTER) : undefined;
      return made === undefined ? json({ error: 'Count unavailable' }, 503) : json({ made });
    }
    case '/api/index': {
      if (!env.DB) return json({ error: 'The index is not ready' }, 503);
      // Kept five minutes: counting reads every page, and D1's free reads of a day are shared with the keys of the API.
      const cache = deps.cache === undefined ? globalThis.caches?.default : deps.cache;
      const isProbe = url.searchParams.get('probe') === '1';
      const kept = new Request(`https://search.flisk.si/cache/index/v2${isProbe ? '/probe' : ''}`);
      const hit = await cache?.match(kept).catch(() => null);
      if (hit) return json(await hit.json());
      if (isProbe) {
        // Fixed questions, so nobody can spend the site's share of the free model with this address.
        if (!env.AI) return json({ error: 'There is no model here' }, 503);
        try {
          const probes = await probe(env.DB, sharedAI(env, { waitUntil: deps.waitUntil }));
          const keep = probes.some((p) => p.near.length) ? 3600 : 300; // no page has its numbers yet: look again soon
          await cache?.put(kept, Response.json({ probes }, { headers: { 'cache-control': `public, max-age=${keep}` } })).catch(() => {});
          return json({ probes });
        } catch (e) { console.error('probe', e instanceof Error ? e.message : e); return json({ error: 'The model did not answer' }, 503); }
      }
      // The deploy asks for this address, and that starts the reader the first time. A reader that does not answer, as past the day's
      // limit of Durable Objects, must not take the size of the index with it: the next question asks it again.
      if (env.READER) await startReader(env.READER).catch((e) => console.error('reader start', e instanceof Error ? e.message : e));
      const size = await indexSize(env.DB);
      await cache?.put(kept, Response.json(size, { headers: { 'cache-control': 'public, max-age=300' } })).catch(() => {});
      return json(size);
    }
    case '/api/places': {
      if (!q) return json({ error: 'add ?q=' }, 400);
      const asked = url.searchParams.get('debug') ? [] : null;
      const places = await searchPlaces(q, { ...near(url), ...deps, asked });
      return json({ q, places, ...(asked ? { asked } : {}) });
    }
    case '/api/reverse': {
      const { lat, lon } = near(url);
      if (lat == null || lon == null) return json({ error: 'add ?lat=&lon=' }, 400);
      return json({ place: await reversePlace(lat, lon, deps) });
    }
    case '/api/overview':
      return overviewResponse(q, env, { ...deps, cachedOnly: url.searchParams.get('cached') === '1' });
    case '/api/details': {
      const osm = String(url.searchParams.get('osm') || '');
      const name = cleanQuery(url.searchParams.get('name')).slice(0, 120);
      if (!/^[NWR]\d{1,12}$/.test(osm) && !name) return json({ error: 'add ?osm= or ?name=' }, 400);
      const { lat, lon } = near(url);
      const town = cleanQuery(url.searchParams.get('town')).slice(0, 80);
      const r = json(await placeDetails({ osm: /^[NWR]\d{1,12}$/.test(osm) ? osm : '', name, town, lat, lon }, deps));
      r.headers.set('cache-control', 'public, max-age=3600');
      return r;
    }
    case '/icon-512.png':
    case '/favicon.ico': // the PNG: browsers and the Claude directory read PNG data at this path
      return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(ICON_512_PNG_BASE64), (c) => c.charCodeAt(0)), { headers: { ...BASE_HEADERS, 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
    case '/icon-16.png': // the search engine's icon in Dia, Chrome and Edge (they take only 16x16): the 16x16 PNG inside the delivered favicon.ico
      return new Response(request.method === 'HEAD' ? null : icoImage(FAVICON_ICO_BASE64, 16), { headers: { ...BASE_HEADERS, 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
    case '/apple-touch-icon.png': // the phone icon
      return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(TOUCH_PNG_BASE64), (c) => c.charCodeAt(0)), { headers: { ...BASE_HEADERS, 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
    case '/opensearch.xml': // browsers read it to add search.flisk.si as a search engine (Dia, Chrome, Edge, Firefox)
      return new Response(request.method === 'HEAD' ? null : openSearchXml(o.self), { headers: { ...BASE_HEADERS, 'content-type': OPENSEARCH_TYPE, 'cache-control': 'public, max-age=86400' } });
    case '/icon.svg':
      return new Response(request.method === 'HEAD' ? null : ICON_SVG, { headers: { ...BASE_HEADERS, 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    case '/openapi.json':
      return json(openapi(o.self));
    case '/llms.txt':
      return new Response(llmsText(o.self), { headers: { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    case '/bot':
      return html(botPage(BOT), { cacheSeconds: 3600 });
    case '/robots.txt':
      // Only the home page is for indexing: /?q= pages, the JSON API, the embed and the MCP server are not. The named
      // agents are the crawlers that flooded the free plan (Dec 2026) and that guard.js refuses by user agent anyway.
      return new Response(
        [
          'User-agent: *',
          'Allow: /$',
          ...LANGS.slice(1).map((l) => `Allow: /?lang=${l}$`), // the home page in each language
          `Allow: ${homePath('zh')}$`,
          'Disallow: /*?',
          'Disallow: /api/',
          'Disallow: /embed',
          'Disallow: /mcp',
          'Disallow: /v1/',
          'Disallow: /console',
          '',
          ...['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'CCBot', 'Bytespider', 'Amazonbot', 'PerplexityBot', 'Applebot-Extended', 'meta-externalagent', 'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'PetalBot'].flatMap((a) => [`User-agent: ${a}`, 'Disallow: /', '']),
        ].join('\n'),
        { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } },
      );
    default:
      return new Response('Not found', { status: 404, headers: { ...BASE_HEADERS, 'content-type': 'text/plain' } });
  }
}

/** One size from an .ico file. Its place is read from the file, because it moves when the icon changes. */
function icoImage(base64, size) {
  const ico = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), view = new DataView(ico.buffer);
  for (let at = 6; at < 6 + 16 * view.getUint16(4, true); at += 16) {
    if (ico[at] === size) return ico.slice(view.getUint32(at + 12, true), view.getUint32(at + 12, true) + view.getUint32(at + 8, true));
  }
  throw new Error(`no ${size} px image in the icon`);
}

// Errors, slow answers and refusals go to Flisk Traces, and so do errors of our pages in a browser (flisk-sh/gel ADR 0098).
export default { fetch: traced((request, env, ctx) => handle(request, env, { waitUntil: (p) => ctx?.waitUntil?.(p) }), { browser: true }) };

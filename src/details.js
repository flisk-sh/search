// Place details for the card on maps.flisk.si: website, phone, opening hours, a description and photos.
// All free, no keys. OpenStreetMap often has the place but not its website or phone, so the details are pieced together:
//   1. OpenStreetMap tags (Nominatim lookup): website, phone, email, opening_hours, wikidata, image.
//   2. No website in OSM: the web result whose address matches the place's name ("SnowWorld" -> snowworld.com).
//   3. The website itself: most business sites carry schema.org JSON-LD (telephone, openingHours, image) and og:image.
//   4. Wikidata (photo P18, website P856, phone P1329) and the Wikipedia summary; Wikimedia Commons photos taken nearby.
// Everything is kept a day in the Cache API: one card costs these free services one visit a day.
import { isBlocked, readRules } from './gate.js';
import { searchWeb } from './web.js';

const UA = { 'user-agent': 'flisk-search/1.0 (+https://search.flisk.si)' };
const TIMEOUT_MS = 5000;
const MAX_PAGE_BYTES = 600_000;
const MAX_PHOTOS = 8;

const clip = (s, n) => String(s ?? '').split("<").map((part, i) => (!i ? part : /^[\s\d=-]/.test(part) ? "<" + part : ' ' + part.slice(part.indexOf(">") + 1))).join("").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const squash = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

// Only http(s) links ever reach the page.
export const safeUrl = (u, base) => {
  if (!String(u ?? '').trim()) return ''; // an empty address would otherwise resolve to the page itself
  try {
    const x = new URL(String(u ?? '').trim(), base);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
};
const withScheme = (u) => (u && !/^[a-z]+:/i.test(u) ? `https://${u}` : u);
const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
// A phone number as people dial it: digits, spaces, +, -, (), / and dots only.
export const cleanPhone = (p) => {
  const s = String(p ?? '').split(/[;,]/)[0].replace(/^tel:/i, '').trim();
  return /^[+\d][\d\s().\/-]{5,24}$/.test(s) ? s.replace(/\s+/g, ' ') : '';
};

async function getJson(fetch, url) {
  try {
    const r = await fetch(url, { headers: { ...UA, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

// ---- 1. OpenStreetMap tags ----
export async function osmTags(osm, fetch) {
  if (!/^[NWR]\d{1,12}$/.test(String(osm))) return {};
  const j = await getJson(fetch, `https://nominatim.openstreetmap.org/lookup?format=json&extratags=1&namedetails=0&osm_ids=${osm}`);
  return j?.[0]?.extratags || {};
}

// ---- 2. the official website from the web results ----
const NOT_OFFICIAL = /(^|\.)(wikipedia|wikimedia|wikidata|tripadvisor|booking|expedia|yelp|facebook|instagram|twitter|x|youtube|tiktok|linkedin|google|bing|duckduckgo|openstreetmap|foursquare|skiresort|bergfex|dutch-guide|github|stackoverflow|reddit|ycombinator|arxiv)\.[a-z.]+$/;
// The result whose host carries the place's name: "SnowWorld Rucphen-Breda" -> snowworld.com, not dutch-guide.com.
export function officialSite(name, results) {
  const words = fold(name).match(/[\p{L}\p{N}]{3,}/gu) || [];
  const keys = [...new Set([squash(name), squash(words.slice(0, 2).join('')), ...words.filter((w) => w.length >= 5)])].filter((k) => k.length >= 4);
  for (const r of results || []) {
    const host = hostOf(r.url);
    if (!host || NOT_OFFICIAL.test(host)) continue;
    const label = squash(host.split('.').slice(0, -1).join(''));
    if (keys.some((k) => label.includes(k) || (label.length >= 5 && k.includes(label)))) return safeUrl(`${new URL(r.url).origin}/`);
  }
  return '';
}

// ---- 3. what the website says about itself ----
const TYPES = /(LocalBusiness|Organization|Place|Store|Restaurant|Hotel|Museum|SportsActivityLocation|SkiResort|TouristAttraction|AmusementPark|EntertainmentBusiness|FoodEstablishment|LodgingBusiness|CivicStructure|Corporation)/;
const DAYS = { monday: 'Mo', tuesday: 'Tu', wednesday: 'We', thursday: 'Th', friday: 'Fr', saturday: 'Sa', sunday: 'Su' };
const day = (d) => DAYS[String(d).replace(/^https?:\/\/schema\.org\//, '').toLowerCase()] || '';
function hoursFromSpec(spec) {
  const out = [];
  for (const s of [].concat(spec || [])) {
    const days = [].concat(s?.dayOfWeek || []).map(day).filter(Boolean);
    if (!days.length || !s.opens) continue;
    out.push(`${days.length > 2 ? `${days[0]}-${days.at(-1)}` : days.join(',')} ${String(s.opens).slice(0, 5)}-${String(s.closes || '').slice(0, 5)}`);
  }
  return out.join('; ');
}
const firstImage = (img) => {
  const x = Array.isArray(img) ? img[0] : img;
  return typeof x === 'string' ? x : x?.url || x?.contentUrl || '';
};

export function readSite(html, base) {
  const out = { phone: '', hours: '', image: '', images: [], description: '', email: '' };
  const nodes = [];
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)) {
    try {
      const j = JSON.parse(m[1].trim());
      const walk = (x) => {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) return x.forEach(walk);
        if (x['@graph']) walk(x['@graph']);
        if (TYPES.test([].concat(x['@type'] || []).join(' '))) nodes.push(x);
      };
      walk(j);
    } catch {}
  }
  for (const n of nodes) {
    out.phone ||= cleanPhone(n.telephone);
    out.email ||= /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(String(n.email || '').replace(/^mailto:/i, '')) ? String(n.email).replace(/^mailto:/i, '') : '';
    out.hours ||= clip([].concat(n.openingHours || []).join('; '), 300) || hoursFromSpec(n.openingHoursSpecification);
    out.image ||= safeUrl(firstImage(n.image), base);
    out.description ||= clip(n.description, 400);
  }
  const meta = (p) => new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${p}["']`, 'i').exec(html);
  const og = meta('og:image');
  out.image ||= safeUrl(og?.[1] || og?.[2], base);
  const desc = meta('og:description') || meta('description');
  out.description ||= clip(desc?.[1] || desc?.[2], 400);
  // More photos: big pictures on the page itself, not logos, icons, flags or tracking pixels.
  for (const m of String(html).matchAll(/<img\b[^>]*?\s(?:data-src|src)=["']([^"']+\.(?:jpe?g|webp|png)(?:\?[^"']*)?)["'][^>]*>/gi)) {
    if (out.images.length >= 4) break;
    const tag = m[0];
    const w = Number(/\swidth=["']?(\d+)/i.exec(tag)?.[1] || 0);
    if (/logo|icon|sprite|avatar|flag|badge|pixel|spacer|payment|banner-ad/i.test(m[1]) || (w && w < 300)) continue;
    const u = safeUrl(m[1].replace(/&amp;/g, '&'), base);
    if (u && u !== out.image && !out.images.includes(u)) out.images.push(u);
  }
  const tel = /href=["']tel:([^"']+)["']/i.exec(html);
  out.phone ||= cleanPhone(decodeURIComponent(tel?.[1] || ''));
  return out;
}

async function fetchSite(url, fetch) {
  try {
    const r = await fetch(url, { headers: { ...UA, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return null;
    const reader = r.body.getReader();
    const chunks = [];
    let n = 0;
    while (n < MAX_PAGE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      n += value.length;
    }
    reader.cancel().catch(() => {});
    const all = new Uint8Array(n);
    let at = 0;
    for (const c of chunks) {
      all.set(c.subarray(0, Math.min(c.length, n - at)), at);
      at += c.length;
    }
    return readSite(new TextDecoder().decode(all), r.url || url);
  } catch {
    return null;
  }
}

// ---- 4. Wikidata, Wikipedia, Commons ----
const commonsThumb = (file, w = 480) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(String(file).replace(/ /g, '_'))}?width=${w}`;
const commonsPage = (file) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(String(file).replace(/ /g, '_'))}`;

async function wikidata(q, fetch) {
  if (!/^Q\d{1,12}$/.test(String(q))) return {};
  const j = await getJson(fetch, `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|sitelinks&ids=${q}`);
  const e = j?.entities?.[q];
  const val = (p) => e?.claims?.[p]?.[0]?.mainsnak?.datavalue?.value;
  return { image: val('P18') || '', website: val('P856') || '', phone: val('P1329') || '', enwiki: e?.sitelinks?.enwiki?.title || '' };
}

async function wikipediaSummary(title, fetch) {
  if (!title) return null;
  const [lang, t] = String(title).includes(':') && /^[a-z]{2,3}:/.test(title) ? title.split(/:(.+)/) : ['en', title];
  const j = await getJson(fetch, `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(t).replace(/ /g, '_'))}`);
  if (!j?.extract) return null;
  return { text: clip(j.extract, 500), url: safeUrl(j.content_urls?.desktop?.page), image: safeUrl(j.thumbnail?.source) };
}

async function commonsNear(lat, lon, fetch) {
  if (lat == null || lon == null) return [];
  const j = await getJson(fetch, `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=geosearch&ggscoord=${lat}%7C${lon}&ggsradius=150&ggsnamespace=6&ggslimit=8&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=480`);
  return Object.values(j?.query?.pages || {})
    .filter((p) => /^image\/(jpeg|png|webp)$/.test(p.imageinfo?.[0]?.mime || ''))
    .map((p) => ({ src: safeUrl(p.imageinfo[0].thumburl), href: safeUrl(p.imageinfo[0].descriptionurl), credit: 'Wikimedia Commons' }))
    .filter((p) => p.src);
}

const hoursLines = (h) => clip(h, 400).split(/\s*;\s*/).filter(Boolean).slice(0, 8);

export async function placeDetails({ osm = '', name = '', town = '', lat = null, lon = null }, { fetch = globalThis.fetch, cache = globalThis.caches?.default, searx = null, db = null } = {}) {
  const key = new Request(`https://search.flisk.si/cache/details/v2?osm=${encodeURIComponent(osm)}&n=${encodeURIComponent(squash(name))}&t=${encodeURIComponent(squash(town))}&ll=${lat?.toFixed?.(3)},${lon?.toFixed?.(3)}`);
  try {
    const hit = await cache?.match(key);
    const kept = await hit?.json();
    if (kept) await readRules(fetch);
    if (kept && !isBlocked(kept.website)) return kept;
  } catch {}

  const [tags, near] = await Promise.all([osmTags(osm, fetch), commonsNear(lat, lon, fetch)]);
  const wd = await wikidata(tags.wikidata, fetch);
  let website = safeUrl(withScheme(tags.website || tags['contact:website'] || tags.url || wd.website));
  let websiteFrom = website ? 'OpenStreetMap' : '';
  if (!website && name) {
    const web = await searchWeb(`${name} ${town}`.trim(), { fetch, cache, searx, db }).catch(() => ({}));
    website = officialSite(name, web.results);
    if (website) websiteFrom = 'web';
  }
  const [site, wiki] = await Promise.all([website ? fetchSite(website, fetch) : null, wikipediaSummary(tags.wikipedia || wd.enwiki, fetch)]);

  const photos = [];
  const add = (src, href, credit) => {
    const s = safeUrl(src);
    if (s && !photos.some((p) => p.src === s)) photos.push({ src: s, href: safeUrl(href) || s, credit });
  };
  if (wd.image) add(commonsThumb(wd.image), commonsPage(wd.image), 'Wikimedia Commons');
  if (tags.image && /^https:\/\//.test(tags.image)) add(tags.image, tags.image, 'OpenStreetMap');
  if (site?.image) add(site.image, website, hostOf(website));
  for (const img of site?.images || []) add(img, website, hostOf(website));
  if (wiki?.image) add(wiki.image, wiki.url, 'Wikipedia');
  for (const p of near) add(p.src, p.href, p.credit);

  const details = {
    website,
    websiteFrom,
    phone: cleanPhone(tags.phone || tags['contact:phone'] || wd.phone) || site?.phone || '',
    email: String(tags.email || tags['contact:email'] || site?.email || '').slice(0, 120),
    hours: hoursLines(tags.opening_hours || site?.hours || ''),
    description: wiki?.text || site?.description || '',
    descriptionFrom: wiki?.text ? { name: 'Wikipedia', url: wiki.url } : site?.description ? { name: hostOf(website), url: website } : null,
    wheelchair: ['yes', 'no', 'limited'].includes(tags.wheelchair) ? tags.wheelchair : '',
    // The place's own address tags beat the geocoder's guess (which can be a nearby route, see places.js).
    address: tags['addr:street'] ? clip([[tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' '), [tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(' ')].filter(Boolean).join(', '), 200) : '',
    photos: photos.slice(0, MAX_PHOTOS),
  };
  try {
    await cache?.put(key, new Response(JSON.stringify(details), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=86400' } }));
  } catch {}
  return details;
}

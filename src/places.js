// Places for search.flisk.si and maps.flisk.si: Photon (photon.komoot.io), the free OpenStreetMap geocoder.
// No key, no account. Answers are kept for a day in the Cache API so a repeated search costs Photon nothing.

export const MAX_PLACES = 6;
const PHOTON = 'https://photon.komoot.io';
const UA = { 'user-agent': 'flisk-search/1.0 (+https://search.flisk.si)', accept: 'application/json' };
const TIMEOUT_MS = 4000;
const CACHE_SECONDS = 86400;

const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// A coordinate the page can trust: a finite number in range, rounded to about 1 m.
export const coord = (v, max) => {
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= max && String(v ?? '').trim() !== '' ? Math.round(n * 1e5) / 1e5 : null;
};

// "cafe" -> "Cafe", "fast_food" -> "Fast food". Photon's osm_value is the kind of place.
const kindOf = (p) => {
  const v = String(p.osm_value || p.type || '').replace(/_/g, ' ');
  if (!v || v === 'yes') return clip(String(p.osm_key || 'place').replace(/_/g, ' '), 40);
  return clip(v.charAt(0).toUpperCase() + v.slice(1), 40);
};

// One Photon feature -> { name, address, kind, lat, lon, osm }.
// Photon gives a building with no address of its own the nearest named way as its "street", and that can be a bike or
// ski route: SnowWorld Landgraaf came out at "MTB route Parkstad Halfpipe". A route is not a street, so it is dropped.
const ROUTE_NAME = /\b(?:mtb|cycle|bike|bicycle|hiking|walking|ski|nordic|running)[\s-]+(?:route|trail|path|loop)\b|\btrail\b|\bpiste\b|\bloipe\b/i;
export const streetOf = (p) => (ROUTE_NAME.test(String(p.street || '')) ? '' : [p.street, p.housenumber].filter(Boolean).join(' '));

export function toPlace(f) {
  const p = f?.properties || {};
  const [lon, lat] = f?.geometry?.coordinates || [];
  const la = coord(lat, 90);
  const lo = coord(lon, 180);
  if (la == null || lo == null) return null;
  const street = streetOf(p);
  const town = [p.postcode, p.city || p.town || p.village || p.district].filter(Boolean).join(' ');
  const name = clip(p.name || street || town || p.state || p.country, 120);
  if (!name) return null;
  const address = clip([street !== name ? street : '', town !== name ? town : '', p.country !== name ? p.country : ''].filter(Boolean).join(', '), 200);
  const osm = /^[NWR]$/.test(p.osm_type) && /^\d+$/.test(String(p.osm_id)) ? `${p.osm_type}${p.osm_id}` : '';
  return { name, address, kind: kindOf(p), lat: la, lon: lo, osm, tag: `${p.osm_key || ''}=${p.osm_value || ''}`, town: clip(p.city || p.town || p.village || '', 80) };
}

export function parsePhoton(j, max = MAX_PLACES) {
  const seen = new Set();
  const out = [];
  for (const f of j?.features || []) {
    const pl = toPlace(f);
    if (!pl) continue;
    const k = `${pl.name}|${pl.lat.toFixed(3)}|${pl.lon.toFixed(3)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(pl);
    if (out.length >= max) break;
  }
  return out;
}

export const publicPlace = ({ tag, ...p }) => p; // town stays: the card asks for details with it

// ---- understanding the query ----
const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const squash = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

// Country names people type -> ISO code. English names come from Intl; the rest are the names in the country's own
// language and short forms. "Snow World netherlands" must search NL, not look for a place called "netherlands".
const ALIASES = {
  holland: 'NL', nederland: 'NL', 'the netherlands': 'NL', uk: 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB', scotland: 'GB', wales: 'GB',
  usa: 'US', us: 'US', america: 'US', 'united states of america': 'US', deutschland: 'DE', espana: 'ES', italia: 'IT', osterreich: 'AT', schweiz: 'CH',
  suisse: 'CH', svizzera: 'CH', slovenija: 'SI', hrvatska: 'HR', srbija: 'RS', polska: 'PL', cesko: 'CZ', czechia: 'CZ', slovensko: 'SK', belgie: 'BE',
  belgique: 'BE', sverige: 'SE', norge: 'NO', danmark: 'DK', suomi: 'FI', magyarorszag: 'HU', ukraina: 'UA', 'україна': 'UA', 'россия': 'RU',
  turkiye: 'TR', ellada: 'GR', 'ελλαδα': 'GR', portugal: 'PT', eire: 'IE', 'nippon': 'JP', 'nihon': 'JP', 'uae': 'AE',
};
let COUNTRIES = null;
function countries() {
  if (COUNTRIES) return COUNTRIES;
  COUNTRIES = new Map(Object.entries(ALIASES).map(([k, v]) => [fold(k), v]));
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) {
      const code = a + b;
      const name = dn.of(code);
      if (name && name !== code && !/unknown/i.test(name)) COUNTRIES.set(fold(name), code);
    }
  } catch {}
  return COUNTRIES;
}

// "Snow World netherlands" -> { query: 'Snow World', country: 'NL' }. The country may lead or end the query, with "in".
export function splitCountry(q) {
  const words = String(q).trim().split(/\s+/);
  const map = countries();
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const tail = fold(words.slice(-n).join(' ').replace(/^[,(]+|[,.)]+$/g, ''));
    if (map.has(tail)) return { query: words.slice(0, -n).join(' ').replace(/[\s,]+(in)?$/i, '').trim(), country: map.get(tail) };
    const head = fold(words.slice(0, n).join(' ').replace(/[,:]+$/g, ''));
    if (map.has(head)) return { query: words.slice(n).join(' ').trim(), country: map.get(head) };
  }
  return { query: String(q).trim(), country: '' };
}

// Brand names are often one word on the map: "Snow World" is "SnowWorld", "Mc Donalds" is "McDonalds". The brand
// usually leads, so the first two words are joined and the rest (a town) stays: "Snow World rucphen" -> "SnowWorld rucphen".
export function joined(q) {
  const w = String(q).trim().split(/\s+/);
  if (w.length < 2 || w.length > 5 || !/^\p{L}{2,}$/u.test(w[0]) || !/^\p{L}{2,}$/u.test(w[1])) return '';
  if (/^(near|in|around|close|by)$/i.test(w[1]) && w.length > 2) return ''; // "coffee near Haarlem" has no brand called "coffeenear"
  return [w[0] + w[1], ...w.slice(2)].join(' ');
}

// Bus stops, platforms, car parks and service roads take a venue's name; the venue should come first.
const MINOR = /^(highway=(bus_stop|platform|service|footway|path|track|cycleway|steps|pedestrian)|railway=(stop|platform|halt|tram_stop|subway_entrance)|public_transport=.*|amenity=(parking|parking_entrance|parking_space|bicycle_parking|motorcycle_parking)|entrance=.*)$/;
const STREETISH = /\b(street|st|road|rd|avenue|ave|ulica|cesta|straat|weg|strasse|straße|rue|via|calle)\b/i;

// "coffee near Ljubljana": the words before "near"/"in" say what to find, the rest only where. A place matches the
// topic when a topic word is in its name or kind (a cafe counts for coffee). Without this, "Camping & Camper Stop near
// Ljubljana" came first for coffee: its name holds the "where" half.
const AREA = /^(.+?)\s+(?:near|in|around|close to|by)\s+(.+)$/i;
const FILLER = new Set(['the', 'a', 'an', 'best', 'good', 'top', 'cheap', 'open', 'nearby', 'me', 'my', 'some', 'places', 'place']);
const ALSO = { coffee: ['cafe', 'café', 'coffee shop'], cafe: ['coffee'], pizza: ['pizzeria'], pizzeria: ['pizza'], beer: ['pub', 'bar', 'biergarten'], pub: ['bar'], hotel: ['hostel', 'guest house', 'motel'], food: ['restaurant', 'fast food'] };
// Nominatim answers "cafe near Haarlem" with cafes, but it has no kind called coffee, beer or food.
const MAP_WORD = { coffee: 'cafe', beer: 'pub', food: 'restaurant' };
export function topicOf(q) {
  const m = AREA.exec(String(q).trim());
  const what = (m ? m[1] : String(q)).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
  const words = what.filter((w) => !FILLER.has(w));
  return { words, area: Boolean(m) };
}
const onTopic = (topic, p) => {
  const hay = `${p.name} ${p.kind}`.toLowerCase();
  return topic.words.some((w) => hay.includes(w) || (ALSO[w] || []).some((a) => hay.includes(a)));
};

// "coffee near X": where X is a town, a village or a spelling Photon only half knows ("zaricchia" for Зарічча). Matching the
// whole sentence finds streets named like X, not coffee near it. So X is looked up alone, and the topic is searched around
// the point it names, nearest first.
const km = (a, b) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const AROUND_KM = 50;
export const PLACE_KIND = /^place=(city|town|village|hamlet|suburb|municipality|neighbourhood|borough|locality|isolated_dwelling)$/;
export const areaOf = (q) => {
  const m = AREA.exec(String(q).trim());
  return m ? { what: m[1].trim(), where: m[2].trim() } : null;
};
export const nearestTo = (at, places) => places.map((p) => ({ p, d: km(at, p) })).sort((a, b) => a.d - b.d).map(({ p }) => p);

export function rankPlaces(q, places) {
  const sq = squash(q);
  const wantsStreet = STREETISH.test(q);
  const topic = topicOf(q);
  const foreign = /[^\u0000-\u024F\s]/.test(q);
  const score = (p, i) => {
    const n = squash(p.name);
    let s = -i * 0.1; // Photon's own order breaks ties
    if (topic.area && topic.words.length) s += onTopic(topic, p) ? 2 : -2;
    if (n === sq) s += 3;
    else if (n.startsWith(sq) || n.includes(sq)) s += 2;
    else if (sq.includes(n) && n.length >= 4) s += 1;
    // Photon answers in English, so a city searched for as Харків comes back named Kharkiv: for a non-Latin query any city counts.
    if (/^place=(city|town|municipality)$/.test(p.tag)) s += foreign ? 4 : n === sq ? 1 : 0; // 4 outweighs an exact-name shop (+3.5)
    if (MINOR.test(p.tag) && !wantsStreet) s -= 4;
    if (/^(leisure|tourism|amenity|shop|historic|place|building|natural)=/.test(p.tag)) s += 0.5;
    return s;
  };
  const seen = new Set();
  return places
    .map((p, i) => ({ p, s: score(p, i) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p)
    .filter((p) => {
      const k = `${squash(p.name)}|${squash(p.town)}|${MINOR.test(p.tag)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

async function cached(cache, key, make) {
  const req = new Request(key);
  try {
    const hit = await cache?.match(req);
    if (hit) return await hit.json();
  } catch {}
  const value = await make();
  if (value.length) {
    try {
      await cache?.put(req, new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` } }));
    } catch {}
  }
  return value;
}

// null means the service failed (down, slow, or rate-limiting us), not "nothing found".
const getJson = async (fetch, url) => {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
};
// `asked` collects what was asked and what came back, for /api/places?debug=1: on 2026-12-25 Photon answered 521 (its server was
// down) to some or all requests, and that looked the same as "nothing found".
const photon = async (fetch, url, asked = null) => {
  let status = 'error';
  const j = await getJson(async (...a) => { const r = await fetch(...a); status = r.status; return r; }, url);
  asked?.push({ url: url.slice(PHOTON.length), status, found: j?.features?.length ?? 0 });
  return j;
};

// Nominatim (OpenStreetMap's own geocoder) is the fallback when Photon fails. Its rule is at most one request a second,
// so it gets one request per search, never the variants. geocodejson -> the same shape Photon answers with.
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OSM_TYPE = { node: 'N', way: 'W', relation: 'R' };
export const fromNominatim = (j) =>
  j && {
    features: (j.features || []).map((f) => {
      const g = f?.properties?.geocoding || {};
      return { type: 'Feature', geometry: f.geometry, properties: { ...g, osm_type: OSM_TYPE[g.osm_type] || g.osm_type, countrycode: String(g.country_code || '').toUpperCase() } };
    }),
  };
const nominatim = async (fetch, path) => fromNominatim(await getJson(fetch, `${NOMINATIM}${path}${path.includes('?') ? '&' : '?'}format=geocodejson&addressdetails=1&accept-language=en`));

// Places people know by a name OpenStreetMap does not have. Photon only knows the map's name, so a search for the
// known name also asks for the map's name (`ask`), and a place found that way, within 1 km of `at`, is shown under
// the known name. `names` are what people type; any of them, or a long enough part of one, matches.
// Better still is to fix the name on OpenStreetMap itself; until then, an entry here. maps.flisk.si keeps the same
// list (public/trips.js, `aka`) so the place card shows the known name too.
export const KNOWN = [
  {
    name: 'Recreatieboerderij De Kleine Biesbosch',
    names: ['Recreatieboerderij De Kleine Biesbosch', 'De Kleine Biesbosch', 'Kleine Biesbosch'],
    ask: 'Recreatieparadijs De Belhamel',
    mapName: 'Recreatieparadijs De Belhamel',
    kind: 'Recreation farm',
    at: { lat: 51.71017, lon: 4.71291 },
  },
];
const near = (p, at) => Math.abs(p.lat - at.lat) < 0.01 && Math.abs(p.lon - at.lon) < 0.015; // ~1 km

// The KNOWN entries a query means: "kleine biesbosch", "De Kleine Biesbosch Lage Zwaluwe", not "biesbosch" alone.
export function knownFor(q) {
  const sq = squash(q);
  if (sq.length < 8) return [];
  return KNOWN.filter((k) => k.names.some((n) => sq.includes(squash(n)) || (squash(n).includes(sq) && sq.length >= 12)));
}

// A place the map has under its own name -> the name people know it by.
export function renamed(p, known = KNOWN) {
  const k = known.find((x) => squash(x.mapName) === squash(p.name) && near(p, x.at));
  return k ? { ...p, name: k.name, kind: k.kind || p.kind, mapName: p.name } : p;
}

// Places matching `q`, nearest to (lat, lon) first when the map gives a centre (rounded to ~1 km for the cache key).
// A country in the words becomes Photon's countrycode filter, and "Snow World" is also asked as "SnowWorld".
export async function searchPlaces(q, { lat = null, lon = null, limit = MAX_PLACES, fetch = globalThis.fetch, cache = globalThis.caches?.default, nominatimGap = 1100, asked = null } = {}) {
  const raw = clip(q, 200);
  if (!raw) return [];
  const { query, country } = splitCountry(raw);
  const words = query || raw;
  const near = lat != null && lon != null ? `&lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}` : '';
  let down = false;
  let askedSpare = false;
  const ask = (text, cc) => {
    const url = `${PHOTON}/api/?lang=en&limit=15&q=${encodeURIComponent(text)}${cc ? `&countrycode=${cc}` : ''}${near}`;
    return cached(cache, `https://search.flisk.si/cache/places/v3?${url.split('?')[1].toLowerCase()}`, async () => {
      const j = await photon(fetch, url, asked);
      if (!j) down = true;
      return parsePhoton(j, 15);
    });
  };
  const askAround = (text, cc, at) => {
    const url = `${PHOTON}/api/?lang=en&limit=15&q=${encodeURIComponent(text)}${cc ? `&countrycode=${cc}` : ''}&lat=${at.lat.toFixed(2)}&lon=${at.lon.toFixed(2)}&location_bias_scale=0.5&zoom=12`;
    return cached(cache, `https://search.flisk.si/cache/places/v3?${url.split('?')[1].toLowerCase()}`, async () => {
      const j = await photon(fetch, url, asked);
      if (!j) down = true;
      return parsePhoton(j, 15);
    }).then((r) => r.map((p) => renamed(p)));
  };
  const viaNominatim = (text) => {
    const path = `/search?limit=10&q=${encodeURIComponent(text)}${country ? `&countrycodes=${country.toLowerCase()}` : ''}`;
    return cached(cache, `https://search.flisk.si/cache/nominatim/v1?${path.split('?')[1].toLowerCase()}`, async () => parsePhoton(await nominatim(fetch, path), 10));
  };
  const ar = areaOf(words);
  const mapWord = ar && topicOf(words).words.length === 1 ? MAP_WORD[topicOf(words).words[0]] : '';
  const spare = mapWord ? `${mapWord} near ${ar.where}` : words; // what to ask Nominatim when Photon is down
  const known = knownFor(words);
  const variants = [words, joined(words), ...known.map((k) => k.ask)].filter(Boolean);
  let found = (await Promise.all(variants.map((v) => ask(v, country)))).flat().map((p) => renamed(p));
  if (!found.length && country && !down) found = await ask(raw, ''); // the "country" was part of a name after all
  if (!found.length && down) {
    const wait = () => new Promise((r) => setTimeout(r, nominatimGap)); // its rule: at most one request a second
    found = await viaNominatim(spare);
    askedSpare = true;
    if (!found.length && joined(words)) {
      await wait();
      found = await viaNominatim(joined(words));
    }
    // Nominatim matches whole names only: "SnowWorld" finds the car park called "Snowworld" in Landgraaf, not the
    // venue "SnowWorld Landgraaf". When only such minor places came back, their towns say where to look again.
    if (found.length && found.every((p) => MINOR.test(p.tag) || p.tag === 'highway=service')) {
      const towns = [...new Map(found.filter((p) => p.town).map((p) => [squash(p.town), p.town])).values()].slice(0, 2);
      for (const town of towns) {
        await wait();
        found = found.concat(await viaNominatim(`${joined(words) || words} ${town}`));
      }
    }
  }
  const ranked = rankPlaces(words, found.map((p) => renamed(p))).slice(0, limit);
  // The whole sentence found streets or far-away cafes: look X up alone and search around it instead.
  if (ar && ar.what && ar.where) {
    const spots = (await ask(ar.where, country)).filter((p) => PLACE_KIND.test(p.tag));
    const RANK = { city: 0, town: 1, municipality: 2, village: 3 };
    const size = (p) => RANK[p.tag.split('=')[1]] ?? 4;
    const same = spots.filter((p) => squash(p.name) === squash(ar.where));
    const exact = [...(same.length ? same : spots)].sort((a, b) => size(a) - size(b))[0];
    if (exact) {
      const at = { lat: exact.lat, lon: exact.lon };
      const topic = topicOf(words);
      const other = (p) => mapWord && !/^(amenity|shop|tourism|leisure|craft=(brewery|distillery|winery|coffee_roaster))/.test(p.tag); // Beerkanaal is a canal, not a place for beer
      const localRanked = ranked.filter((p) => km(at, p) <= AROUND_KM && !other(p));
      const close = (list) => list.filter((p) => km(at, p) <= AROUND_KM && !other(p) && (!topic.words.length || onTopic(topic, p)));
      // Photon matches names and kinds, and no kind is called "coffee": the one hit around Ljubljana was a vending machine
      // 43 km away. When few places came back, the same sentence is asked with the map's own word ("cafe near Ljubljana").
      // Only for a topic of one word: "Pizza Hut near X" is a name, and every closer pizzeria would push it off the list.
      const also = topic.words.length === 1 && localRanked.length < limit ? ALSO[topic.words[0]]?.[0] : '';
      // Both at once: places get 4 s in all (PLACES_WAIT_MS), and a late answer loses the ones already found.
      const [hits, more] = (await Promise.all([askAround(ar.what, country, at), also ? askAround(`${also} near ${ar.where}`, country, at) : []])).map(close);
      const seen = new Set();
      const isNew = (p) => {
        const key = `${squash(p.name)}:${p.lat.toFixed(4)}:${p.lon.toFixed(4)}`;
        return !seen.has(key) && Boolean(seen.add(key));
      };
      const merged = [...localRanked, ...hits].filter(isNew);
      // Photon went down half-way: what it did not say, Nominatim may (one request, its limit). For coffee also when a few
      // direct matches are known: around Celje those were a vending machine and two cafes in other towns. They wait 1.5 s at most, so a slow answer
      // does not use up the 4 s the page gives to places and lose them.
      if (down && !askedSpare && !more.length && merged.length < (mapWord ? limit : 1)) {
        const late = merged.length ? [new Promise((resolve) => setTimeout(resolve, 1500, []))] : [];
        more.push(...close(await Promise.race([viaNominatim(spare), ...late])));
      }
      const direct = nearestTo(at, merged).slice(0, limit);
      // Substitutes only fill the places left, so they never push a direct match off the list.
      const extra = more.map((p) => renamed(p)).filter(isNew);
      return nearestTo(at, [...direct, ...nearestTo(at, extra).slice(0, limit - direct.length)]).map(publicPlace);
    }
  }
  // A question of three or more words that is not "X near Y" is rarely a place ("kiro amazon install"): keep only places
  // whose name or kind holds most of its words, so a locker called "Amazon" does not stand for the whole question.
  const ws = (words.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter((w) => !FILLER.has(w));
  if (!ar && ws.length >= 3) {
    return ranked.filter((p) => { const h = `${p.name} ${p.kind}`.toLowerCase(); return ws.filter((w) => h.includes(w)).length >= Math.ceil(ws.length * 0.6); }).map(publicPlace);
  }
  if (ar && !ranked.length && down && !askedSpare) return rankPlaces(spare, await viaNominatim(spare)).slice(0, limit).map(publicPlace);
  return ranked.map(publicPlace);
}

// What is at this point: the nearest named place.
export async function reversePlace(lat, lon, { fetch = globalThis.fetch, cache = globalThis.caches?.default } = {}) {
  if (lat == null || lon == null) return null;
  const url = `${PHOTON}/reverse?lang=en&limit=1&lat=${lat}&lon=${lon}`;
  const [pl] = await cached(cache, `https://search.flisk.si/cache/reverse/v2?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, async () =>
    parsePhoton((await photon(fetch, url)) || (await nominatim(fetch, `/reverse?lat=${lat}&lon=${lon}&zoom=18`)), 1));
  return pl ? publicPlace(renamed(pl)) : null;
}

// Web Mercator tile maths, for the small map preview on the results page (one OpenStreetMap tile, pin placed exactly).
export function tileFor(lat, lon, z) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { z, x: Math.floor(x), y: Math.floor(y), px: Math.round((x % 1) * 256), py: Math.round((y % 1) * 256) };
}

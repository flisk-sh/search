import { describe, expect, test } from 'bun:test';
import { handle, csp } from '../src/index.js';
import { parsePhoton, toPlace, coord, tileFor, splitCountry, joined, rankPlaces, searchPlaces, fromNominatim, knownFor, renamed } from '../src/places.js';
import { esc, jsonScript, chatLink, mapsPlaceLink, resultsPage } from '../src/page.js';

const feature = (props, lon = 14.5069, lat = 46.05) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lon, lat] } });
const PHOTON = { features: [feature({ osm_type: 'N', osm_id: 1, osm_key: 'amenity', osm_value: 'cafe', name: 'Cafe <b>', street: 'Trubarjeva', housenumber: '3', postcode: '1000', city: 'Ljubljana', country: 'Slovenija' }), feature({ osm_type: 'N', osm_id: 2, osm_value: 'cafe', name: 'Cafe <b>' }), feature({ name: 'Bad' }, 999, 0)] };
const WIKI = { query: { search: [{ title: 'Ljubljana coffee', snippet: 'coffee in Ljubljana' }] } };

// A fetch that answers like Photon and Wikipedia, and fails every other source.
const fakeFetch = async (url) => {
  const u = String(url);
  if (u.includes('photon.komoot.io')) return Response.json(PHOTON);
  if (u.includes('wikipedia.org')) return Response.json(WIKI);
  return new Response('no', { status: 503 });
};
const deps = { fetch: fakeFetch, cache: null };
const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const get = (path) => handle(new Request(`https://search.flisk.si${path}`), env, deps);

describe('places', () => {
  test('a Photon feature becomes a place, bad coordinates and duplicates are dropped', () => {
    const out = parsePhoton(PHOTON);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'Cafe <b>', address: 'Trubarjeva 3, 1000 Ljubljana, Slovenija', kind: 'Cafe', lat: 46.05, lon: 14.5069, osm: 'N1' });
  });
  test('coord accepts only numbers in range', () => {
    expect(coord('46.123456', 90)).toBe(46.12346);
    expect(coord('91', 90)).toBeNull();
    expect(coord('', 90)).toBeNull();
    expect(coord('x', 90)).toBeNull();
  });
  test('a place with no name at all is skipped', () => expect(toPlace(feature({}))).toBeNull());
  test('tile maths matches the known Ljubljana tile', () => {
    const t = tileFor(46.05, 14.5069, 15);
    expect([t.x, t.y]).toEqual([17704, 11651]);
    expect(t.px).toBeGreaterThanOrEqual(0);
    expect(t.px).toBeLessThan(256);
  });
});

describe('pages', () => {
  test('home has the box and the advanced-search link to chat', async () => {
    const r = await get('/');
    const h = await r.text();
    expect(r.headers.get('content-security-policy')).toContain('frame-ancestors https://analytics.flisk.si;');
    expect(h).toContain('name="q"');
    expect(h).toContain('https://chat.flisk.si/?mode=search');
  });
  test('results show web and places, escaped, with links to the map and chat', async () => {
    const h = await (await get('/?q=coffee+ljubljana')).text();
    expect(h).toContain('Ljubljana coffee');
    expect(h).toContain('Cafe &lt;b&gt;');
    expect(h).not.toContain('Cafe <b>');
    expect(h).toContain('https://maps.flisk.si/?place=46.05,14.5069&amp;name=Cafe%20%3Cb%3E');
    expect(h).toContain('https://chat.flisk.si/?mode=search&amp;q=coffee%20ljubljana');
    expect(h).toContain('tile.openstreetmap.org/15/17704/11651.png');
  });
  test('a query that tries to break out of an attribute stays text', async () => {
    const h = await (await get('/?q=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E')).text();
    expect(h).not.toContain('<script>alert(1)</script>');
  });
  test('the embed does not inherit the previous page language', async () => {
    await (await get('/?lang=de')).text();
    const h = await (await get('/embed')).text();
    expect(h).toContain('<html lang="en">');
  });
  test('the embed may be framed only by maps and talks only to maps', async () => {
    const r = await get('/embed');
    expect(r.headers.get('content-security-policy')).toContain('frame-ancestors https://maps.flisk.si;');
    const h = await r.text();
    expect(h).toContain('"maps":"https://maps.flisk.si"');
    expect(h).toContain('e.origin!==C.maps');
    expect(h).not.toContain('flisk.si/assets/bar.js'); // no bar inside the map
    expect(h).toContain('Advanced search with chat.flisk.si');
  });
});

describe('api', () => {
  test('/api/places answers JSON any page may read', async () => {
    const r = await get('/api/places?q=cafe&lat=46.05&lon=14.5');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect((await r.json()).places[0].name).toBe('Cafe <b>');
  });
  test('/api/search has both lists', async () => {
    const j = await (await get('/api/search?q=coffee ljubljana')).json();
    expect(j.web.length).toBe(1);
    expect(j.places.length).toBe(1);
    expect(Object.keys(j.places[0])).not.toContain('tag'); // ranking details stay inside
  });
  test('missing input is a 400', async () => {
    expect((await get('/api/places')).status).toBe(400);
    expect((await get('/api/reverse?lat=x&lon=1')).status).toBe(400);
  });
  test('only GET', async () => expect((await handle(new Request('https://search.flisk.si/', { method: 'POST' }), env, deps)).status).toBe(405));
});

test('helpers escape', () => {
  expect(esc(`<"'&>`)).toBe('&lt;&quot;&#39;&amp;&gt;');
  expect(jsonScript({ a: '</script>' })).not.toContain('</script>');
  expect(chatLink('https://chat.flisk.si', 'a b')).toBe('https://chat.flisk.si/?mode=search&q=a%20b');
  expect(mapsPlaceLink('https://maps.flisk.si', { lat: 1, lon: 2, name: 'x' })).toBe('https://maps.flisk.si/?place=1,2&name=x');
  expect(csp()).toContain('frame-ancestors https://analytics.flisk.si;');
});

// "Snow World netherlands" found nothing in the Netherlands (2026-11-28): the country was searched as part of the name,
// "Snow World" did not match "SnowWorld", and bus stops named after the venue came first.
describe('places: what people type', () => {
  const f = (name, key, value, city = 'Landgraaf', lon = 6.05, lat = 50.9) => ({ type: 'Feature', properties: { osm_type: 'N', osm_id: 1, osm_key: key, osm_value: value, name, city, country: 'Netherlands', countrycode: 'NL' }, geometry: { type: 'Point', coordinates: [lon, lat] } });
  const SNOW = { features: [f('Snowworld', 'highway', 'bus_stop'), f('Snowworld', 'amenity', 'parking', 'Landgraaf', 6.06), f('SnowWorld', 'highway', 'service', 'Zoetermeer', 4.45, 52.07), f('SnowWorld Landgraaf', 'leisure', 'sports_centre', 'Landgraaf', 6.07), f('SnowWorld Zoetermeer', 'leisure', 'sports_centre', 'Zoetermeer', 4.46, 52.07)] };

  test('a country in the words becomes a filter', () => {
    expect(splitCountry('Snow World netherlands')).toEqual({ query: 'Snow World', country: 'NL' });
    expect(splitCountry('SnowWorld in Holland')).toEqual({ query: 'SnowWorld', country: 'NL' });
    expect(splitCountry('Snow World, The Netherlands')).toEqual({ query: 'Snow World', country: 'NL' });
    expect(splitCountry('Germany: Europa-Park')).toEqual({ query: 'Europa-Park', country: 'DE' });
    expect(splitCountry('bled slovenija')).toEqual({ query: 'bled', country: 'SI' });
    expect(splitCountry('Georgia')).toEqual({ query: 'Georgia', country: '' }); // a country alone is the place itself
    expect(splitCountry('Presernov trg')).toEqual({ query: 'Presernov trg', country: '' });
  });

  test('two or three words are also tried as one', () => {
    expect(joined('Snow World')).toBe('SnowWorld');
    expect(joined('Presernov trg')).toBe('Presernovtrg');
    expect(joined('Snow World rucphen')).toBe('SnowWorld rucphen');
    expect(joined('Mc Donalds Ljubljana')).toBe('McDonalds Ljubljana');
    expect(joined('Snow World near Rucphen')).toBe('SnowWorld near Rucphen');
    expect(joined('coffee near Haarlem')).toBe('');
    expect(joined('SnowWorld')).toBe('');
    expect(joined('a b c d')).toBe('');
    expect(joined('Hotel 21 Ljubljana')).toBe('');
  });

  test('the venue comes before the bus stop, car park and service road named after it', () => {
    const r = rankPlaces('Snow World', parsePhoton(SNOW, 15)).map((p) => `${p.name}|${p.kind}`);
    expect(r.slice(0, 2)).toEqual(['SnowWorld Landgraaf|Sports centre', 'SnowWorld Zoetermeer|Sports centre']);
    expect(r.at(-1)).not.toContain('Sports centre');
  });

  test('a city named exactly what you typed beats a shop with the same name (Харків, Київ, Одеса)', () => {
    const F = { features: [f('Харків', 'shop', 'supermarket', 'Пісочин', 36.2, 50.0), f('Харків', 'place', 'city', 'Харків', 36.23, 49.99)] };
    expect(rankPlaces('Харків', parsePhoton(F, 15)).map((p) => p.kind)).toEqual(['City', 'Supermarket']);
  });

  test('a Ukrainian query finds the city even though Photon names it in English', () => {
    const F = { features: [f('Харків', 'shop', 'supermarket', 'Пісочин', 36.2, 50.0), f('Kharkiv', 'place', 'city', 'Kharkiv', 36.23, 49.99)] };
    expect(rankPlaces('Харків', parsePhoton(F, 15)).map((p) => p.kind)).toEqual(['City', 'Supermarket']);
  });

  test('a town after the name: "Snow World rucphen" finds SnowWorld Rucphen-Breda', async () => {
    const asked = [];
    const RUC = { features: [f('SnowWorld Rucphen-Breda', 'leisure', 'sports_centre', 'Rucphen', 4.56, 51.53), f('Rucphen', 'place', 'town', 'Rucphen', 4.55, 51.53)] };
    const fetch = async (u) => (asked.push(String(u)), Response.json(String(u).includes('q=SnowWorld%20rucphen') ? RUC : { features: [] }));
    const r = await searchPlaces('Snow World rucphen', { fetch, cache: null });
    expect(asked).toHaveLength(2);
    expect(r[0].name).toBe('SnowWorld Rucphen-Breda');
  });

  test('Nominatim finds only the car park: the town finds the venue', async () => {
    const nomF = (name, key, value, city) => ({ type: 'Feature', properties: { geocoding: { osm_type: 'node', osm_id: 1, osm_key: key, osm_value: value, name, city, country: 'Netherlands', country_code: 'nl' } }, geometry: { type: 'Point', coordinates: [6.07, 50.9] } });
    const asked = [];
    const fetch = async (u) => {
      const s = decodeURIComponent(String(u));
      asked.push(s);
      if (s.includes('photon')) return new Response('busy', { status: 429 });
      if (s.includes('q=SnowWorld Landgraaf')) return Response.json({ features: [nomF('SnowWorld Landgraaf', 'leisure', 'sports_centre', 'Landgraaf')] });
      if (s.includes('q=SnowWorld&')) return Response.json({ features: [nomF('Snowworld', 'amenity', 'parking', 'Landgraaf'), nomF('Snowworld', 'highway', 'bus_stop', 'Landgraaf')] });
      return Response.json({ features: [] });
    };
    const r = await searchPlaces('Snow World netherlands', { fetch, cache: null, nominatimGap: 0 });
    expect(r[0]).toMatchObject({ name: 'SnowWorld Landgraaf', kind: 'Sports centre' });
    expect(asked.filter((u) => u.includes('nominatim'))).toHaveLength(3); // words, one word, name + town
  });

  test('a street search still finds the street', () => {
    const r = rankPlaces('Snowworld street', parsePhoton({ features: [f('Snowworld street', 'highway', 'residential'), f('Snowworld street', 'highway', 'service')] }, 15));
    expect(r[0].name).toBe('Snowworld street');
  });

  test('Photon is asked with the country filter and the one-word form, in English', async () => {
    const asked = [];
    const fetch = async (u) => (asked.push(String(u)), Response.json(SNOW));
    const r = await searchPlaces('Snow World netherlands', { fetch, cache: null });
    expect(asked.some((u) => u.includes('q=Snow%20World&countrycode=NL'))).toBe(true);
    expect(asked.some((u) => u.includes('q=SnowWorld&countrycode=NL'))).toBe(true);
    expect(asked.every((u) => u.includes('lang=en'))).toBe(true);
    expect(r[0].name).toBe('SnowWorld Landgraaf');
  });

  test('when Photon fails, Nominatim answers instead', async () => {
    const asked = [];
    const NOM = { features: [{ type: 'Feature', properties: { geocoding: { osm_type: 'way', osm_id: 9, osm_key: 'leisure', osm_value: 'sports_centre', name: 'SnowWorld Landgraaf', city: 'Landgraaf', country: 'Netherlands', country_code: 'nl' } }, geometry: { type: 'Point', coordinates: [6.07, 50.9] } }] };
    const fetch = async (u) => {
      asked.push(String(u));
      if (String(u).includes('photon')) throw new Error('connection refused');
      return Response.json(String(u).includes('q=SnowWorld') ? NOM : { features: [] });
    };
    const r = await searchPlaces('Snow World netherlands', { fetch, cache: null, nominatimGap: 0 });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: 'SnowWorld Landgraaf', osm: 'W9', address: 'Landgraaf, Netherlands' });
    const nom = asked.filter((u) => u.includes('nominatim'));
    expect(nom).toHaveLength(2); // the words, then the one-word form
    expect(nom[0]).toContain('countrycodes=nl');
    expect(fromNominatim(null)).toBeNull();
  });
});

describe('places known by another name', () => {
  const belhamel = feature({ osm_type: 'W', osm_id: 42, osm_key: 'leisure', osm_value: 'playground', name: 'Recreatieparadijs De Belhamel', street: 'Brugdam', housenumber: '17', postcode: '4926 CS', city: 'Lage Zwaluwe', country: 'Netherlands' }, 4.71291, 51.71017);
  test('the known name, or a long part of it, means the entry; a short or other word does not', () => {
    expect(knownFor('De Kleine Biesbosch')).toHaveLength(1);
    expect(knownFor('recreatieboerderij de kleine biesbosch lage zwaluwe')).toHaveLength(1);
    expect(knownFor('kleine biesbosch')).toHaveLength(1);
    expect(knownFor('biesbosch')).toHaveLength(0);
    expect(knownFor('Efteling')).toHaveLength(0);
  });
  test('the map name is shown as the known name only at that spot', () => {
    expect(renamed({ name: 'Recreatieparadijs De Belhamel', kind: 'Playground', lat: 51.71, lon: 4.713 })).toMatchObject({ name: 'Recreatieboerderij De Kleine Biesbosch', kind: 'Recreation farm', mapName: 'Recreatieparadijs De Belhamel' });
    expect(renamed({ name: 'Recreatieparadijs De Belhamel', kind: 'Playground', lat: 52.5, lon: 4.9 }).name).toBe('Recreatieparadijs De Belhamel');
  });
  test('searching De Kleine Biesbosch asks Photon for De Belhamel and answers with the known name first', async () => {
    const asked = [];
    const fetch = async (u) => {
      const s = String(u);
      asked.push(decodeURIComponent(s));
      return Response.json(s.includes('Belhamel') ? { features: [belhamel] } : { features: [] });
    };
    const r = await searchPlaces('De Kleine Biesbosch', { fetch, cache: null });
    expect(asked.some((u) => u.includes('q=Recreatieparadijs De Belhamel'))).toBe(true);
    expect(r[0]).toMatchObject({ name: 'Recreatieboerderij De Kleine Biesbosch', address: 'Brugdam 17, 4926 CS Lage Zwaluwe, Netherlands', osm: 'W42' });
  });
});

describe('coffee near a town Photon only half knows', () => {
  test('areaOf splits what from where, and nearestTo sorts by distance', async () => {
    const { areaOf, nearestTo } = await import('../src/places.js');
    expect(areaOf('coffee near zaricchia')).toEqual({ what: 'coffee', where: 'zaricchia' });
    expect(areaOf('coffee')).toBeNull();
    const at = { lat: 51, lon: 28 };
    const far = { name: 'far', lat: 51.4, lon: 28 };
    const close = { name: 'close', lat: 51.01, lon: 28 };
    expect(nearestTo(at, [far, close]).map((p) => p.name)).toEqual(['close', 'far']);
  });

  test('when the sentence finds nothing near the town, the town is looked up alone and the topic searched around it', async () => {
    const { searchPlaces } = await import('../src/places.js');
    const feat = (name, value, key, lon, lat) => ({ properties: { name, osm_key: key, osm_value: value, osm_type: 'N', osm_id: Math.round(lon * 1000), countrycode: 'UA', country: 'Ukraine' }, geometry: { coordinates: [lon, lat] } });
    const fetch = async (url) => {
      const u = new URL(String(url));
      const q = u.searchParams.get('q');
      if (q === 'coffee near zaricchia') return Response.json({ features: [feat('Far Coffee', 'cafe', 'amenity', 35, 50)] });
      if (q === 'zaricchia') return Response.json({ features: [feat('Zarichchia', 'village', 'place', 22.99, 48.28)] });
      if (q === 'coffee' && u.searchParams.get('lat')) return Response.json({ features: [feat('Village Coffee', 'cafe', 'amenity', 23.0, 48.3)] });
      return Response.json({ features: [] });
    };
    const r = await searchPlaces('coffee near zaricchia ukraine', { fetch, cache: null });
    expect(r.map((p) => p.name)).toEqual(['Village Coffee']);
  });
});

describe('results page referrer', () => {
  test('the results page sends only the origin as referrer, so the query is not leaked', () => {
    const html = resultsPage({ q: 'secret words', tab: 'web', web: [], places: [], tile: null, chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si' });
    expect(html).toContain('<meta name="referrer" content="origin">');
  });
});

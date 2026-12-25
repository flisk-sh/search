import { describe, expect, it } from 'bun:test';
import { handle } from '../src/index.js';
import { searchPlaces } from '../src/places.js';

const km = (a, b) => {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

const LJUBLJANA = { lat: 46.0511, lon: 14.5051 };

const photonFeature = (name, lat, lon, extra = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: {
    name,
    osm_key: extra.osm_key || 'amenity',
    osm_value: extra.osm_value || 'cafe',
    city: extra.city || 'Ljubljana',
    country: extra.country || 'Slovenia',
    countrycode: extra.countrycode || 'SI'
  }
});

describe('places near/in/around anchor filtering (#57)', () => {
  it('filters out far-away whole-sentence hits and merges around-search results within 50 km', async () => {
    const fetchStub = async (url) => {
      const u = new URL(url);
      const q = u.searchParams.get('q') || '';
      const hasBias = u.searchParams.has('lat') && u.searchParams.has('lon');
      if (q === 'Ljubljana') {
        return new Response(JSON.stringify({
          features: [photonFeature('Ljubljana', LJUBLJANA.lat, LJUBLJANA.lon, { osm_key: 'place', osm_value: 'city' })]
        }));
      }
      if (hasBias && q === 'coffee') {
        return new Response(JSON.stringify({
          features: [
            photonFeature('L Amante coffee', 46.06892, 14.51847),
            photonFeature('Renaissance Specialty Coffee', 46.05205, 14.50745)
          ]
        }));
      }
      // Whole-sentence query: 1 local hit + 1 far-away hit in Denmark (~1100 km)
      return new Response(JSON.stringify({
        features: [
          photonFeature('COFFEE PARK', 46.01844, 14.53287, { osm_value: 'bar' }),
          photonFeature('4050 SDU - Near By Coffee 1', 55.36855, 10.42818, { city: 'Odense', country: 'Denmark', countrycode: 'DK' })
        ]
      }));
    };

    for (const q of ['coffee near Ljubljana', 'coffee in Ljubljana', 'coffee around Ljubljana']) {
      const places = await searchPlaces(q, { fetch: fetchStub, cache: null });
      const names = places.map((p) => p.name);
      expect(names).toContain('COFFEE PARK');
      expect(names).toContain('L Amante coffee');
      expect(names).toContain('Renaissance Specialty Coffee');
      expect(names).not.toContain('4050 SDU - Near By Coffee 1');
      for (const p of places) {
        expect(km(LJUBLJANA, p)).toBeLessThanOrEqual(50);
      }
    }
  });

  it('falls back gracefully when the anchor cannot be resolved', async () => {
    const fetchStub = async (url) => {
      const q = new URL(url).searchParams.get('q') || '';
      if (q === 'xyzzy') return new Response(JSON.stringify({ features: [] }));
      return new Response(JSON.stringify({
        features: [photonFeature('Local Pizza', 46.05, 14.51, { osm_value: 'restaurant' })]
      }));
    };
    const places = await searchPlaces('pizza near xyzzy', { fetch: fetchStub, cache: null });
    expect(places.length).toBe(1);
    expect(places[0].name).toBe('Local Pizza');
  });

  it('asks for cafes too when "coffee" finds almost nothing around the town', async () => {
    const asked = [];
    const fetchStub = async (url) => {
      const u = new URL(url);
      const q = u.searchParams.get('q') || '';
      asked.push(q);
      const features = q === 'Ljubljana' ? [photonFeature('Ljubljana', LJUBLJANA.lat, LJUBLJANA.lon, { osm_key: 'place', osm_value: 'city' })]
        : q === 'cafe near Ljubljana' ? [photonFeature('Robba', 46.0502, 14.5067), photonFeature('Teta Frida', 46.0499, 14.5065), photonFeature('Teta Frida', 46.04991, 14.50651)]
          : q === 'coffee' ? [photonFeature('Coffee', 46.31414, 14.90858, { osm_value: 'vending_machine' })] : [];
      return new Response(JSON.stringify({ features }));
    };
    const places = await searchPlaces('coffee near Ljubljana', { fetch: fetchStub, cache: null });
    expect(places.map((p) => p.name)).toEqual(['Robba', 'Teta Frida', 'Coffee']);
    // A substitute only fills a free place: with room for one, the direct match stays.
    expect((await searchPlaces('coffee near Ljubljana', { fetch: fetchStub, cache: null, limit: 1 })).map((p) => p.name)).toEqual(['Coffee']);
    asked.length = 0;
    await searchPlaces('museum near Ljubljana', { fetch: fetchStub, cache: null });
    await searchPlaces('Coffee Park near Ljubljana', { fetch: fetchStub, cache: null }); // a name, not a kind
    expect(asked.filter((q) => q.startsWith('cafe') || q.startsWith('pub'))).toEqual([]);
  });

  // One stand-in for both maps: `photon` maps a question to features, or to null when Photon's server is down.
  const maps = (photon, spare, asked = []) => async (url) => {
    const u = new URL(url);
    const q = u.searchParams.get('q') || '';
    asked.push(`${u.hostname.split('.')[0]}: ${q}`);
    if (u.hostname.startsWith('nominatim')) return new Response(JSON.stringify({ features: (spare[q] || []).map(([name, lat, lon]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { geocoding: { name, osm_key: 'amenity', osm_value: 'cafe', city: 'Ljubljana', country: 'Slovenia', country_code: 'si' } } })) }));
    const features = photon[q];
    return features ? new Response(JSON.stringify({ features })) : new Response('', { status: 521 });
  };
  const TOWN = [photonFeature('Ljubljana', LJUBLJANA.lat, LJUBLJANA.lon, { osm_key: 'place', osm_value: 'city' })];
  const CAFE = { 'cafe near Ljubljana': [['Robba', 46.0502, 14.5067]] };

  it('asks the second map for cafes, not for "coffee", when Photon is down from the start or half-way', async () => {
    for (const photon of [{}, { Ljubljana: TOWN }, { 'coffee near Ljubljana': [] }, { 'coffee near Ljubljana': [], Ljubljana: TOWN }]) {
      const asked = [];
      const r = await handle(new Request('https://search.flisk.si/api/places?q=coffee+near+Ljubljana&debug=1'), {}, { fetch: maps(photon, CAFE, asked), cache: null });
      const j = await r.json();
      expect(j.places.map((p) => p.name)).toEqual(['Robba']);
      expect(asked.filter((a) => a.startsWith('nominatim'))).toEqual(['nominatim: cafe near Ljubljana']); // once: its limit is one a second
      expect(asked).not.toContain('photon: coffeenear Ljubljana');
      expect(j.asked.some((a) => a.status === 521)).toBe(true);
    }
  });

  it('fills up from the second map when Photon knew only a far-away match', async () => {
    const photon = { 'coffee near Ljubljana': [photonFeature('Coffee', 46.31414, 14.90858, { osm_value: 'vending_machine' })], Ljubljana: TOWN };
    const asked = [];
    expect((await searchPlaces('coffee near Ljubljana', { fetch: maps(photon, CAFE, asked), cache: null })).map((p) => p.name)).toEqual(['Robba', 'Coffee']);
    expect(asked.filter((a) => a.startsWith('nominatim')).length).toBe(1);
    // The second map hangs: the match already known still comes, inside the page's 4 s.
    const hangs = (url) => (url.includes('nominatim') ? new Promise(() => {}) : maps(photon, {})(url));
    expect((await searchPlaces('coffee near Ljubljana', { fetch: hangs, cache: null })).map((p) => p.name)).toEqual(['Coffee']);
  });

  it('does not take a street or a canal called Beer... for a place to drink beer', async () => {
    const street = photonFeature('Beerhorstkade', 46.0512, 14.5052, { osm_key: 'highway', osm_value: 'residential' });
    const photon = { 'beer near Ljubljana': [street], Ljubljana: TOWN, beer: [street, photonFeature('Beerkanaal', 46.0513, 14.5053, { osm_key: 'waterway', osm_value: 'canal' })], 'pub near Ljubljana': [photonFeature('Cutty Sark', 46.0503, 14.5031, { osm_value: 'pub' }), photonFeature('Beer Works', 46.0504, 14.5021, { osm_key: 'craft', osm_value: 'brewery' })] };
    expect((await searchPlaces('beer near Ljubljana', { fetch: maps(photon, {}), cache: null })).map((p) => p.name)).toEqual(['Cutty Sark', 'Beer Works']);
  });
});

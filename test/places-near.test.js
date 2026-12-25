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

  it('asks again after a refusal instead of showing no place, and does not ask for "coffeenear"', async () => {
    const tries = {};
    const fetchStub = async (url) => {
      const u = new URL(url);
      const q = u.searchParams.get('q') || '';
      tries[q] = (tries[q] || 0) + 1;
      if (q === 'cafe near Ljubljana' && tries[q] === 1) return new Response('', { status: 429 });
      const features = q === 'Ljubljana' ? [photonFeature('Ljubljana', LJUBLJANA.lat, LJUBLJANA.lon, { osm_key: 'place', osm_value: 'city' })]
        : q === 'cafe near Ljubljana' ? [photonFeature('Robba', 46.0502, 14.5067)] : [];
      return new Response(JSON.stringify({ features }));
    };
    const r = await handle(new Request('https://search.flisk.si/api/places?q=coffee+near+Ljubljana&debug=1'), {}, { fetch: fetchStub, cache: null });
    const { places, asked } = await r.json();
    expect(places.map((p) => p.name)).toEqual(['Robba']);
    expect(tries).toEqual({ 'coffee near Ljubljana': 1, Ljubljana: 1, coffee: 1, 'cafe near Ljubljana': 2 });
    expect(asked.map((a) => a.status).sort()).toEqual([200, 200, 200, 200, 429]);
    // A pause longer than a visitor should wait is respected: no second try.
    let n = 0;
    await searchPlaces('Haarlem', { cache: null, nominatimGap: 0, fetch: async (url) => (url.includes('photon') ? (n++, new Response('', { status: 429, headers: { 'retry-after': '30' } })) : new Response('{}')) });
    expect(n).toBe(1);
  });
});

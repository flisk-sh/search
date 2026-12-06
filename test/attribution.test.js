import { expect, test } from 'bun:test';
import { resultsPage } from '../src/page.js';
import { tileFor } from '../src/places.js';

const place = { name: 'Coffee shop', lat: 46.05, lon: 14.5069 };
const tile = tileFor(place.lat, place.lon, 15);
const copyright = 'https://www.openstreetmap.org/copyright';
const render = (options) => resultsPage({
  q: 'coffee', web: [], places: [place], tile,
  chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si', ...options,
});

test.each(['all', 'places'])('the %s preview credits OpenStreetMap in a separate link', (tab) => {
  const html = render({ tab });
  const preview = html.match(/<div class="preview">([\s\S]*?)<\/div>/)?.[1];
  expect(preview).toBeDefined();
  expect(preview.match(/tile\.openstreetmap\.org/g)).toHaveLength(9);
  expect(preview).toMatch(/aria-label="Open Coffee shop on the map">(?:(?!<a\b)[\s\S])*<\/a><a\b/);
  expect(preview).toContain(`href="${copyright}" rel="noopener">© OpenStreetMap contributors</a>`);
});

test('pages without a preview omit the attribution', () => {
  expect(render({ places: [] })).not.toContain(copyright);
  expect(render({ tile: null })).not.toContain(copyright);
});

import { describe, expect, test } from 'bun:test';
import { buildPrompt, keepCited, overviewResponse, pieceOf, SYSTEM, OVERVIEW_MODEL } from '../src/overview.js';
import { searchWeb } from '../src/web.js';
import { cleanPhone, officialSite, placeDetails, readSite, safeUrl } from '../src/details.js';
import { handle } from '../src/index.js';
import { resultsPage } from '../src/page.js';

const WEB = [{ title: 'Alpine Coaster - SnowWorld', url: 'https://www.snowworld.com/landgraaf/coaster', snippet: 'The only real alpine coaster in the Netherlands.', source: 'duckduckgo' }];
const PLACE = { name: 'Alpine coaster', kind: 'Attraction', address: 'Landgraaf, Netherlands', lat: 50.9, lon: 6.0, osm: 'W1' };
const sse = (text) => [...text.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map(([, e, d]) => [e, JSON.parse(d)]);
const streamOf = (pieces) => new ReadableStream({ start(c) { for (const p of pieces) c.enqueue(new TextEncoder().encode(p)); c.close(); } });

describe('AI overview', () => {
  test('the prompt numbers web results then places, and asks for citations in the query language', () => {
    const { sources, messages } = buildPrompt('coaster landgraaf', WEB, [PLACE]);
    expect(sources.map((s) => [s.n, s.kind])).toEqual([[1, 'web'], [2, 'place']]);
    expect(messages[1].content).toContain('[2] Alpine coaster (a place on the map)');
    expect(SYSTEM).toContain('same language as the query');
    expect(SYSTEM).toContain('[1]');
  });

  test('both stream shapes of Workers AI are read', () => {
    expect(pieceOf('data: {"response":"Hi"}')).toBe('Hi');
    expect(pieceOf('data: {"choices":[{"delta":{"content":"Yo"}}]}')).toBe('Yo');
    expect(pieceOf('data: [DONE]')).toBe('');
    expect(pieceOf(': keep-alive')).toBe('');
  });

  test('it streams steps, sources, the text and done, and keeps the answer in the cache', async () => {
    const fetch = async (u) => (String(u).includes('wikipedia') ? Response.json({ query: { search: [{ title: 'Alpine coaster Landgraaf', snippet: 'alpine coaster landgraaf' }] } }) : String(u).includes('photon') ? Response.json({ features: [] }) : new Response('', { status: 503 }));
    const saved = new Map();
    const cache = { match: async (r) => saved.get(r.url)?.clone(), put: async (r, res) => saved.set(r.url, res) };
    let asked = null;
    // Split across chunks on purpose: a line may arrive in two pieces.
    const AI = { run: async (model, opts) => ((asked = { model, opts }), streamOf(['data: {"response":"**Alpine', ' coaster** [1]"}\n\ndata: {"response":" yes."}\n\n', 'data: [DONE]\n\n'])) };
    const waits = [];
    const r = overviewResponse('alpine coaster landgraaf', { AI }, { fetch, cache, waitUntil: (p) => waits.push(p) });
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const events = sse(await r.text());
    await Promise.all(waits);
    expect(events.map(([e]) => e)).toEqual(['step', 'step', 'sources', 'step', 'delta', 'delta', 'final', 'done']);
    expect(events.filter(([e]) => e === 'delta').map(([, d]) => d.t).join('')).toBe('**Alpine coaster** [1] yes.');
    expect(asked.model).toBe(OVERVIEW_MODEL);
    expect(asked.opts.stream).toBe(true);
    // Second time: from the cache, no model call.
    asked = null;
    const again = sse(await overviewResponse('Alpine Coaster Landgraaf', { AI }, { fetch, cache }).text());
    expect(asked).toBeNull();
    expect(again.map(([e]) => e)).toEqual(['sources', 'delta', 'done']);
  });

  // Live, 2026-11-28: "alpine coaster landgraaf" from Cloudflare got only arXiv papers, and the model added bullets
  // with facts that were in no source ("miniature models of famous landmarks").
  test('a bullet that cites nothing is dropped; cited lines stay', () => {
    expect(keepCited('**Alpine Coaster** is in Landgraaf [1].\n- Steep turns [2]\n- Miniature landmarks too.\n- Open daily [1][3]')).toBe('**Alpine Coaster** is in Landgraaf [1].\n- Steep turns [2]\n- Open daily [1][3]');
    expect(SYSTEM).toContain('EVERY sentence and EVERY bullet ends with its source number');
  });

  test('off-topic papers are not web results', async () => {
    const fetch = async (u) => {
      const s = String(u);
      if (s.includes('arxiv')) return new Response('<feed><entry><title>A Note on the Structure of Roller Coaster Permutations</title><id>http://arxiv.org/abs/1605.02415v1</id><summary>Permutations.</summary></entry></feed>');
      if (s.includes('wikipedia')) return Response.json({ query: { search: [{ title: 'Alpine coaster', snippet: 'An alpine coaster in Landgraaf' }] } });
      return new Response('', { status: 503 });
    };
    const r = await searchWeb('alpine coaster landgraaf', { fetch, cache: null });
    expect(r.results.map((x) => x.source)).toEqual(['wikipedia']);
  });

  test("the top place's own website is a source", () => {
    const { sources } = buildPrompt('coaster landgraaf', [], [PLACE], { website: 'https://www.snowworld.com/landgraaf', description: 'Real snow and an alpine coaster.' });
    expect(sources.map((s) => [s.n, s.title, s.host])).toEqual([[1, 'Alpine coaster: official website', 'snowworld.com'], [2, 'Alpine coaster', 'maps.flisk.si']]);
  });

  test('without the AI binding there is a polite error, not a broken page', async () => {
    const events = sse(await overviewResponse('x y', {}, { fetch: async () => new Response(''), cache: null }).text());
    expect(events).toEqual([['error', { message: 'The AI overview is not available here.' }]]);
  });

  test('/api/overview is routed, and the All tab shows the thinking box', async () => {
    // EventSource from the page itself: the guard lets it through only with this header (see src/guard.js).
    const r = await handle(new Request('https://search.flisk.si/api/overview?q=', { headers: { 'sec-fetch-site': 'same-origin' } }), {}, { cache: null });
    expect(sse(await r.text())[0][0]).toBe('error');
    const html = resultsPage({ q: 'a</script>', tab: 'all', web: WEB, places: [], tile: null, chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si' });
    expect(html).toContain('AI overview');
    expect(html).toContain('Thinking');
    expect(html).toContain("new EventSource('/api/overview?q='");
    expect(html).not.toContain('a</script>');
    expect(resultsPage({ q: 'a', tab: 'web', web: WEB, places: [], tile: null, chat: 'c', maps: 'm' })).not.toContain('id="ov"');
  });
});

describe('place details', () => {
  test('the official site is the result named like the place, not a guide or a wiki', () => {
    const results = [{ url: 'https://www.dutch-guide.com/attractions/snowworld' }, { url: 'https://en.wikipedia.org/wiki/SnowWorld' }, { url: 'https://www.snowworld.com/nl/rucphen-breda' }];
    expect(officialSite('SnowWorld Rucphen-Breda', results)).toBe('https://www.snowworld.com/');
    expect(officialSite('Ljubljana Castle', [{ url: 'https://www.ljubljanskigrad.si/en' }])).toBe('');
    expect(officialSite('Ljubljanski grad', [{ url: 'https://www.ljubljanskigrad.si/en' }])).toBe('https://www.ljubljanskigrad.si/');
  });

  test('phone, hours, photo and description come from the page JSON-LD and meta tags', () => {
    const html = `<html><head><meta property="og:image" content="/og.jpg"><meta name="description" content="Real snow all year.">
      <script type="application/ld+json">{"@graph":[{"@type":"SkiResort","telephone":"+31 88 060 0000","openingHoursSpecification":[{"dayOfWeek":["Monday","Tuesday","Wednesday","Thursday","Friday"],"opens":"09:00:00","closes":"23:00:00"},{"dayOfWeek":"https://schema.org/Saturday","opens":"08:00","closes":"23:00"}]}]}</script></head>
      <body><img src="/img/logo.png"><img src="/img/slope.jpg" width="1200"><img src="/img/tiny.jpg" width="40"><a href="javascript:alert(1)">x</a></body></html>`;
    const s = readSite(html, 'https://www.snowworld.com/');
    expect(s.phone).toBe('+31 88 060 0000');
    expect(s.hours).toBe('Mo-Fr 09:00-23:00; Sa 08:00-23:00');
    expect(s.image).toBe('https://www.snowworld.com/og.jpg');
    expect(s.images).toEqual(['https://www.snowworld.com/img/slope.jpg']);
    expect(s.description).toBe('Real snow all year.');
  });

  test('only real phone numbers and http(s) links get through', () => {
    expect(cleanPhone('tel:+386 1 306 42 93; +386 2')).toBe('+386 1 306 42 93');
    expect(cleanPhone('call us')).toBe('');
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('/a', 'https://x.si/b')).toBe('https://x.si/a');
    expect(safeUrl('', 'https://x.si/b')).toBe('');
  });

  test('OSM tags first, then the website, Wikidata, Wikipedia and Commons photos, all in one answer', async () => {
    const fetch = async (u) => {
      const s = String(u);
      if (s.includes('nominatim.openstreetmap.org/lookup')) return Response.json([{ extratags: { website: 'snowworld.com/landgraaf', opening_hours: 'Mo-Su 09:00-22:00', wikidata: 'Q7', wheelchair: 'yes' } }]);
      if (s.includes('wikidata.org')) return Response.json({ entities: { Q7: { claims: { P18: [{ mainsnak: { datavalue: { value: 'Snow World.jpg' } } }] }, sitelinks: { enwiki: { title: 'SnowWorld Landgraaf' } } } } });
      if (s.includes('wikipedia.org/api/rest_v1')) return Response.json({ extract: 'An indoor ski slope.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/SnowWorld_Landgraaf' } } });
      if (s.includes('commons.wikimedia.org/w/api.php')) return Response.json({ query: { pages: { 1: { imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/t.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:T.jpg' }] } } } });
      if (s.startsWith('https://snowworld.com/landgraaf')) return new Response('<script type="application/ld+json">{"@type":"LocalBusiness","telephone":"+31 45 000 00 00"}</script>', { headers: { 'content-type': 'text/html' } });
      return new Response('', { status: 404 });
    };
    const d = await placeDetails({ osm: 'W1', name: 'SnowWorld Landgraaf', lat: 50.9, lon: 6.0 }, { fetch, cache: null });
    expect(d.website).toBe('https://snowworld.com/landgraaf');
    expect(d.websiteFrom).toBe('OpenStreetMap');
    expect(d.phone).toBe('+31 45 000 00 00');
    expect(d.hours).toEqual(['Mo-Su 09:00-22:00']);
    expect(d.description).toBe('An indoor ski slope.');
    expect(d.wheelchair).toBe('yes');
    expect(d.photos.map((p) => p.credit)).toEqual(['Wikimedia Commons', 'Wikimedia Commons']);
    expect(d.photos[0].src).toContain('Special:FilePath/Snow_World.jpg');
  });

  test('/api/details needs an OSM id or a name', async () => {
    expect((await handle(new Request('https://search.flisk.si/api/details'), {}, { cache: null })).status).toBe(400);
  });
});

describe('dogfood 2026-11-29: "coffee near Ljubljana"', () => {
  const { titled } = require('../src/web.js');
  const { rankPlaces, topicOf } = require('../src/places.js');
  const { countOf } = require('../src/page.js');

  test('a Wikipedia page counts only with a topic word in its title', () => {
    expect(titled('coffee near Ljubljana', { title: 'Brussels Airport' })).toBe(false);
    expect(titled('coffee near Ljubljana', { title: 'Coffee culture in Ljubljana' })).toBe(true);
  });

  test('the web search drops closest-page Wikipedia results that only mention the words', async () => {
    const fetch = async (url) => {
      if (String(url).includes('wikipedia.org')) return Response.json({ query: { search: [{ title: 'Brussels Airport', snippet: 'a Starbucks coffee shop; flights to Ljubljana' }, { title: 'Ljubljana', snippet: 'coffee houses line the river in Ljubljana' }] } });
      return new Response('', { status: 503 });
    };
    const r = await searchWeb('coffee near Ljubljana', { fetch, cache: null, only: ['wikipedia'] });
    expect(r.results.map((x) => x.title)).toEqual(['Ljubljana']);
  });

  test('places: the topic before "near" wins over a name holding the "where" half', () => {
    const places = [
      { name: 'Camping & Camper Stop near Ljubljana', kind: 'Camp site', tag: 'tourism=camp_site' },
      { name: 'COFFEE PARK', kind: 'Bar', tag: 'amenity=bar' },
      { name: 'Renaissance Specialty', kind: 'Cafe', tag: 'amenity=cafe' },
    ];
    const ranked = rankPlaces('coffee near Ljubljana', places).map((p) => p.name);
    expect(ranked[ranked.length - 1]).toBe('Camping & Camper Stop near Ljubljana');
    expect(ranked.slice(0, 2).sort()).toEqual(['COFFEE PARK', 'Renaissance Specialty']);
    expect(topicOf('best pizza in Ljubljana')).toEqual({ words: ['pizza'], area: true });
  });

  test('counts are singular for one', () => {
    expect(countOf(1, 'web result')).toBe('1 web result');
    expect(countOf(4, 'place')).toBe('4 places');
  });
});

describe('dogfood 2026-11-29: addresses', () => {
  const { toPlace } = require('../src/places.js');
  test('a bike route is not used as the street', () => {
    const f = { geometry: { coordinates: [6.0218, 50.8748] }, properties: { name: 'SnowWorld Landgraaf', street: 'MTB route Parkstad Halfpipe', postcode: '6372 XH', city: 'Landgraaf', country: 'Netherlands', osm_type: 'W', osm_id: 283482300, osm_key: 'leisure', osm_value: 'sports_centre' } };
    expect(toPlace(f).address).toBe('6372 XH Landgraaf, Netherlands');
  });
  test('real streets stay, including French "Route de"', () => {
    const f = { geometry: { coordinates: [4.8, 45.7] }, properties: { name: 'Boulangerie', street: 'Route de Lyon', housenumber: '12', city: 'Vienne', country: 'France' } };
    expect(toPlace(f).address).toBe('Route de Lyon 12, Vienne, France');
  });
});

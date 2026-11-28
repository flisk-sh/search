// The MCP product definition for search.flisk.si: four read-only tools, two prompts, the instructions.
// Every tool calls the same functions as the HTTP API, with the same deps and caches, so fair use is unchanged.
import { searchWeb, cleanQuery } from './web.js';
import { searchPlaces, reversePlace, coord } from './places.js';
import { placeDetails } from './details.js';
import { reply, problem } from './mcp.js';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const OSM = /^[NWR]\d{1,12}$/;
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const has = (v) => v !== undefined && v !== null && v !== '';

const Q = { type: 'string', maxLength: 200, description: 'What to look for, in plain words, up to 200 characters.' };
const LAT = { type: 'number', minimum: -90, maximum: 90, description: 'Latitude in decimal degrees.' };
const LON = { type: 'number', minimum: -180, maximum: 180, description: 'Longitude in decimal degrees.' };

const tools = [
  {
    name: 'search_web',
    title: 'Search the web',
    description: 'Search the web (Wikipedia, Hacker News, GitHub, Stack Overflow, arXiv and a general web index) and return the best matches: title, url, snippet and the source of each.',
    inputSchema: { type: 'object', properties: { q: Q }, required: ['q'], additionalProperties: false },
    annotations: READ_ONLY,
    async run(a, deps) {
      const q = cleanQuery(a.q);
      if (!q) return problem('q is required: say what to search for.');
      const r = await searchWeb(q, deps);
      return reply({ q, results: r.results || [], ...(r.error ? { note: r.error } : {}) });
    },
  },
  {
    name: 'search_places',
    title: 'Search for places',
    description: 'Find places (shops, cafes, sights, addresses, towns) on the OpenStreetMap map. Give lat and lon to prefer places near that point. Each place has a name, address, kind, lat, lon and an osm id that place_details accepts.',
    inputSchema: { type: 'object', properties: { q: Q, lat: LAT, lon: LON }, required: ['q'], additionalProperties: false },
    annotations: READ_ONLY,
    async run(a, deps) {
      const q = cleanQuery(a.q);
      if (!q) return problem('q is required: say which place to find.');
      if (has(a.lat) !== has(a.lon)) return problem('Give lat and lon together, or neither.');
      const lat = has(a.lat) ? coord(a.lat, 90) : null;
      const lon = has(a.lon) ? coord(a.lon, 180) : null;
      if (has(a.lat) && (lat == null || lon == null)) return problem('lat must be a number from -90 to 90 and lon from -180 to 180.');
      return reply({ q, places: await searchPlaces(q, { lat, lon, ...deps }) });
    },
  },
  {
    name: 'reverse_geocode',
    title: 'What is at a point',
    description: 'Say what is at a latitude and longitude: the nearest named place with its address. place is null when nothing is found.',
    inputSchema: { type: 'object', properties: { lat: LAT, lon: LON }, required: ['lat', 'lon'], additionalProperties: false },
    annotations: READ_ONLY,
    async run(a, deps) {
      const lat = coord(a.lat, 90);
      const lon = coord(a.lon, 180);
      if (lat == null || lon == null) return problem('lat (-90 to 90) and lon (-180 to 180) are required numbers.');
      return reply({ lat, lon, place: await reversePlace(lat, lon, deps) });
    },
  },
  {
    name: 'place_details',
    title: 'Details of a place',
    description: 'Look up the website, phone number, opening hours and a short description of a place. Pass the place name, and the osm id and town from search_places when you have them.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 120, description: 'The place name, for example "Cafe Central".' },
        osm: { type: 'string', pattern: '^[NWR]\\d{1,12}$', description: 'OpenStreetMap id from search_places, such as N123 or W456.' },
        town: { type: 'string', maxLength: 80, description: 'The town or city, to tell places with the same name apart.' },
        lat: LAT,
        lon: LON,
      },
      required: ['name'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    async run(a, deps) {
      const osmRaw = str(a.osm);
      if (osmRaw && !OSM.test(osmRaw)) return problem('osm must look like N123, W456 or R789.');
      const name = cleanQuery(a.name).slice(0, 120);
      if (!name) return problem('name is required: say which place you mean.');
      if (has(a.lat) !== has(a.lon)) return problem('Give lat and lon together, or neither.');
      const lat = has(a.lat) ? coord(a.lat, 90) : null;
      const lon = has(a.lon) ? coord(a.lon, 180) : null;
      if (has(a.lat) && (lat == null || lon == null)) return problem('lat must be a number from -90 to 90 and lon from -180 to 180.');
      const town = cleanQuery(a.town).slice(0, 80);
      return reply({ name, details: await placeDetails({ osm: osmRaw, name, town, lat, lon }, deps) });
    },
  },
].map((t) => ({ ...t, annotations: { ...t.annotations, title: t.title } }));

const asked = (q) => String(q).replace(/\s+/g, ' ').trim().slice(0, 200);
const prompts = [
  {
    name: 'search_the_web',
    title: 'Search the web',
    description: 'Look something up on the web and answer with sources.',
    arguments: [{ name: 'q', description: 'What to look up.', required: true }],
    build: ({ q }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Use the search_web tool to look up: ${asked(q)}\nThen answer from the results, and link each source you used.` } }] }),
  },
  {
    name: 'find_a_place',
    title: 'Find a place',
    description: 'Find a place on the map and say how to reach it.',
    arguments: [{ name: 'q', description: 'The place to find, for example "bakery in Ljubljana".', required: true }],
    build: ({ q }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Use the search_places tool to find: ${asked(q)}\nThen call place_details for the best match and tell me its address, website, phone and opening hours.` } }] }),
  },
];

export const searchProduct = {
  serverName: 'flisk-search',
  version: '1.0.0',
  instructions: 'search.flisk.si searches the web and the OpenStreetMap map. Everything is read-only and needs no account. Use search_web for facts and pages, search_places to find a place, place_details for a place\'s website, phone and hours, and reverse_geocode to name a point on the map. Results come from free public sources, so ask for what you need once rather than in bursts.',
  tools,
  prompts,
};

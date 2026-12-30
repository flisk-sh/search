// The API of Flisk Search: /v1 (docs/adr/0007), by the rules every Flisk API follows (flisk-sh/platform ADR 0022). openapi.js describes it,
// and a test compares the two. Nothing a caller asks is stored or logged.
import { writeAnswer } from './answer.js';
import { ApiError, HEADERS, json } from './api-error.js';
import { CALLS_FOR_ALL, CALLS_PER_PERSON, charge, findKey, giveBack, nextDay, today } from './keys.js';
import { highlightsOf, MAX_TEXT, ReadError, readPage } from './read-page.js';
import { startReader } from './reader.js';
import { ROUTES as SITES, routeOf } from './sites.js';
import { bestSources, readRules } from './gate.js';
import { MAX_QUERY, searchWeb } from './web.js';
import { tellCall } from './usage.js';
import { topicWords } from './words.js';
import { failed as traceError } from '../web/kit/server/trace.js';

export const MAX_FOUND = 10;
export const MAX_READ = 5; // pages opened for one call: each takes several of the 50 requests a free Worker may make
export const MAX_SITES = 5;
// Where the API finds pages. Not our SearXNG and not DuckDuckGo: what they give comes from Bing and Brave, whose terms do not let us pass it
// on to other people's products (docs/adr/0007, "Whose results are they?"). The search page for people still uses them.
export const API_SOURCES = ['wikipedia', 'hackernews', 'github', 'stackoverflow', 'arxiv', 'ranker', 'flisk'];
const BODY_CHARS = 20_000;
const REQUESTS = 48;

export { ApiError, HEADERS };
const bad = (message, hint) => new ApiError(400, 'bad_request', message, { hint });

const DOCS = 'https://search.flisk.si/openapi.json';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A field we do not have is refused by its name. Ignoring it would let a caller think that it worked. */
function onlyFields(value, known, where = '') {
  for (const name of Object.keys(value)) if (!known.includes(name)) throw new ApiError(400, 'unknown_field', `This API has no field "${`${where}${name}`.slice(0, 80)}".`, { hint: `It has: ${known.map((k) => where + k).join(', ')}.` });
}
function flag(value, name) {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw bad(`"${name}" is true or false.`);
  return value;
}
/** true, false, or { maxCharacters }: how much text to give, 0 for none. */
function textOf(value, name, missing) {
  if (value === undefined) return missing;
  if (!isObject(value)) return flag(value, name) ? MAX_TEXT : 0;
  onlyFields(value, ['maxCharacters'], `${name}.`);
  const n = value.maxCharacters ?? MAX_TEXT;
  if (!Number.isInteger(n) || n < 1 || n > MAX_TEXT) throw bad(`"${name}.maxCharacters" is a whole number from 1 to ${MAX_TEXT}.`);
  return n;
}
function sitesOf(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_SITES) throw bad(`"${name}" is a list of at most ${MAX_SITES} sites.`);
  return value.map((s) => {
    const site = typeof s === 'string' ? s.trim().toLowerCase() : '';
    if (site.length > 253 || !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$/.test(site)) throw bad(`"${name}" takes names of sites, such as example.com.`, 'Leave out https:// and the path.');
    return site;
  });
}

/** Reads and checks the body of a search. */
export function searchInput(body) {
  onlyFields(body, ['query', 'numResults', 'includeDomains', 'excludeDomains', 'contents']);
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (!query) throw bad('"query" is missing. Say what to look for.');
  if (query.length > MAX_QUERY) throw bad(`"query" is longer than ${MAX_QUERY} characters.`);
  if (body.contents !== undefined && !isObject(body.contents)) throw bad('"contents" is an object, such as {"highlights": true}.');
  const contents = body.contents ?? {};
  onlyFields(contents, ['text', 'highlights'], 'contents.');
  const maxText = textOf(contents.text, 'contents.text', 0);
  const highlights = flag(contents.highlights, 'contents.highlights');
  const most = maxText || highlights ? MAX_READ : MAX_FOUND;
  const numResults = body.numResults ?? MAX_READ;
  if (!Number.isInteger(numResults) || numResults < 1 || numResults > most) throw bad(`"numResults" is a whole number from 1 to ${most}${most === MAX_READ ? ' when you ask for contents' : ''}.`);
  return { query, numResults, sites: sitesOf(body.includeDomains, 'includeDomains'), notSites: sitesOf(body.excludeDomains, 'excludeDomains'), maxText, highlights };
}
/** Reads and checks the body of a call for contents. */
export function contentsInput(body) {
  onlyFields(body, ['urls', 'text']);
  const { urls } = body;
  if (!Array.isArray(urls) || !urls.length || urls.length > MAX_READ || !urls.every((u) => typeof u === 'string' && u.length <= 2000)) throw bad(`"urls" is a list of 1 to ${MAX_READ} addresses.`);
  const maxText = textOf(body.text, 'text', MAX_TEXT);
  if (!maxText) throw bad('"text" cannot be false here: the text is what this call gives.');
  return { urls, maxText };
}

/** fetch that stops before the Worker may make no more requests, so a page is left out and the call still answers. */
const sparing = (fetch) => { let left = REQUESTS; return (...args) => (left-- > 0 ? fetch(...args) : Promise.reject(new ReadError('too_much', 'This call opened too many addresses already. Ask for fewer pages at once.'))); };
const withLimits = (deps) => ({ ...deps, memo: new Map(), fetch: sparing(deps.fetch ?? ((...args) => globalThis.fetch(...args))), cache: deps.cache === undefined ? globalThis.caches?.default : deps.cache });
const requestId = () => crypto.randomUUID();
const failed = (e) => (e instanceof ReadError ? { code: e.code, message: e.message } : { code: 'unreachable', message: 'The page could not be read.' });

export async function search(input, given, { best = false } = {}) {
  const { query, numResults, sites, notSites, maxText, highlights } = input;
  const deps = withLimits(given);
  const found = await searchWeb(query, { ...deps, only: API_SOURCES, searx: null, strict: true, limit: MAX_FOUND, sites, notSites });
  if (found.error === 'upstream_unavailable') throw new ApiError(503, 'sources_down', 'None of the places we search answered. Try again in a minute.', { headers: { 'retry-after': '60' } });
  const pages = (best ? bestSources(found.results ?? []) : found.results ?? []).slice(0, numResults);
  const read = maxText || highlights ? await Promise.all(pages.map((r) => readPage(r.url, deps).catch(() => null))) : [];
  const words = topicWords(query);
  return {
    requestId: requestId(),
    results: pages.map((r, i) => {
      const page = read[i];
      const marks = highlights && page ? highlightsOf(page.text, words) : [];
      return {
        title: r.title,
        url: r.url,
        publishedDate: page?.publishedDate ?? null,
        ...(highlights ? { highlights: marks.length ? marks : [r.snippet].filter(Boolean) } : {}),
        ...(maxText ? { text: page ? page.text.slice(0, maxText) : null } : {}),
        source: r.source,
      };
    }),
    ...(found.shownFor ? { shownFor: found.shownFor } : {}),
    ...(found.degraded ? { degraded: true } : {}),
  };
}

/** Reads and checks the body of a call for an answer: a search whose pages are always read. */
export function answerInput(body) {
  onlyFields(body, ['query', 'numResults', 'includeDomains', 'excludeDomains']);
  return searchInput({ ...body, contents: { highlights: true } });
}
/** An answer with its sources. Without a page nothing is asked of the model, and `answer` is null. */
export async function answer(input, given, who) {
  const { results, requestId: id, shownFor, degraded } = await search(input, given, { best: true });
  const written = results.length ? await writeAnswer(input.query, results, { ...who, fetch: given.fetch ?? ((...args) => globalThis.fetch(...args)) }) : { answer: null, citations: [] };
  return { requestId: id, ...written, ...(shownFor ? { shownFor } : {}), ...(degraded ? { degraded } : {}) };
}

export async function contents({ urls, maxText }, given) {
  const deps = withLimits(given);
  const results = [];
  const statuses = [];
  const read = await Promise.all(urls.map((url) => readPage(url, deps).then((page) => ({ page }), (e) => ({ error: failed(e) }))));
  read.forEach(({ page, error }, i) => {
    statuses.push(error ? { url: urls[i], status: 'error', error } : { url: urls[i], status: 'success' });
    if (page) results.push({ title: page.title, url: page.url, publishedDate: page.publishedDate, text: page.text.slice(0, maxText) });
  });
  return { requestId: requestId(), results, statuses };
}

/** Counts a call, makes it, and gives it back when it failed on our side. The cabinet's "Try it" uses it too. A call that stays counted is also told to Flisk Usage. */
export async function counted(env, userId, keyId, work, now = Date.now(), waitUntil = undefined) {
  const db = env.DB;
  const counts = await charge(db, userId, keyId, now);
  if (counts !== 'ok') {
    const wait = String(Math.max(1, Math.ceil((nextDay(now) - now) / 1000)));
    throw new ApiError(429, counts === 'person' ? 'day_limit' : 'day_limit_all', counts === 'person' ? `You made your ${CALLS_PER_PERSON} calls of today.` : `Everybody together made the ${CALLS_FOR_ALL} calls of today.`, { hint: 'Counting starts again at 00:00 UTC.', headers: { 'retry-after': wait } });
  }
  try {
    const done = await work();
    tellCall(env, userId, now, waitUntil);
    return done;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) await giveBack(db, userId, keyId, now);
    else tellCall(env, userId, now, waitUntil);
    throw e;
  }
}

export async function bodyOf(request) {
  const text = await request.text();
  if (text.length > BODY_CHARS) throw new ApiError(413, 'too_large', 'The body of the request is too large.');
  let body;
  try { body = JSON.parse(text); } catch { throw bad('The body is not JSON.', 'Send content-type: application/json and an object.'); }
  if (!isObject(body)) throw bad('The body is a JSON object.');
  return body;
}

const paid = (check, run) => async ({ request, env, key, deps, now }) => {
  const input = check(await bodyOf(request));
  return counted(env, key.userId, key.id, () => run(input, deps, { env, userId: key.userId, now }), now, deps.waitUntil);
};
/** A call about sites (sites.js), from the API or from the cabinet: { status, body }. One that changes something is counted. */
export async function siteCall({ call, id, request, env, userId, keyId, deps = {}, now, wake }) {
  await readRules(deps.fetch);
  const query = Object.fromEntries(new URL(request.url).searchParams);
  onlyFields(query, call.query ?? []);
  const body = call.body ? await bodyOf(request) : {};
  onlyFields(body, call.body ?? []);
  const work = () => call.run({ db: env.DB, userId, id, body, query, now, wake, deps: withLimits(deps) });
  return call.free ? work() : counted(env, userId, keyId, work, now, deps.waitUntil);
}
const siteRoutes = Object.fromEntries(Object.entries(SITES).map(([path, methods]) => [`/v1${path}`, Object.fromEntries(Object.entries(methods).map(([method, call]) => [method, async (given) => {
  const { status = 200, body } = await siteCall({ ...given, call, userId: given.key.userId, keyId: given.key.id });
  return json(body, status);
}]))]));

/** Every call of the API. A test compares this list with openapi.js. */
export const ROUTES = {
  '/v1/search': { POST: paid(searchInput, search) },
  '/v1/contents': { POST: paid(contentsInput, contents) },
  '/v1/answer': { POST: paid(answerInput, answer) },
  '/v1/usage': {
    GET: async ({ env, key, now }) => {
      const { day, keyCalls, ...person } = await today(env.DB, key.userId, key.id, now);
      return { day, key: { name: key.name, calls: keyCalls }, person: { calls: person.calls, limit: person.limit, left: person.left }, resetsAt: person.resetsAt };
    },
  },
  ...siteRoutes,
};

export const isApi = (path) => path === '/v1' || path.startsWith('/v1/');
export const tooMany = () => new ApiError(429, 'too_fast', 'Too many calls from this address. Try again in a minute.', { headers: { 'retry-after': '60' } }).answer();

export async function handleApi(request, env, deps = {}, now = Date.now()) {
  try {
    const { pathname } = new URL(request.url);
    const site = routeOf(pathname.slice(3));
    const route = site ? ROUTES[`/v1${site.path}`] : Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : null;
    if (!route) throw new ApiError(404, 'not_found', 'This API has no such address.', { hint: `Every call is in ${DOCS}` });
    const run = Object.hasOwn(route, request.method) ? route[request.method] : null;
    if (!run) throw new ApiError(405, 'method', `Use ${Object.keys(route).join(' or ')} here.`, { headers: { allow: Object.keys(route).join(', ') } });
    if (!env.DB) throw new ApiError(503, 'not_ready', 'The API is not ready yet.');
    const given = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    const key = given ? await findKey(env.DB, given) : null;
    if (!key) throw new ApiError(401, 'bad_key', given ? 'This key does not work. It may have been removed.' : 'The call has no key.', { hint: 'Make a key at https://search.flisk.si/console/keys and send it as Authorization: Bearer <key>.', headers: { 'www-authenticate': 'Bearer' } });
    const wake = async () => { if (env.READER) await startReader(env.READER); };
    const answer = await run({ request, env, key, deps, now, wake, id: site?.id });
    return answer instanceof Response ? answer : json(answer);
  } catch (e) {
    if (e instanceof ApiError) return e.answer();
    // Never the question: only what kind of thing broke.
    console.error('api', e instanceof Error ? e.stack : e);
    traceError(request, e);
    return new ApiError(500, 'broken', 'Something broke on our side. Try again.').answer();
  }
}

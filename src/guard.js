// Bots and the free plan. search.flisk.si runs on Workers Free: 100,000 requests a day for the whole account, 50
// subrequests per request, and 10,000 Workers AI neurons a day shared with chat.flisk.si. One scraper walking ?q=
// URLs spends all three, and every hit used to reach the full search. Three gates run before any search work:
//   1. a crawler that names itself gets a 403 (search engines are let through; /mcp and /api stay open for agents),
//   2. an address over its budget gets a 429 — the Workers rate limiting binding, counted per data centre, no storage,
//   3. the AI overview answers only the page itself: it is the one route that spends neurons.
// Requests blocked here never reach the sources, so an attack costs a response and nothing upstream.
import { isApi, tooMany } from './v1.js';

export const CRAWLERS =
  /(bytespider|ccbot|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|anthropic-ai|perplexitybot|amazonbot|applebot-extended|meta-externalagent|facebookbot|googleother|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|dataforseo|serpstatbot|blexbot|zoominfobot|imagesiftbot|diffbot|scrapy|headlesschrome|phantomjs|puppeteer|playwright|selenium)/i;

// Only names on the list. A missing user agent is left alone: some API clients send none, and tests and `bun dev`
// look like that, while the scrapers that actually flood the site announce a browser or a crawler.
export const isCrawler = (ua = '') => CRAWLERS.test(String(ua));

const NO_INDEX = { 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' };

// Plain text, never cached: a bot that retries should not get a cached 403 that hides a fixed state.
export const refuse = (message, status = 403, extra = {}) =>
  new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...NO_INDEX, ...extra } });

// The page loads /api/overview with EventSource from search.flisk.si, so a real browser sends one of these two.
// A crawler or a script that found the URL in the HTML sends neither.
export const fromThePage = (request, env) => {
  if (request.headers.get('sec-fetch-site') === 'same-origin') return true;
  const self = String(env.PUBLIC_ORIGIN || 'https://search.flisk.si').replace(/\/+$/, '');
  const ref = request.headers.get('referer') || '';
  return ref === self || ref.startsWith(`${self}/`);
};

// The binding from wrangler.toml ([[ratelimit]]). Missing in dev and in tests: the gate is skipped, never thrown.
export async function overBudget(request, limiter) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (!ip || typeof limiter?.limit !== 'function') return false;
  try {
    const { success } = await limiter.limit({ key: ip });
    return success === false;
  } catch {
    return false; // a limiter that is down must not take the site down with it
  }
}

// Returns a response to send instead of searching, or null to carry on. robots.txt is never gated: a crawler has to
// read it to learn it is not wanted.
export async function guard(request, env = {}) {
  const path = new URL(request.url).pathname;
  if (path === '/robots.txt') return null;

  // These are for programs and agents by design: their user agents look like bots, so they are judged only by the budget.
  const isForPrograms = path === '/mcp' || isApi(path) || ['/openapi.json', '/llms.txt', '/bot'].includes(path);
  if (!isForPrograms && isCrawler(request.headers.get('user-agent'))) {
    return refuse('This is a search page for people. Agents can use /mcp, developers /v1 (see https://search.flisk.si/llms.txt).');
  }
  if ((await overBudget(request, env.RATE)) === true) {
    if (isApi(path)) return tooMany();
    return refuse('Too many requests from this address. Try again in a minute.', 429, { 'retry-after': '60' });
  }
  if (path === '/api/overview' && !fromThePage(request, env)) {
    return refuse('The AI overview is only for the search page itself. Use /api/search for results without it.');
  }
  return null;
}

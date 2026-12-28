// The ethics gate in Search (docs/adr/0010; flisk-sh/connectors ADR 0174). The list is not here: connectors.flisk.si/ethics/rules.json says which
// places are trusted and which are blocked, for every Flisk site. `ethics-rules.json` is a copy for when that cannot be read.
// The check, `ethics.js`, comes from flisk-sh/gel (templates/shared/ethics): never edit it here.
import COPY from './ethics-rules.json';
import { judge, loadRules } from './ethics.js';

const SHARED_SECONDS = 60; // the list is read from Connectors once a minute at most in a data centre, however many Workers run there
let rules = COPY;

/** Reads the list, at most once in five minutes for each running Worker. Wait for it before you ask isBlocked or isTrusted. It never fails. */
export async function readRules(fetch = globalThis.fetch, cache = globalThis.caches?.default) {
  rules = await loadRules(async (url, init) => {
    const kept = await cache?.match(url).catch(() => null);
    if (kept) return kept;
    const r = await fetch(url, init);
    if (!r.ok) return r;
    const body = await r.text();
    await cache?.put(url, new Response(body, { headers: { 'cache-control': `public, max-age=${SHARED_SECONDS}` } })).catch(() => {});
    return new Response(body);
  }, COPY);
}

/** A person took the place off for good. A name takes its subdomains with it. */
export const isBlocked = (address) => judge(address, rules) === 'blocked';
/** A person put the place on the list. */
export const isTrusted = (address) => judge(address, rules) === 'trusted';
/** What an AI answer is written from: the trusted pages when there are any, with a product that the question names, and otherwise all. */
export const bestSources = (results) => (results.some((r) => r.trusted) ? results.filter((r) => r.trusted || r.source === 'ranker') : results);
export const hasBlocked = () => rules.blocked.domains.length + rules.blocked.github.length > 0;

const FIRST_PLACES = 2;
const OURS = /(^|\.)flisk\.(si|sh)$/;
const siteOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
/** Our own sites are trusted and still get no better place in results than other people's (docs/adr/0008). */
export const isOurs = (url) => OURS.test(siteOf(url));
/** Results with `isFirst` above the others, at most two of one site: ten articles of one encyclopedia are not ten good answers. Otherwise the order stays. */
export function trustedFirst(results, isFirst) {
  const taken = new Map();
  const [above, below] = [[], []];
  for (const r of results) {
    const site = siteOf(r.url);
    const n = isFirst(r) ? (taken.get(site) ?? 0) + 1 : Infinity;
    if (n <= FIRST_PLACES) taken.set(site, n);
    (n <= FIRST_PLACES ? above : below).push(r);
  }
  return [...above, ...below];
}

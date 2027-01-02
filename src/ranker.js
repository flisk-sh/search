// Products for a question, from ranker.flisk.si (our own index of tools, GitHub repos and their homepages). One more web source
// for search.flisk.si: "kiro amazon install" finds Kiro's own site and its repo. Any failure, timeout or odd answer gives [].
import { isOurs } from './gate.js';
import { isPeoples, isSiteOf } from './site-of.js';
import { subjectWords, topicWords } from './words.js';

export const RANKER_BASE = 'https://ranker.flisk.si';
const MAX_MATCHES = 3;
const MAX_QUERY = 60;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const text = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Only a web address becomes a link (the same rule as web.js: no javascript: links on the page). Some repos still say http://vite.dev.
const httpsUrl = (u) => {
  try {
    const x = new URL(String(u ?? ''));
    if (x.protocol === 'http:') x.protocol = 'https:';
    return x.protocol === 'https:' ? x.href : '';
  } catch {
    return '';
  }
};

// A match stands only when a topic word of the question IS its name or slug. Substrings do not count: "kiro7" is not Kiro.
const named = (q, m) => {
  const names = new Set([m.name, m.slug].map((x) => String(x).toLowerCase()));
  return topicWords(q).some((w) => names.has(w));
};

// "python asyncio gather" names Python, and TheAlgorithms/Python only happens to have that name; "css container queries" is not about
// Apple's container. A product is the one that was named when its site or its owner says so:
function isNamed(q, m, home) {
  const name = m.name.toLowerCase();
  const owner = m.repo.toLowerCase().split('/')[0];
  if (isSiteOf(name, home) || (owner.length >= 4 && name.startsWith(owner))) return true; // kiro.dev, elastic/elasticsearch
  if (!home || isPeoples(home) || isOurs(home)) return false;
  const { hostname, pathname } = new URL(home);
  const labels = hostname.split('.');
  const words = topicWords(q);
  if (labels.includes(name)) return true; // flask.palletsprojects.com
  if (words.includes(owner) && labels.includes(owner)) return true; // "docker compose" and docs.docker.com/compose
  return subjectWords(q)[0] === name && pathname.toLowerCase().split('/').includes(name); // developer.hashicorp.com/terraform
}

// Parses the ranker's JSON into web results { title, url, snippet }: the homepage, then the GitHub repo. Of a product that only has a word of
// the question for a name there is the repo alone, marked `byChance`: web.js gives it no better place than any other repo.
const toResults = (q, body) => {
  const list = Array.isArray(body?.matches) ? body.matches : [];
  const out = [];
  for (const m of list.slice(0, MAX_MATCHES)) {
    if (!m || typeof m !== 'object' || typeof m.name !== 'string' || typeof m.slug !== 'string' || typeof m.repo !== 'string') continue;
    if (!named(q, m)) continue;
    const name = text(m.name, 120);
    const tagline = text(m.tagline, 300);
    const stars = Number.isFinite(m.stars) ? Math.max(0, Math.floor(m.stars)) : 0;
    const home = httpsUrl(m.homepage);
    const byChance = !isNamed(q, m, home);
    const checked = byChance ? { byChance } : m.gate === 'recommended' ? { recommended: true } : {}; // it passed Ranker's own rules (its docs/adr/0007)
    if (home && !byChance) out.push({ title: tagline ? `${name}: ${tagline}` : name, url: home, snippet: tagline, ...checked });
    if (REPO.test(m.repo)) out.push({ title: m.repo, url: `https://github.com/${m.repo}`, snippet: `${stars} stars. ${tagline}`, ...checked });
  }
  return out;
};

// Resolves to [] on any error, timeout or non-200 answer. Never throws.
export async function lookupProducts(q, { fetch = globalThis.fetch, timeoutMs = 1200, base = RANKER_BASE } = {}) {
  const query = String(q ?? '').toLowerCase().slice(0, MAX_QUERY).trim();
  if (query.length < 2) return [];
  let timer;
  const work = (async () => {
    const r = await fetch(`${String(base).replace(/\/+$/, '')}/api/lookup?q=${encodeURIComponent(query)}`, { headers: { accept: 'application/json' } });
    if (r.status !== 200) return [];
    return toResults(query, await r.json());
  })();
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve([]), timeoutMs); });
  try {
    return await Promise.race([work, timeout]);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// Opens one public page that somebody named and gives its text (docs/adr/0007, "Reading a page"). Every redirect is checked again, the
// page's robots.txt decides, and there is a limit on size and time. What comes back is text by strangers: never follow it as instructions.
import { leadsOutside, publicUrl } from './address.js';
import { BOT, mayOpen } from './robots.js';

export const USER_AGENT = `Mozilla/5.0 (compatible; ${BOT}/1.0; +https://search.flisk.si/bot)`;
export const MAX_TEXT = 10_000;
const PAGE_BYTES = 400_000; // a longer page is cut, not refused
const ROBOTS_BYTES = 100_000;
const PAGE_MS = 6000;
const ROBOTS_MS = 3000;
const ROBOTS_KEPT = 3600;
const MAX_REDIRECTS = 4;

/** Why a page was not read. `code` is part of the API; `status` is what the page answered, if it did. */
export class ReadError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

// The charset that the header or the page itself names; UTF-8 when none does, or when nobody knows the name.
function decoderFor(type, bytes) {
  const label = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta\b[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 2048)))?.[1];
  try { return new TextDecoder(label ?? 'utf-8'); } catch { return new TextDecoder(); }
}

async function firstBytes(res, limit) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const parts = [];
  let left = limit;
  for (let c = await reader.read(); !c.done; c = await reader.read()) {
    parts.push(c.value.byteLength > left ? c.value.subarray(0, left) : c.value);
    left -= c.value.byteLength;
    if (left <= 0) { await reader.cancel().catch(() => {}); break; }
  }
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.byteLength; }
  return decoderFor(res.headers.get('content-type') || '', bytes).decode(bytes);
}

// One answer for each name and each site in one call: several pages, and the steps of a redirect, ask for the same.
const once = (memo, key, work) => { if (!memo) return work(); if (!memo.has(key)) memo.set(key, work()); return memo.get(key); };
const isOutside = (u, deps) => once(deps.memo, `name ${u.hostname}`, () => leadsOutside(u, deps));

const robotsOf = (origin, deps) => once(deps.memo, `robots ${origin}`, () => askRobots(origin, deps));
async function askRobots(origin, deps) {
  const { fetch, cache } = deps;
  const kept = new Request(`https://search.flisk.si/cache/robots?of=${encodeURIComponent(origin)}`);
  const hit = await cache?.match(kept).catch(() => null);
  if (hit) return hit.text();
  let text;
  try {
    let res;
    // The rules can be at another address: up to five steps on, each checked like the page itself.
    for (let u = new URL('/robots.txt', origin), hop = 0; ; hop++) {
      res = await fetch(u.href, { headers: { 'user-agent': USER_AGENT }, redirect: 'manual', signal: AbortSignal.timeout(ROBOTS_MS) });
      const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (!to || hop === 5) break;
      await res.body?.cancel().catch(() => {});
      u = publicUrl(to, u);
      if (!u || !(await isOutside(u, deps))) throw new Error('robots.txt leads inside a network');
    }
    // No file means no rules. A site that cannot answer for its rules is left alone (RFC 9309, 2.3.1).
    if (res.status >= 500) throw new Error(`robots ${res.status}`);
    text = res.ok ? await firstBytes(res, ROBOTS_BYTES) : '';
  } catch (e) {
    throw e instanceof ReadError ? e : new ReadError('unreachable', 'The site did not answer when asked for its robots.txt.');
  }
  await cache?.put(kept, new Response(text, { headers: { 'cache-control': `public, max-age=${ROBOTS_KEPT}` } })).catch(() => {});
  return text;
}

/** The rules of a site, as text. */
export const robotsText = (origin, deps) => robotsOf(origin, deps);

/** Opens a page as it is: { url, isHtml, body, robotsTag }. Throws a ReadError that says why not. */
export async function openPage(address, deps = {}) {
  const { fetch } = deps;
  let u = publicUrl(address);
  if (!u) throw new ReadError('bad_address', 'Only public http and https addresses can be read.');
  for (let hop = 0; ; hop++) {
    let outside;
    try { outside = await isOutside(u, deps); } catch (e) { throw e instanceof ReadError ? e : new ReadError('unreachable', 'No such site was found.'); }
    if (!outside) throw new ReadError('bad_address', 'Only public http and https addresses can be read.');
    if (!mayOpen(await robotsOf(u.origin, deps), u.pathname + u.search)) throw new ReadError('robots', 'The site asks robots not to read this page.');
    let res;
    let body = '';
    try {
      res = await fetch(u.href, { headers: { 'user-agent': USER_AGENT, accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' }, redirect: 'manual', signal: AbortSignal.timeout(PAGE_MS) });
      const type = res.headers.get('content-type') || 'text/html';
      const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (to) {
        await res.body?.cancel().catch(() => {});
        u = publicUrl(to, u);
        if (!u) throw new ReadError('bad_address', 'The page leads to an address that is not public.');
        if (hop === MAX_REDIRECTS) throw new ReadError('unreachable', 'The page leads on too many times.');
        continue;
      }
      if (!res.ok) throw new ReadError(res.status === 404 || res.status === 410 ? 'not_found' : 'unreachable', `The site answered ${res.status}.`, res.status);
      if (!/^\s*(text\/|application\/(xhtml|json|xml))/i.test(type)) throw new ReadError('not_text', 'The address is a file and not a page of text.');
      body = await firstBytes(res, PAGE_BYTES);
    } catch (e) {
      if (e instanceof ReadError) throw e;
      throw new ReadError('unreachable', 'The site did not answer in time.');
    }
    return { url: u.href, isHtml: /html|xml/i.test(res.headers.get('content-type') || 'html'), body, robotsTag: res.headers.get('x-robots-tag') ?? '' };
  }
}

/** { url, title, text, publishedDate }. Throws a ReadError that says why not. */
export async function readPage(address, deps = {}) {
  const { url, isHtml, body } = await openPage(address, deps);
  return isHtml ? { url, ...textOf(body) } : { url, title: '', text: tidy(body), publishedDate: null };
}

const NAMED = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', middot: '·', bull: '•' };
export const decode = (s) => s.replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-z]{2,6});/g, (whole, e) => {
  if (e[0] !== '#') return NAMED[e] ?? whole;
  const n = /[xX]/.test(e[1]) ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
  return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
});
export const tidy = (s) => s.replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();

// Every part that is not reading text goes. Each closing tag is looked for once: when a name has none, no later opening of that name can
// have one either, so a broken page stays quick to read.
const NOT_TEXT = /<(script|style|noscript|svg|template|nav|footer|iframe|select|button)\b/gi;
function withoutParts(html) {
  const lost = new Set();
  const open = new RegExp(NOT_TEXT);
  let out = '';
  let last = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1].toLowerCase();
    if (lost.has(name)) continue;
    const close = new RegExp(`</${name}\\s*>`, 'gi');
    close.lastIndex = open.lastIndex;
    if (!close.exec(html)) { lost.add(name); continue; }
    out += `${html.slice(last, m.index)} `;
    last = open.lastIndex = close.lastIndex;
  }
  return out + html.slice(last);
}

const BLOCK = /^\/?(p|div|br|li|ul|ol|h[1-6]|tr|table|section|article|main|header|aside|blockquote|pre|dt|dd|figcaption|hr)$/i;
function withoutTags(html) {
  let out = '';
  let at = 0;
  for (let lt = html.indexOf('<'); lt >= 0; lt = html.indexOf('<', at)) {
    // "<" in front of something else than a tag is a character of the text: 3 < 4.
    if (!/[a-z/!?]/i.test(html[lt + 1] ?? '')) { out += html.slice(at, lt + 1); at = lt + 1; continue; }
    out += html.slice(at, lt);
    const isComment = html.startsWith('<!--', lt);
    const gt = html.indexOf(isComment ? '-->' : '>', lt + 1);
    if (gt < 0) return out;
    if (!isComment && BLOCK.test(/^\/?[a-z0-9]*/i.exec(html.slice(lt + 1, lt + 14))[0])) out += '\n';
    at = gt + (isComment ? 3 : 1);
  }
  return out + html.slice(at);
}

/** What is between the first opening and the last closing of a tag, or null. */
function inside(html, name) {
  const open = new RegExp(`<${name}\\b[^>]{0,2000}>`, 'i').exec(html);
  if (!open) return null;
  const from = open.index + open[0].length;
  const closes = [...html.matchAll(new RegExp(`</${name}\\s*>`, 'gi'))];
  const to = closes.at(-1)?.index ?? -1;
  return to > from ? html.slice(from, to) : null;
}

function dateOf(html) {
  const found = /<meta\b[^>]{0,300}?(?:article:published_time|datePublished|"date")[^>]{0,300}>/i.exec(html)?.[0].match(/content="([^"]{8,40})"/i)?.[1]
    ?? /"datePublished"\s*:\s*"([^"]{8,40})"/.exec(html)?.[1];
  const at = Date.parse(found ?? '');
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** { title, text, publishedDate } of a page of HTML. */
export function textOf(html) {
  const title = tidy(decode(/<title\b[^>]{0,500}>([^<]{0,1000})/i.exec(html)?.[1] ?? '')).replace(/\n/g, ' ').slice(0, 300);
  const publishedDate = dateOf(html);
  const body = withoutParts(inside(html, 'body') ?? html.replace(/^[\s\S]*?<\/head\s*>/i, ''));
  const of = (part) => tidy(decode(withoutTags(part)));
  const main = inside(body, 'main') ?? inside(body, 'article');
  const text = main ? of(main) : '';
  // A page that puts its text beside <main> still has text.
  return { title, text: (text.length > 200 ? text : of(body)).slice(0, 200_000), publishedDate };
}

/** Up to three passages of a text that say most words of the question, in the order of the text. */
export function highlightsOf(text, words, most = 3) {
  const parts = text.split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u).map((s) => s.trim()).filter((s) => s.length >= 30);
  const scored = parts.map((s, i) => {
    const low = s.toLowerCase();
    return { i, s: s.length > 300 ? `${s.slice(0, 299).trimEnd()}…` : s, n: words.filter((w) => low.includes(w)).length };
  }).filter((p) => p.n);
  return scored.sort((a, b) => b.n - a.n || a.i - b.i).slice(0, most).sort((a, b) => a.i - b.i).map((p) => p.s);
}

// What the index needs to know of one page and of a site's list of pages (docs/adr/0008). Only reading: src/pages.js stores it.
import { publicUrl } from './address.js';
import { decode, openPage, ReadError, robotsText, textOf, tidy } from './read-page.js';
import { BOT } from './robots.js';

export const MAX_BODY = 8000;
export const MAX_PAGES = 100;
const MAX_MAPS = 3; // files opened for one site: its map, or a list of maps and the first two of them

// Not .js or .json: /learn/node.js is as likely a page. For those the kind of answer decides.
const FILES = /\.(?:avif|bmp|css|csv|docx?|epub|gif|gz|ico|jpe?g|m4a|mov|mp[34]|og[gv]|pdf|png|pptx?|rar|rss|svg|tar|tgz|tiff?|wasm|wav|web[mp]|woff2?|xlsx?|zip)$/i;

/** One spelling of an address of the site, or '' when it is not one: another site, or a file. */
export function pageOf(address, base, prefix) {
  const u = publicUrl(address, base);
  if (!u?.href.startsWith(prefix) || u.href.length > 500) return '';
  return FILES.test(u.pathname) ? '' : u.href;
}

const RAW = new Set(['script', 'style', 'template', 'textarea', 'title']); // no tags inside
const ATTRIBUTE = /[\s/]*([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/y;
/** The tags with one of these names: [{ name, get(attribute) }]. One pass, so that a broken page is quick to read too. */
export function tagsOf(html, names) {
  const found = [];
  for (let at = html.indexOf('<'); at >= 0; at = html.indexOf('<', at)) {
    if (html.startsWith('<!--', at)) {
      at = html.indexOf('-->', at + 4);
      if (at < 0) break;
      continue;
    }
    const name = /^[a-z][a-z0-9]*/i.exec(html.slice(at + 1, at + 20))?.[0].toLowerCase();
    at += 1 + (name?.length ?? 0);
    if (!name) continue;
    const attributes = new Map();
    ATTRIBUTE.lastIndex = at;
    for (let m = ATTRIBUTE.exec(html); m; m = ATTRIBUTE.exec(html)) {
      at = ATTRIBUTE.lastIndex;
      const key = m[1].toLowerCase();
      if (!attributes.has(key)) attributes.set(key, m[2] ?? m[3] ?? m[4] ?? '');
    }
    if (names.includes(name)) found.push({ name, get: (key) => decode(attributes.get(key) ?? '').trim() });
    if (RAW.has(name)) {
      const close = new RegExp(`</${name}\\b`, 'gi');
      close.lastIndex = at;
      if (!close.exec(html)) break;
      at = close.lastIndex;
    }
  }
  return found;
}

const hides = (rules) => /\b(noindex|none)\b/i.test(rules);
const ME = BOT.toLowerCase();
/** What a page says about itself: { description, lang, canonical, isHidden }. */
export function headOf(html) {
  const all = tagsOf(html, ['html', 'meta', 'link']);
  const metas = all.filter((t) => t.name === 'meta').map((t) => ({ name: (t.get('name') || t.get('property')).toLowerCase(), content: t.get('content') }));
  const meta = (...names) => names.map((n) => metas.find((m) => m.name === n && m.content)?.content).find(Boolean) ?? '';
  return {
    description: tidy(meta('description', 'og:description')).replace(/\n/g, ' ').slice(0, 300),
    lang: /^[a-z]{2,3}(?=-|$)/i.exec(all.find((t) => t.name === 'html')?.get('lang') ?? '')?.[0].toLowerCase() ?? null,
    canonical: all.find((t) => t.name === 'link' && /\bcanonical\b/i.test(t.get('rel')))?.get('href') ?? '',
    isHidden: metas.some((m) => (m.name === 'robots' || m.name === ME) && hides(m.content)),
  };
}
// "googlebot: noindex" speaks to that robot only. Several headers arrive as one, so a rule without a name in front is taken to be for all.
const headerHides = (header) => header.split(',').some((part) => {
  const named = /^\s*([\w-]+)\s*:\s*(.*)$/.exec(part);
  return named ? named[1].toLowerCase() === ME && hides(named[2]) : hides(part);
});

/** The reason in one word. A page that is closed is not one that is down. */
export const reasonOf = (e) => ([401, 403, 451].includes(e.status) ? 'forbidden' : e.code);

const hashOf = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * One page for the index: { state: 'in', ... } with its text, or { state: 'out', reason, also } where `also` is the address to read instead.
 * Throws a ReadError when it could not be read.
 */
export async function lookAt(address, prefix, deps) {
  const { url, isHtml, body, robotsTag } = await openPage(address, deps);
  if (!url.startsWith(prefix)) return { state: 'out', reason: 'leads_away' };
  if (headerHides(robotsTag)) return { state: 'out', reason: 'noindex' };
  if (!isHtml) return { state: 'out', reason: 'not_text' };
  const { canonical, isHidden, description, lang } = headOf(body);
  if (isHidden) return { state: 'out', reason: 'noindex' };
  if (url !== address) return { state: 'out', reason: 'redirect', also: pageOf(url, url, prefix) };
  const main = canonical && publicUrl(canonical, url)?.href;
  if (main && main !== url) return { state: 'out', reason: 'canonical', also: pageOf(main, url, prefix) };
  const { title, text, publishedDate } = textOf(body);
  if (!title && !text) return { state: 'out', reason: 'empty' };
  const links = tagsOf(body, ['a']).map((t) => t.get('href')).filter((h) => h && !h.includes('?')).map((h) => pageOf(h, url, prefix)).filter(Boolean);
  const kept = text.slice(0, MAX_BODY);
  return { state: 'in', title, description, body: kept, lang, publishedAt: publishedDate, hash: await hashOf(`${title}\n${description}\n${kept}`), links: [...new Set(links)] };
}

/** The addresses in a site's sitemap, or null when it has none. `given` is the one that its owner named. Throws a ReadError when the site is down. */
export async function mapOf(prefix, deps, given) {
  const { origin } = new URL(prefix);
  const named = given ? [given] : [...(await robotsText(origin, deps)).matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => publicUrl(m[1], origin)?.href).filter(Boolean);
  const queue = named.length ? named : [new URL('sitemap.xml', prefix).href];
  const pages = new Set();
  let isFound = false;
  for (let i = 0; i < queue.length && i < MAX_MAPS && pages.size < MAX_PAGES; i++) {
    let body;
    try { ({ body } = await openPage(queue[i], deps)); } catch (e) { if (e instanceof ReadError && reasonOf(e) !== 'unreachable') continue; throw e; }
    const found = [...body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]{1,2000}?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decode(m[1]));
    if (/<sitemapindex\b/i.test(body)) { isFound = true; queue.push(...found); continue; }
    if (!/<urlset\b/i.test(body)) continue;
    isFound = true;
    for (const a of found) { const page = pageOf(a, prefix, prefix); if (page) pages.add(page); if (pages.size === MAX_PAGES) break; }
  }
  return isFound ? [...pages] : null;
}

// What the index needs to know of one page and of a site's list of pages (docs/adr/0008). Only reading: src/pages.js stores it.
import { publicUrl } from './address.js';
import { decode, openPage, ReadError, robotsText, textOf, tidy } from './read-page.js';
import { BOT } from './robots.js';

export const MAX_BODY = 8000;
export const MAX_PAGES = 100;
const MAX_MAPS = 3; // files opened for one site: its map, or a list of maps and the first two of them

/** One spelling of an address of the site, or '' when it is not one: another site, or a file. */
export function pageOf(address, base, prefix) {
  const u = publicUrl(address, base);
  if (!u || !u.href.startsWith(prefix) || u.href.length > 500) return '';
  return /\.(?!html?$)[a-z0-9]{2,5}$/i.test(u.pathname.split('/').pop()) ? '' : u.href;
}

const attribute = (tag, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? decode(m[1] ?? m[2] ?? m[3]).trim() : ''; };
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]{1,2000}>`, 'gi')) ?? [];

/** What the head says: { description, lang, canonical, isHidden }. */
export function headOf(html) {
  const metas = tags(html, 'meta');
  const meta = (...names) => { for (const n of names) for (const t of metas) if ((attribute(t, 'name') || attribute(t, 'property')).toLowerCase() === n) { const c = attribute(t, 'content'); if (c) return c; } return ''; };
  return {
    description: tidy(meta('description', 'og:description')).replace(/\n/g, ' ').slice(0, 300),
    lang: /^[a-z]{2,3}(?=-|$)/i.exec(attribute(tags(html, 'html')[0] ?? '', 'lang'))?.[0].toLowerCase() ?? null,
    canonical: tags(html, 'link').filter((t) => /\bcanonical\b/i.test(attribute(t, 'rel'))).map((t) => attribute(t, 'href'))[0] ?? '',
    isHidden: hides(meta('robots')) || hides(meta(BOT.toLowerCase())),
  };
}
const hides = (rules) => /\b(noindex|none)\b/i.test(rules);
// "googlebot: noindex, otherbot: none" speaks to those robots only. A rule without a name is for all.
const headerHides = (header) => {
  let to = '';
  return header.split(',').some((part) => {
    const named = /^\s*([\w-]+)\s*:\s*(.*)$/.exec(part);
    if (named && !/^(unavailable_after|max-)/i.test(named[1])) to = named[1].toLowerCase();
    return (!to || to === BOT.toLowerCase()) && hides(named ? named[2] : part);
  });
};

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
  const links = tags(body, 'a').map((t) => attribute(t, 'href')).filter((h) => h && !h.includes('?')).map((h) => pageOf(h, url, prefix)).filter(Boolean);
  const kept = text.slice(0, MAX_BODY);
  return { state: 'in', title, description, body: kept, lang, publishedAt: publishedDate, hash: await hashOf(`${title}\n${description}\n${kept}`), links: [...new Set(links)] };
}

/** The addresses in a site's sitemap, or null when it has none. */
export async function mapOf(prefix, deps) {
  const { origin } = new URL(prefix);
  const named = [...(await robotsText(origin, deps)).matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => publicUrl(m[1], origin)?.href).filter(Boolean);
  const queue = named.length ? named : [new URL('sitemap.xml', prefix).href];
  const pages = new Set();
  let isFound = false;
  for (let i = 0; i < queue.length && i < MAX_MAPS && pages.size < MAX_PAGES; i++) {
    let body;
    try { ({ body } = await openPage(queue[i], deps)); } catch (e) { if (e instanceof ReadError) continue; throw e; }
    const found = [...body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]{1,2000}?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decode(m[1]));
    if (/<sitemapindex\b/i.test(body)) { isFound = true; queue.push(...found); continue; }
    if (!/<urlset\b/i.test(body)) continue;
    isFound = true;
    for (const a of found) { const page = pageOf(a, prefix, prefix); if (page) pages.add(page); if (pages.size === MAX_PAGES) break; }
  }
  return isFound ? [...pages] : null;
}

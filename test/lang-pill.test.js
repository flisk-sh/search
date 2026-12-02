import { describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const deps = { fetch: async () => new Response('no', { status: 503 }), cache: null };
const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const get = (path, headers = {}) => handle(new Request(`https://search.flisk.si${path}`, { headers }), env, deps);

const ORDER = ['en', 'fr', 'es', 'de', 'uk', 'zh', 'ja', 'ko'];

// The <details class="lp"> pill: its rows as [hreflang, href, current?].
function pillRows(html) {
  const pill = html.match(/<details class="lp">[\s\S]*?<\/details>/);
  expect(pill).not.toBeNull();
  return [...pill[0].matchAll(/<a href="([^"]*)" hreflang="([^"]+)" lang="([^"]+)"( aria-current="true")?>/g)].map((m) => ({ href: m[1].replaceAll('&amp;', '&'), lang: m[2], current: Boolean(m[4]) }));
}

describe('language pill', () => {
  test('the results header lists exactly this site\'s languages, English first, and marks the current one', async () => {
    const h = await (await get('/?q=coffee&lang=de')).text();
    const rows = pillRows(h);
    expect(rows.map((r) => r.lang)).toEqual(ORDER);
    expect(rows.filter((r) => r.current).map((r) => r.lang)).toEqual(['de']);
    expect(h).toContain('<summary aria-label="Language">');
    expect(h).toMatch(/<summary aria-label="Language">[\s\S]*?<span>DE<\/span><\/summary>/);
  });
  test('each row goes to the same results page in that language, with the tab kept', async () => {
    const h = await (await get('/?q=coffee%20shop&tab=web&lang=fr')).text();
    const rows = pillRows(h);
    expect(rows.find((r) => r.lang === 'ja').href).toBe('/?q=coffee%20shop&tab=web&lang=ja');
    expect(rows.find((r) => r.lang === 'en').href).toBe('/?q=coffee%20shop&tab=web&lang=en');
  });
  test('the home page pill links each language to its home page', async () => {
    const h = await (await get('/?lang=ko')).text();
    const rows = pillRows(h);
    expect(rows.map((r) => r.lang)).toEqual(ORDER);
    expect(rows.find((r) => r.lang === 'ko').current).toBe(true);
    expect(rows.find((r) => r.lang === 'fr').href).toBe('/?lang=fr');
    expect(h).toMatch(/<summary aria-label="Language">[\s\S]*?<span>한국어<\/span><\/summary>/);
  });
  test('the pill shows the native name for CJK and the short code otherwise', async () => {
    expect(await (await get('/?lang=zh')).text()).toContain('<span>中文</span></summary>');
    expect(await (await get('/?lang=uk')).text()).toContain('<span>UK</span></summary>');
  });
  test('the pill has Escape and outside-click handling and no chevron', async () => {
    const h = await (await get('/?q=coffee')).text();
    expect(h).toContain("e.key==='Escape'");
    expect(h).toContain('!d.contains(e.target)');
    expect(h).not.toContain('chevron');
  });
  test('no redirect by browser language: Accept-Language never sends the visitor away', async () => {
    const r = await get('/?q=coffee', { 'accept-language': 'de-DE,de;q=0.9' });
    expect(r.status).toBe(200);
    expect(r.headers.get('location')).toBeNull();
    const h = await r.text();
    expect(h).not.toContain('navigator.language');
    expect(h).not.toContain('location.replace');
    expect(h).not.toContain('location.href=');
  });
});

import { describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const deps = { fetch: async () => new Response('no', { status: 503 }), cache: null };
const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const get = (path, headers = {}) => handle(new Request(`https://search.flisk.si${path}`, { headers }), env, deps);

const ORDER = ['en', 'nl', 'fr', 'es', 'de', 'uk', 'zh', 'ja', 'ko'];

// The <details class="lp"> pill: its rows as {href, lang, current}.
function pillRows(html) {
  const pill = html.match(/<details class="lp">[\s\S]*?<\/details>/);
  expect(pill).not.toBeNull();
  return [...pill[0].matchAll(/<a href="([^"]*)" hreflang="([^"]+)" lang="([^"]+)"( aria-current="true")?>/g)].map((m) => ({ href: m[1].replaceAll('&amp;', '&'), lang: m[2], current: Boolean(m[4]) }));
}

// The contents of the page's <header class="top ..."> bar.
function headerOf(html) {
  const m = html.match(/<header class="top[^"]*">([\s\S]*?)<\/header>/);
  expect(m).not.toBeNull();
  return m[1];
}

// The inline script that follows the pill, run against a small fake DOM so its behaviour is tested, not its text.
function runPillScript(html) {
  const script = html.match(/<\/details><script>([\s\S]*?)<\/script>/)[1];
  const inside = {};
  const summary = { focused: 0, focus() { this.focused += 1; } };
  const docListeners = {};
  const pillListeners = {};
  const pill = {
    open: false,
    contains: (node) => node === inside,
    addEventListener: (type, fn) => { pillListeners[type] = fn; },
    querySelector: (sel) => (sel === 'summary' ? summary : null),
  };
  const writes = [];
  const doc = {
    set cookie(value) { writes.push(value); },
    querySelector: (sel) => (sel === 'details.lp' ? pill : null),
    addEventListener: (type, fn) => { docListeners[type] = fn; },
  };
  new Function('document', 'location', script)(doc, { protocol: 'https:', hostname: 'search.flisk.si' });
  return {
    pill,
    summary,
    click: (target) => docListeners.click({ target }),
    pick: (lang) => { pillListeners.click({ target: { closest: () => ({ getAttribute: () => lang }) } }); return writes; },
    key: (k) => pillListeners.keydown({ key: k }),
    inside,
  };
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

  test('each results row goes to the same page in that language, with the tab kept', async () => {
    const h = await (await get('/?q=coffee%20shop&tab=web&lang=fr')).text();
    const rows = pillRows(h);
    expect(rows.find((r) => r.lang === 'ja').href).toBe('/?q=coffee%20shop&tab=web&lang=ja');
    expect(rows.find((r) => r.lang === 'en').href).toBe('/?q=coffee%20shop&tab=web&lang=en');
  });

  test('the pill sits inside the results header bar, after the search box, and is the only pill', async () => {
    const h = await (await get('/?q=coffee')).text();
    const bar = headerOf(h);
    expect(bar).toContain('<details class="lp">');
    expect(bar.indexOf('<form class="box"')).toBeLessThan(bar.indexOf('<details class="lp">'));
    expect(h.match(/<details class="lp"/g)).toHaveLength(1);
  });

  test('the home page has a header bar holding the pill, and English is asked for by name', async () => {
    const h = await (await get('/?lang=ko')).text();
    const bar = headerOf(h);
    expect(bar).toContain('<details class="lp">');
    const rows = pillRows(h);
    expect(rows.map((r) => r.lang)).toEqual(ORDER);
    expect(rows.find((r) => r.lang === 'ko').current).toBe(true);
    expect(rows.find((r) => r.lang === 'en').href).toBe('/?lang=en'); // "/" follows the browser, so it would answer a German browser in German again
    expect(rows.find((r) => r.lang === 'fr').href).toBe('/?lang=fr');
    expect(h).toMatch(/<summary aria-label="Language">[\s\S]*?<span>한국어<\/span><\/summary>/);
  });

  test('the older language row is gone from the home and results pages', async () => {
    for (const path of ['/', '/?q=coffee']) {
      const h = await (await get(path)).text();
      expect(h).not.toContain('class="langs"');
      expect(h).not.toContain('home-lang');
      expect(h.match(/aria-label="Language"/g)).toHaveLength(1);
    }
  });

  test('the pill shows the native name for CJK and the short code otherwise', async () => {
    expect(await (await get('/?lang=zh')).text()).toContain('<span>中文</span></summary>');
    expect(await (await get('/?lang=ja')).text()).toContain('<span>日本語</span></summary>');
    expect(await (await get('/?lang=uk')).text()).toContain('<span>UK</span></summary>');
  });

  test('the pill has no chevron and a real details/summary', async () => {
    const h = await (await get('/?q=coffee')).text();
    expect(h).toContain('<details class="lp"><summary aria-label="Language">');
    expect(h).not.toContain('chevron');
  });

  test('Escape closes an open pill and returns focus to its summary; other keys do nothing', async () => {
    const page = runPillScript(await (await get('/?q=coffee')).text());
    page.pill.open = true;
    page.key('ArrowDown');
    expect(page.pill.open).toBe(true);
    expect(page.summary.focused).toBe(0);
    page.key('Escape');
    expect(page.pill.open).toBe(false);
    expect(page.summary.focused).toBe(1);
  });

  test('Escape on a closed pill does not steal focus', async () => {
    const page = runPillScript(await (await get('/?q=coffee')).text());
    page.key('Escape');
    expect(page.summary.focused).toBe(0);
  });

  test('a click outside closes an open pill; a click inside keeps it open', async () => {
    const page = runPillScript(await (await get('/')).text());
    page.pill.open = true;
    page.click(page.inside);
    expect(page.pill.open).toBe(true);
    page.click({});
    expect(page.pill.open).toBe(false);
  });

  test('a language picked in the pill is remembered for every flisk.si site, and the older cookie of this site goes', async () => {
    const page = runPillScript(await (await get('/')).text());
    expect(page.pick('nl')).toEqual(['flisk_lang=; Path=/; Max-Age=0', 'flisk_lang=nl; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.flisk.si; Secure']);
  });

  test('the header bar is laid out to hold the pill at phone and desktop widths', async () => {
    const h = await (await get('/?q=coffee')).text();
    const css = h.match(/<style>([\s\S]*?)<\/style>/)[1];
    // The bar never wraps: nowrap, the logo and pill never shrink, and the search form may shrink to 0 and fill the rest.
    expect(css).toMatch(/header\.top\{[^}]*flex-wrap:nowrap/);
    expect(css).toMatch(/header\.top>\.logo\{flex:none/);
    expect(css).toMatch(/header\.top \.lp\{flex:none\}/);
    expect(css).toMatch(/header\.top form\{flex:1 1 0;min-width:0/);
    // Under 600px the wordmark is hidden so the bar fits at 420px: 388px inside padding, 24px icon, 86px widest pill (日本語), 24px gaps, about 254px left for the search box.
    expect(css).toMatch(/@media \(max-width:600px\)\{header\.top>\.logo b\{display:none\}\}/);
    // At 720 and up the full wordmark (about 175px) stays: 688px - 175px - 24px - 86px leaves about 400px for the search box.
    expect(css).not.toMatch(/@media \(max-width:720px\)[^}]*logo b/);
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

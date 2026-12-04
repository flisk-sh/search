import { describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { pickLang, translator, LANGS } from '../src/i18n.js';

const deps = { fetch: async () => new Response('no', { status: 503 }), cache: null };
const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const get = (path, headers = {}) => handle(new Request(`https://search.flisk.si${path}`, { headers }), env, deps);

describe('language detection', () => {
  test('Accept-Language picks the best supported language by weight', () => {
    expect(pickLang('uk-UA,uk;q=0.9,en;q=0.5')).toBe('uk');
    expect(pickLang('zh-TW,zh;q=0.9')).toBe('zh');
    expect(pickLang('pt-BR,pt;q=0.9,es;q=0.4')).toBe('es');
    expect(pickLang('ko,en;q=0.5')).toBe('ko');
    expect(pickLang('ja-JP')).toBe('ja');
    expect(pickLang('fr-CH, de;q=0.8')).toBe('fr');
    expect(pickLang('de;q=0, en')).toBe('en');
  });
  test('an unsupported language, or none, is English; ?lang= wins', () => {
    expect(pickLang('pt-BR')).toBe('en');
    expect(pickLang('')).toBe('en');
    expect(pickLang(undefined)).toBe('en');
    expect(pickLang('de', 'ja')).toBe('ja');
    expect(pickLang('de', 'xx')).toBe('de');
  });
  test('every language translates every phrase the English page uses', () => {
    const en = translator('en');
    for (const l of LANGS.filter((x) => x !== 'en')) {
      const t = translator(l);
      for (const k of ['Search', 'Set as default search', 'Show more', 'Searching the web', 'Reading {n} sources', 'Places are slow to load. {link}, it is usually quick the second time.', 'No places found for “{q}”.', 'Result types', 'Results for “{q}”']) {
        expect(t(k, { q: 'x', n: 2, link: 'L' })).not.toBe(en(k, { q: 'x', n: 2, link: 'L' }));
      }
    }
  });
});

describe('pages in the visitor language', () => {
  const home = { fr: 'Rechercher sur le web et la carte', es: 'Busca en la web y en el mapa', de: 'Im Web und auf der Karte suchen', uk: 'Шукайте в інтернеті й на карті', zh: '搜索网页和地图', ja: 'ウェブと地図を検索', ko: '웹과 지도 검색' };
  for (const [l, placeholder] of Object.entries(home)) {
    test(`the home page speaks ${l} from Accept-Language`, async () => {
      const r = await get('/', { 'accept-language': `${l};q=1, en;q=0.2` });
      expect(r.headers.get('vary')).toContain('Accept-Language');
      const h = await r.text();
      expect(h).toContain(`<html lang="${l}">`);
      expect(h).toContain(placeholder);
    });
  }
  test('English stays English, and ?lang=de overrides the header and is carried by the search form', async () => {
    expect(await (await get('/', { 'accept-language': 'en' })).text()).toContain('Search the web and the map');
    const h = await (await get('/?lang=de', { 'accept-language': 'fr' })).text();
    expect(h).toContain('<html lang="de">');
    expect(h).toContain('<input type="hidden" name="lang" value="de">');
  });
  test('the results page is translated too: counts, tabs and the empty message', async () => {
    const h = await (await get('/?q=coffee', { 'accept-language': 'fr' })).text();
    expect(h).toContain('<html lang="fr">');
    expect(h).toContain('Lieux');
    expect(h).toContain('Aucun résultat web pour « coffee ».');
  });
  test('the home page lists every language', async () => {
    const h = await (await get('/')).text();
    for (const n of ['Français', 'Español', 'Deutsch', 'Українська', '中文', '日本語', '한국어']) expect(h).toContain(n);
  });
});

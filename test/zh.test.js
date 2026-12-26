import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.js';
import { translator } from '../src/i18n.js';

const deps = { fetch: async () => new Response('no', { status: 503 }), cache: null, placesWaitMs: 1 };
const get = (path, headers = {}) => handle(new Request(`https://search.flisk.si${path}`, { headers }), {}, deps);
const text = async (...a) => (await get(...a)).text();

test('/zh/ is the Chinese home page, whatever the browser or the cookie says', async () => {
  const r = await get('/zh/', { 'accept-language': 'de', cookie: 'flisk_lang=nl' });
  expect(r.status).toBe(200);
  const h = await r.text();
  expect(h).toContain('<html lang="zh">');
  expect(h).toContain('placeholder="搜索网页和地图"');
  expect(h).toContain('<meta name="description" content="search.flisk.si：在一个搜索框里');
  expect(h).toContain('<input type="hidden" name="lang" value="zh">'); // the results stay Chinese
});

test('/zh/ is the one address of the Chinese page, and every home page links to it', async () => {
  for (const path of ['/zh/', '/?lang=zh']) expect(await text(path)).toContain('<link rel="canonical" href="https://search.flisk.si/zh/">');
  for (const path of ['/', '/zh/', '/?lang=ja']) {
    const h = await text(path);
    expect(h).toContain('<link rel="alternate" hreflang="zh" href="https://search.flisk.si/zh/">');
    expect(h).toContain('<link rel="alternate" hreflang="x-default" href="https://search.flisk.si/">');
    expect(h).toContain('<a href="/zh/" hreflang="zh"');
  }
  expect(await text('/robots.txt')).toContain('Allow: /zh/$');
});

test('/zh goes to /zh/ and keeps the query', async () => {
  const r = await get('/zh?q=tea');
  expect(r.status).toBe(301);
  expect(r.headers.get('location')).toBe('/zh/?q=tea');
  expect(await text('/zh/?q=tea')).toContain('<html lang="zh">');
});

test('English stays the default', async () => {
  expect(await text('/')).toContain('<html lang="en">');
});

test('every phrase the pages ask for has a Chinese translation', () => {
  const t = translator('zh');
  const asked = [...readFileSync(new URL('../src/page.js', import.meta.url), 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]);
  expect(asked.length).toBeGreaterThan(30);
  expect(asked.filter((s) => t(s) === s)).toEqual([]);
});

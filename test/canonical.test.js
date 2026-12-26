import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const get = async (path, headers = {}) =>
  (await handle(new Request(`https://search.flisk.si${path}`, { headers }), {}, { fetch: async () => new Response('{}', { status: 503 }), placesWaitMs: 1 })).text();
const canonical = (html) => /<link rel="canonical" href="([^"]*)">/.exec(html)?.[1];

test('the home page names one address for each language', async () => {
  expect(canonical(await get('/'))).toBe('https://search.flisk.si/');
  expect(canonical(await get('/?lang=en&utm_source=x'))).toBe('https://search.flisk.si/');
  expect(canonical(await get('/?lang=uk'))).toBe('https://search.flisk.si/?lang=uk');
  expect(canonical(await get('/', { 'accept-language': 'uk' }))).toBe('https://search.flisk.si/?lang=uk');
});

test('results and the embed do not take over the address of the home page', async () => {
  for (const path of ['/?q=coffee', '/embed?q=coffee']) {
    const html = await get(path);
    expect(html).toContain('<!doctype html>');
    expect(canonical(html)).toBeUndefined();
  }
});

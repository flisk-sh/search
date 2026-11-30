import { describe, expect, test } from 'bun:test';
import { homePage, resultsPage } from '../src/page.js';
import { csp } from '../src/index.js';

const SNIPPET = '<script defer data-domain="search.flisk.si" src="https://flisk.sh/a.js"></script>';
const headOf = (html) => html.slice(0, html.indexOf('</head>'));

describe('Flisk analytics snippet', () => {
  test('results page has it in the head', () => {
    const html = resultsPage({ q: 'a', tab: 'all', web: [], places: [], tile: null, chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si' });
    expect(headOf(html)).toContain(SNIPPET);
  });
  test('home page has it in the head', () => {
    expect(headOf(homePage({ chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si' }))).toContain(SNIPPET);
  });
  test('CSP allows the script and its beacon', () => {
    const c = csp();
    expect(c).toMatch(/script-src[^;]*https:\/\/flisk\.sh/);
    expect(c).toMatch(/connect-src[^;]*https:\/\/flisk\.sh/);
  });
  test('CSP lets only the analytics dashboard frame the pages', () => {
    expect(csp()).toContain('frame-ancestors https://analytics.flisk.si;');
  });
});

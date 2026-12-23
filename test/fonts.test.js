import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { homePage, resultsPage, embedPage } from '../src/page.js';
import { csp } from '../src/index.js';

const LINK = '<link rel="stylesheet" href="https://flisk.si/assets/fonts/flisk-sans.css?v=1">';
const headOf = (html) => html.slice(0, html.indexOf('</head>'));
const o = { chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si', self: 'https://search.flisk.si' };

describe('Flisk Sans', () => {
  test('every page kind links the stylesheet in the head', () => {
    expect(headOf(homePage(o))).toContain(LINK);
    expect(headOf(resultsPage({ q: 'a', tab: 'all', web: [], places: [], tile: null, ...o }))).toContain(LINK);
    expect(headOf(embedPage({ q: '', ...o }))).toContain(LINK);
  });
  test('CSP allows the stylesheet and the font files, and no old font host', () => {
    const c = csp();
    expect(c).toMatch(/style-src [^;]*https:\/\/flisk\.si/);
    expect(c).toMatch(/font-src [^;]*https:\/\/raw\.githubusercontent\.com/);
    expect(c).not.toContain('fonts.googleapis.com');
    expect(c).not.toContain('fonts.gstatic.com');
  });
  test('text uses Flisk Sans first and nothing loads Geist', () => {
    for (const html of [homePage(o), resultsPage({ q: 'a', tab: 'all', web: [], places: [], tile: null, ...o }), embedPage({ q: '', ...o })]) {
      expect(html).toContain("'Flisk Sans',system-ui");
      expect(html).not.toContain('Geist');
      expect(html).not.toContain('/fonts/fonts-');
    }
  });
});

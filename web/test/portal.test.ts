// The portal: the shared kit, the menu, that the Worker knows every address, and the words that name a limit.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isCabinetPage } from '../../src/cabinet.js';
import { CALLS_FOR_ALL, CALLS_PER_PERSON, MAX_NAME } from '../../src/keys.js';
import { searchInput } from '../../src/v1.js';
import { findScreen, menuPaths } from '../kit/config.ts';
import portal from '../portal.config.tsx';
import { fingerprint, stampOf } from '../scripts/kit.ts';
import { byKey, curlOf, jsOf, lastDays, pageLine, siteName } from '../src/api.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f: string) => readFileSync(root + f, 'utf8');

test('the kit was not edited by hand', () => {
  // Change it in flisk-sh/portal-template, then run `bun run kit update` here.
  expect(stampOf(`${root}kit`)).toBe(fingerprint(`${root}kit`));
});

test('every menu item leads to a screen, and the Worker answers every screen and nothing else', () => {
  for (const to of menuPaths(portal.menu)) expect(findScreen(portal.screens, to)?.screen.path).toBe(to);
  for (const s of portal.screens) expect([s.path, isCabinetPage(s.path.replace(':id', 'aB3'))]).toEqual([s.path, true]);
  for (const path of ['/', '/console/nope', '/consoles', '/_console/']) expect([path, isCabinetPage(path)]).toEqual([path, false]);
});

test('the numbers on the pages are the ones the Worker holds', () => {
  expect(read('src/pages/Try.tsx')).toContain(`${CALLS_PER_PERSON} calls a day, and everybody together ${CALLS_FOR_ALL.toLocaleString('en')}`);
  expect(read('src/pages/Keys.tsx')).toContain(`MAX_NAME = ${MAX_NAME};`);
});

test('the code samples hold a body that the API takes, also with quotes in the question', () => {
  const question = { query: `it's "quoted"`, numResults: 5, contents: { highlights: true } };
  const inShell = /-d '([\s\S]*)'$/.exec(curlOf(question))?.[1]?.replaceAll(`'\\''`, "'") ?? '';
  expect(searchInput(JSON.parse(inShell)).query).toBe(question.query);
  expect(jsOf(question)).toContain(JSON.stringify(question));
});

test('days without calls are shown, and the calls of removed keys stay', () => {
  const days = [{ day: '2026-12-27', keyId: 'a', calls: 2 }, { day: '2026-12-27', keyId: 'old', calls: 3 }, { day: '2026-12-25', keyId: 'console', calls: 1 }];
  expect(lastDays(days, '2026-12-27', 3)).toEqual([{ day: '2026-12-25', calls: 1 }, { day: '2026-12-26', calls: 0 }, { day: '2026-12-27', calls: 5 }]);
  const keys = [{ id: 'a', name: 'app', last4: 'abcd', createdAt: '', lastUsed: null }];
  expect(byKey({ days, keys, today: { day: '', calls: 0, limit: 0, left: 0, resetsAt: '' } }).map((k) => [k.name, k.calls])).toEqual([['Removed keys', 3], ['app', 2], ['Try it, here in the cabinet', 1]]);
});

test('the drawing of the first page is safe, small and still for a person who asked for less motion', () => {
  const svg = read('src/opening.svg');
  expect(svg).not.toMatch(/<script|<image|href=|\son\w+=/);
  expect(svg.length).toBeLessThan(8000);
  expect(svg.split('prefers-reduced-motion: no-preference')[0]).not.toContain('animation');
});

test('a page says in words why it is not in Search', () => {
  const readAt = '2026-12-27T10:00:00.000Z';
  expect(pageLine({ state: 'out', why: 'the page says noindex', readAt })).toBe('Not in Search: the page says noindex. Read 27 December 2026');
  expect(pageLine({ state: 'in', why: null, readAt })).toBe('In Search. Read 27 December 2026');
  expect(pageLine({ state: 'waiting', why: null, readAt: null })).toBe('Waiting to be read');
  expect(['https://example.com/', 'http://a.github.io/shop/'].map(siteName)).toEqual(['example.com', 'a.github.io/shop']);
});

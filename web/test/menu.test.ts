// The menu says only what the cabinet's API answered.
import { expect, test } from 'bun:test';
import type { Site } from '../src/api.ts';
import { liveOf, signalsOf } from '../src/menu.ts';
import portal, { ROWS } from '../portal.config.tsx';
import { findScreen } from '../kit/config.ts';

const proven: Site = { id: 'a', address: 'https://example.com/', state: 'proven', addedAt: '', proof: 'file', pages: { in: 12, waiting: 1, out: 0 } };
const open: Site = { id: 'b', address: 'https://shop.example/', state: 'unproven', addedAt: '', proof: null };

test('a row has an answer, and none before the API said it', () => {
  expect(Object.values(signalsOf({})).filter(Boolean)).toEqual([]);
  expect(signalsOf({ sites: [], keys: 0, left: 0 })).toEqual({ '/console/sites': undefined, '/console/keys': undefined, '/console/use': { text: 'None left today', tone: 'bad' } });
  expect(signalsOf({ sites: [proven], keys: 2, left: 88 })).toEqual({ '/console/sites': { text: '12 in Search', tone: 'good' }, '/console/keys': { text: '2', tone: 'quiet' }, '/console/use': { text: '88 left today', tone: 'quiet' } });
});

test('a site that is not proven is the one alert, but not on its own page', () => {
  const known = { sites: [proven, open] };
  expect(liveOf(ROWS, known, '/console').alert).toMatchObject({ title: 'shop.example is not proven yet', to: '/console/sites/b' });
  expect(liveOf(ROWS, known, '/console/sites/b')).toMatchObject({ alert: undefined, scope: { now: '/console/sites/b' } });
  expect(liveOf(ROWS, { sites: [proven] }, '/console').alert).toBeUndefined();
  expect(liveOf(ROWS, {}, '/console').scope).toBeUndefined();
});

test('every row leads to a screen', () => {
  for (const { to } of ROWS) expect(findScreen(portal.screens, to ?? '')?.screen.path).toBe(to ?? '');
});

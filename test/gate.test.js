// Trusted places first, unknown ones below, blocked ones never (docs/adr/0010; the check itself is tested in flisk-sh/connectors and flisk-sh/gel).
import { afterEach, expect, test } from 'bun:test';
import { forgetRules, isRules } from '../src/ethics.js';
import COPY from '../src/ethics-rules.json';
import { bestSources, isBlocked, isTrusted, readRules, trustedFirst } from '../src/gate.js';
import { searchMore } from '../src/more.js';
import { overviewResponse } from '../src/overview.js';
import { lookupProducts } from '../src/ranker.js';
import { searchWeb } from '../src/web.js';
import { blocking, useRules } from './rules.js';

afterEach(() => useRules());

const page = (host, title = 'Tulip garden', content = 'a tulip garden') => ({ title, url: `https://${host}/`, content });
const web = (...pages) => async (url) => (String(url).startsWith('https://searx.test/') ? Response.json({ results: pages }) : new Response('', { status: 503 }));
const found = async (q, ...pages) => (await searchWeb(q, { fetch: web(...pages), cache: null, searx: { url: 'https://searx.test', token: 'x' }, soft: 0 })).results;
const hosts = (results) => results.map((r) => new URL(r.url).host);

test('a trusted place goes first, says so, and the rest stay below it', async () => {
  const pages = [page('one.example', 'Tulip garden tulip garden'), page('good.example', 'A garden', 'long words around one tulip in a garden far away from here')];
  await useRules({ trusted: [] });
  expect(hosts(await found('tulip garden', ...pages))).toEqual(['one.example', 'good.example']);
  await useRules({ trusted: ['good.example'] });
  const after = await found('tulip garden', ...pages);
  expect(hosts(after)).toEqual(['good.example', 'one.example']);
  expect(after.map((r) => r.trusted)).toEqual([true, undefined]);
});

test('a page of a trusted place that is about something else gets no better place, and neither do our own sites', async () => {
  await useRules({ trusted: ['good.example', 'flisk.si'] });
  const weak = page('good.example', 'Garden chairs', 'chairs');
  const holland = await found('tulip garden holland', page('one.example', 'Tulip garden Holland'), weak);
  expect(hosts(holland)[0]).toBe('one.example');
  expect(bestSources(holland)).toEqual(holland); // an AI answer is not written from the weak page alone
  expect(hosts(await found('tulip garden', page('one.example', 'Tulip garden tulip garden'), page('learn.flisk.si', 'A garden', 'long words around one tulip in a garden far away')))[0]).toBe('one.example');
});

test('one trusted site gets at most two of the first places', () => {
  const r = (url) => ({ url });
  const list = [r('https://x.example/'), r('https://good.example/1'), r('https://good.example/2'), r('https://good.example/3'), r('https://other.example/')];
  expect(trustedFirst(list, (x) => !x.url.includes('x.example')).map((x) => x.url)).toEqual(['https://good.example/1', 'https://good.example/2', 'https://other.example/', 'https://x.example/', 'https://good.example/3']);
});

test('an AI answer is written from trusted places when there are any', async () => {
  expect(bestSources([{ url: 'a' }, { url: 'b', trusted: true }])).toEqual([{ url: 'b', trusted: true }]);
  expect(bestSources([{ url: 'a' }])).toEqual([{ url: 'a' }]);
  const product = { url: 'https://kiro.dev/', source: 'ranker' };
  expect(bestSources([product, { url: 'a' }, { url: 'b', trusted: true }])).toEqual([product, { url: 'b', trusted: true }]);
  expect(bestSources([product, { url: 'a' }])).toEqual([product, { url: 'a' }]);
  await useRules({ trusted: ['good.example'] });
  let asked = '';
  const AI = { run: async (_model, { messages }) => { asked = messages[1].content; return new Response('data: {"response":"Tulips [1]."}\n\n').body; } };
  await overviewResponse('tulip garden', { AI }, { fetch: web(page('one.example'), page('good.example')), cache: null, searx: { url: 'https://searx.test', token: 'x' } }).text();
  expect([asked.includes('good.example'), asked.includes('one.example')]).toEqual([true, false]);
});

test('a video from a blocked place is not shown', async () => {
  const fetch = async () => Response.json({ results: [{ title: 'Tulip garden', url: 'https://bad.example/v' }, { title: 'Tulip garden', url: 'https://ok.example/v' }] });
  await blocking('bad.example');
  expect((await searchMore('tulip garden', { fetch, only: ['videos'] })).videos.map((v) => v.url)).toEqual(['https://ok.example/v']);
});

test('a product is trusted when Ranker says that it passed its rules', async () => {
  const ask = (gate) => lookupProducts('kiro', { fetch: async () => Response.json({ matches: [{ slug: 'kiro', name: 'Kiro', repo: 'a/kiro', homepage: 'https://kiro.dev', gate }] }) });
  expect((await ask('recommended')).map((r) => r.recommended)).toEqual([true, true]);
  expect((await ask('listed')).map((r) => r.recommended)).toEqual([undefined, undefined]);
});

test('the last list is used when Connectors does not answer, and a data centre asks once a minute', async () => {
  expect(isRules(COPY)).toBe(true);
  forgetRules();
  await readRules(async () => { throw new Error('down'); }, null);
  expect([isTrusted('https://react.dev/learn'), isTrusted('https://one.example/'), isBlocked('https://one.example/')]).toEqual([true, false, false]);
  const store = new Map();
  const cache = { match: async (k) => store.get(k)?.clone(), put: async (k, v) => void store.set(k, v) };
  let calls = 0;
  const fetch = async () => { calls++; return Response.json({ ...COPY, blocked: { ...COPY.blocked, domains: ['one.example'] } }); };
  for (let worker = 0; worker < 3; worker++) { forgetRules(); await readRules(fetch, cache); }
  expect([calls, isBlocked('https://a.one.example/')]).toEqual([1, true]);
});

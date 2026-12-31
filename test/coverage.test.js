import { expect, test } from 'bun:test';
import { bm25Rank, inTurns } from '../src/web.js';

test('a page naming one word of a three-word question ranks below one naming all three', () => {
  const docs = [
    { title: 'KIRO 7 News Seattle KIRO-TV', snippet: 'Seattle news, weather, traffic', source: 'searxng' },
    { title: 'Install Kiro CLI on Amazon Linux', snippet: 'Amazon Kiro install script', source: 'searxng' },
  ];
  expect(bm25Rank('kiro amazon install', docs)[0].title).toMatch(/Install Kiro CLI/);
});

import { searchWeb } from '../src/web.js';
test('near is not sent to the web engines, and one-word junk is dropped for long questions', async () => {
  const asked = [];
  const fetch = async (url) => {
    asked.push(String(url));
    if (String(url).includes('hn.algolia')) return Response.json({ hits: [{ title: 'How do I install Clojure on windows', objectID: '1', points: 5, num_comments: 1 }] });
    return Response.json({});
  };
  const r = await searchWeb('how to install bun on windows', { fetch, cache: null });
  expect(r.results?.length || 0).toBe(0);
  await searchWeb('coffee near Ljubljana', { fetch, cache: null });
  expect(asked.some((u) => u.includes('coffee%20Ljubljana'))).toBe(true);
});

import { resultsPage } from '../src/page.js';
test('Images, Library, Videos and Games are tabs, each showing only its own section', () => {
  const more = { videos: [{ title: 'Kiro install', url: 'https://v.test/1', channel: 'c', duration: 61 }], library: [{ title: 'Kiro', text: 't', url: 'https://l.test/1' }] };
  const html = resultsPage({ q: 'kiro', tab: 'videos', web: [], places: [], more, chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si' });
  for (const k of ['images', 'library', 'videos', 'games']) expect(html).toContain(`/${k}?q=`);
  expect(html).toContain('Kiro install');
  expect(html).not.toContain('https://l.test/1');
});

test('the product\'s own docs host beats news that only shares the word', () => {
  const docs = [
    { title: 'KIRO 7 News install the app', snippet: 'kiro amazon install news', url: 'https://www.kiro7.com/', source: 'searxng' },
    { title: 'Kiro docs: install the CLI', snippet: 'install kiro on Amazon Linux', url: 'https://docs.kiro.dev/cli/installation', source: 'searxng' },
  ];
  expect(bm25Rank('kiro amazon install', docs)[0].url).toBe('https://docs.kiro.dev/cli/installation');
});

import { brandQuery } from '../src/web.js';
test('install-style questions ask the engines for the brand\'s official site too', async () => {
  expect(brandQuery('kiro amazon install')).toBe('kiro official site');
  expect(brandQuery('install bun on windows')).toBe('bun official site');
  expect(brandQuery('coffee near Ljubljana')).toBe('');
  const asked = [];
  const fetch = async (url) => { asked.push(decodeURIComponent(String(url))); return Response.json({ results: [] }); };
  await searchWeb('kiro amazon install', { fetch, cache: null, searx: { url: 'https://s.test', token: 't' }, only: ['searxng'] });
  expect(asked.some((u) => u.includes('kiro official site'))).toBe(true);
});

import { gather } from '../src/web.js';
test('a slow gate job is still used when no other source answered', async () => {
  const slow = new Promise((r) => setTimeout(() => r([{ title: 't', url: 'https://a.test/' }]), 80));
  const none = Promise.resolve([]);
  const out = await gather([slow, none], 10, 0, 20);
  expect(out[0].length).toBe(1);
});
test('a slow gate job is dropped when another source already answered', async () => {
  const slow = new Promise((r) => setTimeout(() => r([{ title: 't', url: 'https://a.test/' }]), 300));
  const fast = Promise.resolve([{ title: 'f', url: 'https://b.test/' }]);
  const out = await gather([slow, fast], 10, 0, 30);
  expect(out[0].length).toBe(0);
  expect(out[1].length).toBe(1);
});

import { overviewResponse } from '../src/overview.js';
test('the overview falls back to another model when the first throws, and says why when all fail', async () => {
  const web = { results: [{ title: 'Kiro', url: 'https://kiro.dev/', snippet: 'Kiro IDE' }] };
  const fetch = async (u) => (String(u).includes('wikipedia') ? Response.json({ query: { search: [{ title: 'Kiro', snippet: 'Kiro IDE kiro' }] } }) : Response.json({}));
  const tried = [];
  const ok = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: {"response":"- Kiro is an IDE [1]"}\n')); c.close(); } });
  const env = { AI: { run: async (m) => { tried.push(m); if (tried.length < 2) throw new Error('model retired'); return ok; } } };
  const body = await (await overviewResponse('kiro', env, { fetch, cache: null })).text();
  expect(tried.length).toBe(2);
  expect(body).toContain('event: final');
  const bad = await (await overviewResponse('kiro', { AI: { run: async () => { throw new Error('quota exceeded'); } } }, { fetch, cache: null })).text();
  expect(bad).toContain('quota exceeded');
});

import { isQuota } from '../src/overview.js';
test('cached=1 costs no model call, and a quota error stops the model loop and says quota', async () => {
  let calls = 0;
  const env = { AI: { run: async () => { calls++; throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } } };
  const idle = await (await overviewResponse('kiro', env, { fetch: async () => Response.json({}), cache: null, cachedOnly: true })).text();
  expect(idle).toContain('event: idle');
  expect(calls).toBe(0);
  const fetch = async (u) => (String(u).includes('wikipedia') ? Response.json({ query: { search: [{ title: 'Kiro', snippet: 'Kiro IDE kiro' }] } }) : Response.json({}));
  const body = await (await overviewResponse('kiro', env, { fetch, cache: null })).text();
  expect(calls).toBe(1);
  expect(body).toContain('"message":"quota"');
  expect(isQuota('4006: you have used up your daily free allocation')).toBe(true);
  expect(isQuota('model retired')).toBe(false);
});

// glm-4.7-flash thinks first: with thinking on it spent all 320 tokens on `reasoning_content` and streamed no answer, and
// since the call itself worked, no other model was tried. The page said "The AI overview did not come this time." (Dec 2026)
test('the overview turns GLM thinking off, and an empty answer falls through to the next model', async () => {
  const fetch = async (u) => (String(u).includes('wikipedia') ? Response.json({ query: { search: [{ title: 'Kiro', snippet: 'Kiro IDE kiro' }] } }) : Response.json({}));
  const sse = (...lines) => new ReadableStream({ start(c) { for (const l of lines) c.enqueue(new TextEncoder().encode(`data: ${l}\n\n`)); c.close(); } });
  const calls = [];
  const env = { AI: { run: async (model, opts) => {
    calls.push({ model, opts });
    if (model.includes('glm')) return sse('{"choices":[{"delta":{"reasoning_content":"thinking..."}}]}', '{"response":""}', '[DONE]');
    return sse('{"response":"- Kiro is an agentic IDE [1]"}', '[DONE]');
  } } };
  const body = await (await overviewResponse('kiro', env, { fetch, cache: null })).text();
  expect(calls[0].model).toContain('glm');
  expect(calls[0].opts.chat_template_kwargs).toEqual({ enable_thinking: false });
  expect(calls.length).toBe(2);
  expect(calls[1].opts.chat_template_kwargs).toBeUndefined();
  expect(body).toContain('event: final');
  expect(body).toContain('Kiro is an agentic IDE');
  expect(body).not.toContain('event: error');
});

test('a question about a release is answered with the latest one of the repo', async () => {
  const asked = [];
  const fetch = async (url) => {
    const u = new URL(url);
    asked.push(u.host + u.pathname + u.search);
    if (u.pathname === '/search/repositories') return Response.json({ items: [{ full_name: 'oven-sh/bun', html_url: 'https://github.com/oven-sh/bun', stargazers_count: 9, description: 'A JavaScript runtime' }] });
    if (u.pathname === '/repos/oven-sh/bun/releases/latest') return Response.json({ html_url: 'https://github.com/oven-sh/bun/releases/tag/v1.9', name: 'Bun v1.9', tag_name: 'v1.9', published_at: '2026-12-01T00:00:00Z', body: 'Faster.' });
    return new Response('no', { status: 503 });
  };
  for (const q of ['latest bun release', 'what is the newest version of bun', 'bun changelog', 'bun releases', 'latest version of bun runtime']) {
    const r = await searchWeb(q, { fetch, cache: null });
    expect(r.results?.[0]).toMatchObject({ title: 'oven-sh/bun latest release: Bun v1.9', snippet: 'Version v1.9, released 2026-12-01. Faster.' });
  }
  expect(asked).toContain('api.github.com/search/repositories?per_page=6&q=bun');
  asked.length = 0;
  for (const q of ['bun runtime', 'bun version control', 'bun press release']) await searchWeb(q, { fetch, cache: null });
  expect(asked.some((u) => u.includes('/releases/'))).toBe(false);
});

test('the latest release is found also when the API of GitHub refuses', async () => {
  const fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname === '/search/repositories') return Response.json({ items: [{ full_name: 'denoland/deno', html_url: 'https://github.com/denoland/deno', description: 'A runtime' }] });
    if (u.host === 'github.com') return new Response(null, { status: 302, headers: { location: 'https://github.com/denoland/deno/releases/tag/v2.9.10' } });
    return new Response('no', { status: 403 });
  };
  expect((await searchWeb('latest deno release', { fetch, cache: null })).results[0]).toMatchObject({ title: 'denoland/deno latest release: v2.9.10', url: 'https://github.com/denoland/deno/releases/tag/v2.9.10', snippet: 'Version v2.9.10.' });
});

test('without a general web index, the article named like the question goes first and no source takes all places', () => {
  const d = (source, title) => ({ source, title });
  const repos = [1, 2, 3, 4, 5].map((i) => d('github', `x${i}/lighthouse`));
  const article = d('wikipedia', 'Lighthouse');
  const story = d('hackernews', 'A map of every lighthouse');
  expect(inTurns('what is a lighthouse', [...repos, story, article])).toEqual([article, ...repos.slice(0, 3), story, ...repos.slice(3)]);
  const product = d('ranker', 'lighthouse: checks a page');
  expect(inTurns('lighthouse', [product, article])).toEqual([product, article]);
});

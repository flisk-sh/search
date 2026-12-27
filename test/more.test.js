import { describe, expect, test } from 'bun:test';
import { searchMore, videoImageHosts } from '../src/more.js';
import { handle } from '../src/index.js';

const fake = (calls = []) => async (url) => {
  const u = String(url);
  calls.push(u);
  if (u.startsWith('https://en.wikipedia.org/') && u.includes('pageimages')) return Response.json({ query: { pages: {
    1: { index: 2, title: 'Drag and drop', description: 'Pointing device gesture', pageimage: 'Drag & drop.gif', thumbnail: { source: 'https://upload.wikimedia.org/a.gif' } },
    2: { index: 1, title: 'Drag and drop editor' }, // an article without a picture
    3: { index: 3, title: 'Koi', description: 'Fish', pageimage: 'Koi.jpg', thumbnail: { source: 'https://upload.wikimedia.org/k.jpg' } },
  } } });
  if (u.startsWith('https://library.flisk.si/')) return Response.json({ results: [{ title: 'Drag and drop', description: 'GUI gesture', url: 'https://en.wikipedia.org/wiki/Drag_and_drop', thumbnail: { src: 'https://thumb.wikimedia.org/t.gif' } }] });
  if (u.startsWith('https://videos.flisk.si/')) return Response.json({ results: [{ title: 'H5P drag and drop', channel: 'ELEA', thumbnail: 'https://pictures.example.org/t', duration: 419, watch: 'https://videos.flisk.si/watch?id=1' }] });
  if (u.startsWith('https://games.flisk.si/')) return Response.json([{ title: 'Puzzle Drag', category: 'Puzzle', description: 'Drag pieces and drop them.', thumb: '/thumbs/p.jpg', url: 'https://games.flisk.si/p' }, { title: 'Koi Pond', category: 'Entertainment', description: 'Walk a village.', thumb: '/thumbs/k.jpg', url: 'https://k.test/' }]);
  return new Response('', { status: 503 });
};

describe('more sections', () => {
  test('images, library, videos and games come in, filtered and https only', async () => {
    const m = await searchMore('top bar drag and drop', { fetch: fake() });
    expect(m.images).toHaveLength(1);
    expect(m.images[0]).toEqual({ src: 'https://upload.wikimedia.org/a.gif', href: 'https://en.wikipedia.org/wiki/File:Drag%20%26%20drop.gif', title: 'Drag and drop' });
    expect(m.library[0].url).toBe('https://en.wikipedia.org/wiki/Drag_and_drop');
    expect(m.videos[0]).toMatchObject({ duration: 419, url: 'https://videos.flisk.si/watch?id=1' });
    expect(m.games.map((g) => g.title)).toEqual(['Puzzle Drag']);
    expect(m.games[0].thumb).toBe('https://games.flisk.si/thumbs/p.jpg');
  });

  test('a failing source leaves its section empty and the rest stay', async () => {
    const m = await searchMore('drag', { fetch: async (u) => (String(u).includes('library') ? new Response('', { status: 500 }) : fake()(u)) });
    expect(m.library).toEqual([]);
    expect(m.images).toHaveLength(1);
  });

  test('the results page shows the sections, and /api/search returns them', async () => {
    const page = await (await handle(new Request('https://search.flisk.si/?q=drag+and+drop'), {}, { fetch: fake(), cache: null })).text();
    for (const s of ['aria-label="Images"', 'aria-label="Videos"', 'aria-label="Library"', 'aria-label="Games"']) expect(page).toContain(s);
    const api = await (await handle(new Request('https://search.flisk.si/api/search?q=drag+and+drop'), {}, { fetch: fake(), cache: null })).json();
    expect(api.images).toHaveLength(1);
    expect(api.games).toHaveLength(1);
  });

  test('pictures are the lead pictures of articles, and no other files are asked for', async () => {
    const calls = [];
    await searchMore('drag and drop', { fetch: fake(calls), only: ['images'] });
    expect(calls.map((u) => new URL(u).host)).toEqual(['en.wikipedia.org']);
    expect(new URL(calls[0]).searchParams.get('gsrnamespace')).toBe('0');
  });

  test('the page allows the pictures of the videos on it, and of no other site', async () => {
    const policy = async (path) => /img-src ([^;]*)/.exec((await handle(new Request(`https://search.flisk.si${path}`), {}, { fetch: fake(), cache: null })).headers.get('content-security-policy'))[1].split(' ');
    const home = await policy('/');
    expect((await policy('/?q=drag+and+drop')).filter((x) => !home.includes(x))).toEqual(['https://pictures.example.org']);
    expect(videoImageHosts([{ thumb: 'https://archive.org/a' }, { thumb: '' }, { thumb: 'https://b.example.org:444/x' }])).toEqual(['https://*.archive.org', 'https://archive.org']);
  });
});

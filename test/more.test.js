import { describe, expect, test } from 'bun:test';
import { searchMore } from '../src/more.js';
import { handle } from '../src/index.js';

const fake = (calls = []) => async (url) => {
  const u = String(url);
  calls.push(u);
  if (u.startsWith('https://commons.wikimedia.org/')) return Response.json({ query: { pages: { 1: { index: 1, title: 'File:Drag_and_drop_example.gif', imageinfo: [{ mime: 'image/gif', thumburl: 'https://upload.wikimedia.org/a.gif', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Drag_and_drop_example.gif' }] }, 2: { index: 2, title: 'File:x.pdf', imageinfo: [{ mime: 'application/pdf', thumburl: 'https://upload.wikimedia.org/x.png', descriptionurl: 'https://commons.wikimedia.org/wiki/File:x.pdf' }] } } } });
  if (u.startsWith('https://library.flisk.si/')) return Response.json({ results: [{ title: 'Drag and drop', description: 'GUI gesture', url: 'https://en.wikipedia.org/wiki/Drag_and_drop', thumbnail: { src: 'https://thumb.wikimedia.org/t.gif' } }] });
  if (u.startsWith('https://videos.flisk.si/')) return Response.json({ results: [{ title: 'H5P drag and drop', channel: 'ELEA', thumbnail: 'https://sepiasearch.org/t', duration: 419, watch: 'https://videos.flisk.si/watch?id=1' }] });
  if (u.startsWith('https://games.flisk.si/')) return Response.json([{ title: 'Puzzle Drag', category: 'Puzzle', description: 'Drag pieces and drop them.', thumb: '/thumbs/p.jpg', url: 'https://games.flisk.si/p' }, { title: 'Koi Pond', category: 'Entertainment', description: 'Walk a village.', thumb: '/thumbs/k.jpg', url: 'https://k.test/' }]);
  if (u.startsWith('https://tools.flisk.si/')) return Response.json({ items: [{ name: 'Citable', tagline: 'Can AI cite your site?', category: 'SEO', url: 'https://citable.flisk.si' }] });
  return new Response('', { status: 503 });
};

describe('more sections', () => {
  test('images, library, videos and games come in, filtered and https only', async () => {
    const m = await searchMore('top bar drag and drop', { fetch: fake() });
    expect(m.images).toHaveLength(1);
    expect(m.images[0]).toMatchObject({ src: 'https://upload.wikimedia.org/a.gif', title: 'Drag and drop example' });
    expect(m.library[0].url).toBe('https://en.wikipedia.org/wiki/Drag_and_drop');
    expect(m.videos[0]).toMatchObject({ duration: 419, url: 'https://videos.flisk.si/watch?id=1' });
    expect(m.tools[0]).toMatchObject({ title: 'Citable', url: 'https://citable.flisk.si/' });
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
    for (const s of ['aria-label="Images"', 'aria-label="Videos"', 'aria-label="Library"', 'aria-label="Games"', 'aria-label="Tools"']) expect(page).toContain(s);
    const api = await (await handle(new Request('https://search.flisk.si/api/search?q=drag+and+drop'), {}, { fetch: fake(), cache: null })).json();
    expect(api.images).toHaveLength(1);
    expect(api.games).toHaveLength(1);
  });
});

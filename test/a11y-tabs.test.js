import { expect, test } from 'bun:test';
import { resultsPage } from '../src/page.js';

const render = (tab) => resultsPage({
  q: '<coffee>',
  tab,
  web: [{ url: 'https://example.com/', title: 'Coffee', snippet: 'A result' }],
  places: [],
  chat: 'https://chat.flisk.si',
  maps: 'https://maps.flisk.si',
});

test.each([undefined, 'places', 'web', 'images', 'library', 'videos', 'games'])(
  'the %s results view has a named navigation and one current page and heading',
  (tab) => {
    const html = render(tab);
    const nav = html.match(/<nav class="tabs" aria-label="Result types">([\s\S]*?)<\/nav>/)?.[1];
    expect(nav).toBeDefined();
    const active = [...nav.matchAll(/<a href="([^"]+)"[^>]* aria-current="page">/g)];
    expect(active.map((match) => match[1])).toEqual([
      `/?q=%3Ccoffee%3E${tab ? `&amp;tab=${tab}` : ''}`,
    ]);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('<h1 class="sr-only">Results for “&lt;coffee&gt;”</h1>');
  },
);

test('web result titles are level-two headings', () => {
  expect(render('web')).toContain('<h2><a href="https://example.com/" rel="noopener">Coffee</a></h2>');
});

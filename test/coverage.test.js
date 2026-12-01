import { expect, test } from 'bun:test';
import { bm25Rank } from '../src/web.js';

test('a page naming one word of a three-word question ranks below one naming all three', () => {
  const docs = [
    { title: 'KIRO 7 News Seattle KIRO-TV', snippet: 'Seattle news, weather, traffic', source: 'searxng' },
    { title: 'Install Kiro CLI on Amazon Linux', snippet: 'Amazon Kiro install script', source: 'searxng' },
  ];
  expect(bm25Rank('kiro amazon install', docs)[0].title).toMatch(/Install Kiro CLI/);
});

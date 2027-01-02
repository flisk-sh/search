// The site of the product that was asked about goes first (docs/adr/0010, point 3).
import { expect, test } from 'bun:test';
import { isSiteOf } from '../src/site-of.js';
import { putInOrder } from '../src/web.js';

const page = (source, url, title, snippet = '') => ({ source, url, title, snippet });
const order = (q, pages) => putInOrder(q, pages).map((r) => r.url);

test('a site has the name of the product as its registered name, whole or with an ending that projects use', () => {
  for (const [name, url] of [['stripe', 'https://docs.stripe.com/webhooks'], ['postgres', 'https://www.postgresql.org/'], ['typescript', 'https://www.typescriptlang.org/docs/'], ['rust', 'https://doc.rust-lang.org/book/'], ['github', 'https://docs.github.com/en/actions'], ['go', 'https://go.dev/']]) expect([url, isSiteOf(name, url)]).toEqual([url, true]);
  for (const [name, url] of [['kiro', 'https://kiro7.com/'], ['kiro', 'https://kiro.example.com/'], ['github', 'https://github.com/a/b'], ['github', 'https://a.github.io/'], ['openai', 'https://community.openai.com/t/1'], ['go', 'https://gojs.net/'], ['netlify', 'https://someone.netlify.app/'], ['', 'https://x.com/'], ['kiro', 'no address']]) expect([url, isSiteOf(name, url)]).toEqual([url, false]);
});

test('a page of the product about the question goes before its home page, and both before a repository', () => {
  const home = page('ranker', 'https://redis.io/', 'redis: a data store');
  const repo = page('ranker', 'https://github.com/redis/redis', 'redis/redis', '70000 stars.');
  const docs = page('searxng', 'https://redis.io/docs/sorted-sets/', 'Redis sorted sets');
  const other = page('github', 'https://github.com/x/redis-sorted-sets', 'x/redis-sorted-sets', '3 stars. redis sorted sets');
  expect(order('redis sorted sets', [repo, other, home, docs])).toEqual([docs.url, home.url, repo.url, other.url]);
  expect(order('redis', [repo, docs, home])[0]).toBe(home.url);
});

test('a site that only shares a word with the question gets no better place', () => {
  const recipe = page('searxng', 'https://recipes.example/apple-pie', 'Apple pie recipe', 'The best apple pie');
  expect(order('apple pie recipe', [page('searxng', 'https://www.apple.com/shop', 'Apple store'), recipe])[0]).toBe(recipe.url);
});

test('the name of a company that is an ordinary word needs every word of the question, unless the ranker knows the product', () => {
  const visa = page('searxng', 'https://www.visa.com/requirements', 'Visa requirements');
  const wiki = page('searxng', 'https://en.wikipedia.org/wiki/Visa_policy_of_India', 'Indian visa requirements');
  expect(order('indian visa requirements', [visa, wiki])[0]).toBe(wiki.url);
  const numpy = page('searxng', 'https://numpy.org/doc/broadcasting', 'Broadcasting in numpy');
  const product = page('ranker', 'https://numpy.org/', 'numpy: arrays');
  expect(order('numpy broadcasting rules', [wiki, product, numpy])[0]).toBe(numpy.url);
});

test('a page that anybody can put up is not the site of the company that hosts it', () => {
  const real = page('searxng', 'https://docs.netlify.com/redirects', 'Netlify redirects');
  expect(order('netlify redirects', [page('searxng', 'https://someone.netlify.app/x', 'Netlify redirects netlify redirects'), real])[0]).toBe(real.url);
});

test('repositories get three places while other pages wait', () => {
  const repos = [1, 2, 3, 4, 5].map((n) => page('github', `https://github.com/a/r${n}`, `a/html-dialog-element-${n}`, '900 stars. html dialog element'));
  const web = page('searxng', 'https://guide.example/dialog', 'Dialogs', 'the html way');
  expect(order('html dialog element', [...repos, web]).indexOf(web.url)).toBe(3);
});

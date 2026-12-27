// Opening a page that a stranger named: which addresses, which redirects, robots.txt, and what counts as the text.
import { expect, test } from 'bun:test';
import { isPrivateAddress, publicUrl } from '../src/address.js';
import { highlightsOf, readPage, textOf, USER_AGENT } from '../src/read-page.js';
import { mayOpen } from '../src/robots.js';

const html = (body, headers = {}) => new Response(body, { headers: { 'content-type': 'text/html', ...headers } });
const LONG = 'A sentence that is long enough to count as text. '.repeat(8);
const web = (pages, { ip = ['93.184.216.34'], robots } = {}) => ({
  resolve: async (host) => (typeof ip === 'function' ? ip(host) : ip),
  cache: null,
  fetch: async (url) => {
    const u = new URL(url);
    if (u.pathname === '/robots.txt') return robots ? robots(u) : new Response('', { status: 404 });
    return pages[u.href]?.() ?? new Response('', { status: 404 });
  },
});
const codeOf = (address, deps) => readPage(address, deps).then(() => 'read', (e) => e.code);

test('only public http and https addresses', () => {
  for (const bad of ['', 'ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'http://localhost/', 'http://localhost./', 'http://intranet/', 'http://10.0.0.1/', 'http://169.254.169.254/latest', 'http://0x7f.1/', 'http://2130706433/', 'http://[::1]/', 'http://a.internal/', 'https://example.com:8443/', 'https://user:pass@example.com/']) expect([bad, publicUrl(bad)]).toEqual([bad, null]);
  expect(publicUrl('https://example.com/a#b').href).toBe('https://example.com/a');
  for (const ip of ['10.1.2.3', '127.0.0.1', '::1', '::ffff:10.0.0.1', 'fd00::1', 'fe80::1', '64:ff9b::a00:1', '2002:a00:1::', 'nonsense']) expect([ip, isPrivateAddress(ip)]).toEqual([ip, true]);
  for (const ip of ['93.184.216.34', '192.0.78.24', '2606:4700::1', '2002:5db8:d822::']) expect([ip, isPrivateAddress(ip)]).toEqual([ip, false]);
});

test('a name or a redirect that leads inside a network is refused', async () => {
  expect(await codeOf('https://example.com/', web({}, { ip: ['93.184.216.34', '10.0.0.1'] }))).toBe('bad_address');
  const to = (location) => web({ 'https://example.com/': () => new Response('', { status: 302, headers: { location } }) }, { ip: (h) => [h === 'evil.com' ? '127.0.0.1' : '93.184.216.34'] });
  for (const location of ['http://127.0.0.1/', 'https://evil.com/', 'file:///x']) expect([location, await codeOf('https://example.com/', to(location))]).toEqual([location, 'bad_address']);
  expect(await codeOf('https://example.com/', to('https://example.com/'))).toBe('unreachable'); // for ever in a circle
  expect(await codeOf('https://example.com/', web({}, { ip: [] }))).toBe('unreachable');
});

test('robots.txt decides, also after a redirect to another site', async () => {
  const robots = (u) => (u.hostname === 'closed.com' ? new Response('User-agent: *\nDisallow: /') : new Response('', { status: 404 }));
  const deps = web({ 'https://example.com/': () => new Response('', { status: 301, headers: { location: 'https://closed.com/' } }), 'https://closed.com/': () => html(LONG) }, { robots });
  expect(await codeOf('https://closed.com/', deps)).toBe('robots');
  expect(await codeOf('https://example.com/', deps)).toBe('robots');
  expect(await codeOf('https://example.com/', web({}, { robots: () => new Response('', { status: 503 }) }))).toBe('unreachable');
});

test('robots.txt that is at another address is found there', async () => {
  const robots = (u) => (u.hostname === 'example.com' ? new Response('', { status: 301, headers: { location: 'https://www.example.com/robots.txt' } }) : new Response('User-agent: *\nDisallow: /'));
  expect(await codeOf('https://example.com/', web({ 'https://example.com/': () => html(LONG) }, { robots }))).toBe('robots');
  const inward = () => new Response('', { status: 301, headers: { location: 'http://127.0.0.1/robots.txt' } });
  expect(await codeOf('https://example.com/', web({ 'https://example.com/': () => html(LONG) }, { robots: inward }))).toBe('unreachable');
});

test('the rules of robots.txt', () => {
  const of = (text, path) => mayOpen(text, path);
  // Another spelling of a closed path is the same path.
  expect(of('User-agent: *\nDisallow: /admin', '/%61dmin')).toBe(false);
  expect(of('User-agent: *\nDisallow: /приват', new URL('https://a.com/приват').pathname)).toBe(false);
  expect(of('User-agent: *\nDisallow: /a%2fb', '/a/b')).toBe(true);
  expect(of('User-agent: *\nDisallow: /', '/a')).toBe(false);
  expect(of('User-agent: *\nDisallow:', '/a')).toBe(true);
  expect(of('User-agent: *\nDisallow: /\n\nUser-agent: FliskSearchBot\nAllow: /', '/a')).toBe(true);
  expect(of('User-agent: *\nAllow: /\nUser-agent: other\nUser-agent: flisksearchbot # us\nDisallow: /a', '/a/b')).toBe(false);
  expect(of('User-agent: FliskSearchBot\nDisallow:\n\nUser-agent: *\nDisallow: /', '/a')).toBe(true);
  expect(of('User-agent: *\nDisallow: /a\nAllow: /a/b', '/a/b/c')).toBe(true);
  expect(of('User-agent: *\nDisallow: /*.pdf$', '/x/y.pdf')).toBe(false);
  expect(of('User-agent: *\nDisallow: /*.pdf$', '/x/y.pdf?a')).toBe(true);
  expect(of('User-agent: *\nDisallow: /*?q=*&b', '/x?q=1&b=2')).toBe(false);
  const from = performance.now();
  of(`User-agent: *\nDisallow: /${'*a'.repeat(240)}b$`, `/${'a'.repeat(5000)}`);
  expect(performance.now() - from).toBeLessThan(50);
});

test('it says who it is, cuts a long page, and refuses a file', async () => {
  let sent;
  const deps = web({});
  const reads = (res) => ({ ...deps, fetch: async (url, init) => { if (String(url).endsWith('robots.txt')) return new Response('', { status: 404 }); sent = init; return res; } });
  const { text } = await readPage('https://example.com/', reads(html(`<title>T</title><body>${LONG.repeat(3000)}`)));
  expect(sent.headers['user-agent']).toBe(USER_AGENT);
  expect(text.length).toBeLessThanOrEqual(200_000);
  expect(await codeOf('https://example.com/', reads(html('x', { 'content-type': 'image/png' })))).toBe('not_text');
  expect((await readPage('https://example.com/', reads(html('a  <b>\n\nc', { 'content-type': 'text/plain' })))).text).toBe('a <b>\nc');
});

test('the text is what a person reads', () => {
  const page = textOf(`<!doctype html><html><head><title>One &amp; two</title><style>p{}</style></head><body><header>Top</header><nav>Menu</nav><main><h1>Hello</h1><p>${LONG}</p><p>3 < 4 &lt;b&gt; caf&#233;<br>next</p><script>if (a<b) x()</script><!-- <p>hidden</p> --></main><footer>Foot</footer></body></html>`);
  expect(page.title).toBe('One & two');
  expect(page.text).toStartWith('Hello\nA sentence');
  expect(page.text).toEndWith('3 < 4 <b> café\nnext');
  expect(textOf('<p>No head, no body</p>').text).toBe('No head, no body');
  // Whole sites are inside one form (ASP.NET).
  expect(textOf('<body><form><h1>Hello</h1><p>All the text</p><button>Go</button></form></body>').text).toBe('Hello\nAll the text');
  // A page that puts its text beside <main>.
  expect(textOf(`<body><main></main><div>${LONG}</div></body>`).text).toContain('A sentence');
});

test('a page in another charset is readable, named by the header or by the page', async () => {
  const bytes = Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xb3, 0xf2]); // "Привіт" in windows-1251
  const reads = (type, head = '') => ({ ...web({}), fetch: async (url) => (String(url).endsWith('robots.txt') ? new Response('', { status: 404 }) : new Response(new Blob([head, bytes]), { headers: { 'content-type': type } })) });
  expect((await readPage('https://example.com/', reads('text/html; charset=windows-1251'))).text).toBe('Привіт');
  expect((await readPage('https://example.com/', reads('text/html', '<meta charset="windows-1251">'))).text).toBe('Привіт');
  expect((await readPage('https://example.com/', reads('text/html; charset=nonsense', 'plain '))).text).toStartWith('plain');
});

test('a page made to be slow is read quickly', () => {
  const from = performance.now();
  for (const piece of ['<script ', '<main>', '<!--', '<', '</main', '<title ', '<meta "date" ', '<nav></nav', '&#1']) textOf(piece.repeat(400_000 / piece.length));
  expect(performance.now() - from).toBeLessThan(1500);
});

test('passages are the ones that say the words of the question, in the order of the page', () => {
  const text = 'Nothing to see in this long sentence at all.\nHere you build the app and it takes a minute. Now deploy the app to the server of your choice.\nshort';
  expect(highlightsOf(text, ['deploy', 'app'], 2)).toEqual(['Here you build the app and it takes a minute.', 'Now deploy the app to the server of your choice.']);
  expect(highlightsOf(text, ['zebra'])).toEqual([]);
});

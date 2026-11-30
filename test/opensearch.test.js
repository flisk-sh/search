import { describe, expect, test } from 'bun:test';
import { handle } from '../src/index.js';
import { openSearchXml, SEARCH_LINK, OPENSEARCH_TYPE } from '../src/opensearch.js';

const fakeFetch = async () => new Response('no', { status: 503 });
const deps = { fetch: fakeFetch, cache: null };
const env = { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' };
const get = (path, init, e = env) => handle(new Request(`https://search.flisk.si${path}`, init), e, deps);

describe('OpenSearch descriptor', () => {
  test('/opensearch.xml is served as an OpenSearch description with the search template', async () => {
    const r = await get('/opensearch.xml');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe(OPENSEARCH_TYPE);
    const xml = await r.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"');
    expect(xml).toContain('<ShortName>Flisk Search</ShortName>');
    expect(xml).toContain('<Url type="text/html" method="get" template="https://search.flisk.si/?q={searchTerms}"/>');
    expect(xml.trimEnd().endsWith('</OpenSearchDescription>')).toBe(true);
  });

  test('the icon is a 16x16 PNG, the size Chromium accepts for a search engine', async () => {
    const xml = await (await get('/opensearch.xml')).text();
    expect(xml).toContain('<Image width="16" height="16" type="image/png">https://search.flisk.si/icon-16.png</Image>');
    const r = await get('/icon-16.png');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await r.arrayBuffer());
    // PNG signature, then the IHDR chunk: width and height as 32-bit big-endian at bytes 16..23.
    expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(16)).toBe(16);
    expect(view.getUint32(20)).toBe(16);
  });

  test('HEAD answers with the headers and no body', async () => {
    const r = await get('/opensearch.xml', { method: 'HEAD' });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe(OPENSEARCH_TYPE);
    expect(await r.text()).toBe('');
  });

  test('the template follows PUBLIC_ORIGIN, so a local or staging copy advertises itself', () => {
    const xml = openSearchXml('http://localhost:8798/');
    expect(xml).toContain('template="http://localhost:8798/?q={searchTerms}"');
    expect(xml).toContain('<moz:SearchForm>http://localhost:8798/</moz:SearchForm>');
  });

  test('the template is a real search: filling it in reaches the results page for that query', async () => {
    const xml = await (await get('/opensearch.xml')).text();
    const template = xml.match(/template="([^"]+)"/)[1];
    const r = await handle(new Request(template.replace('{searchTerms}', encodeURIComponent('ljubljana coffee'))), env, deps);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('ljubljana coffee');
  });
});

describe('pages advertise the descriptor', () => {
  test('the home page links the OpenSearch descriptor', async () => {
    const html = await (await get('/')).text();
    expect(html).toContain(SEARCH_LINK);
  });

  test('a results page links it too', async () => {
    const html = await (await get('/?q=coffee')).text();
    expect(html).toContain(SEARCH_LINK);
  });

  test('the /embed bar on maps.flisk.si does not need it', async () => {
    const html = await (await get('/embed?q=coffee')).text();
    expect(html).not.toContain('rel="search"');
  });
});

describe('set as default search', () => {
  test('the home page has a button that opens the steps, with the URL to paste', async () => {
    const html = await (await get('/')).text();
    expect(html).toContain('id="setdef"');
    expect(html).toContain('Set as default search');
    expect(html).toContain('chrome://settings/searchEngines?search=flisk');
    expect(html).toContain('/?q=%s');
  });
});

describe('the set-as-default script', () => {
  test('it is valid JavaScript in every language (a regex in a template string once lost its backslashes)', async () => {
    for (const l of ['en', 'fr', 'ja', 'uk']) {
      const html = await (await get('/', { 'accept-language': l })).text();
      const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((x) => x.includes('setdefdlg'));
      expect(script).toBeTruthy();
      expect(() => new Function(script)).not.toThrow();
      expect(script).toContain('/Firefox\\//');
    }
  });
  test('the browser-specific steps are all there: Chrome, Edge and Brave link the filtered settings page, Firefox and Safari have notes', async () => {
    const html = await (await get('/')).text();
    for (const u of ['chrome://settings/searchEngines?search=flisk', 'edge://settings/searchEngines?search=flisk', 'brave://settings/searchEngines?search=flisk']) expect(html).toContain(u);
    for (const b of ['chrome', 'edge', 'brave', 'firefox', 'safari']) expect(html).toContain(`data-b="${b}"`);
  });
});

describe('favicon for the browser search engine list', () => {
  test('the home page declares the 16x16 PNG icon, which Chrome shows next to the engine (it ignores data: icons)', async () => {
    const html = await (await get("/")).text();
    expect(html).toContain('<link rel="icon" type="image/png" sizes="16x16" href="/icon-16.png">');
  });
});

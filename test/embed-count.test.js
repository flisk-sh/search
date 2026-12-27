import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const get = async (path) => (await handle(
  new Request(`https://search.flisk.si${path}`),
  { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' },
  { cache: null },
)).text();

test('the bar inside Maps is not a visit to Search, and the home page is (docs/adr/0006)', async () => {
  for (const path of ['/embed', '/embed?q=coffee&lang=de']) expect(await get(path)).not.toContain('flisk.sh/a.js');
  expect(await get('/')).toContain('data-domain="search.flisk.si" src="https://flisk.sh/a.js"');
});

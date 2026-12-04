import { expect, test } from 'bun:test';
import { handle } from '../src/index.js';

const get = (path, headers) => handle(
  new Request(`https://search.flisk.si${path}`, { headers }),
  { MAPS_ORIGIN: 'https://maps.flisk.si', CHAT_ORIGIN: 'https://chat.flisk.si' },
  { cache: null },
);

test('the English embed keeps its language between translated pages', async () => {
  const german = await get('/?lang=de');
  expect(await german.text()).toContain('<html lang="de">');

  const embed = await get('/embed');
  const html = await embed.text();
  expect(html).toContain('<html lang="en">');
  expect(html).toContain('placeholder="Search maps.flisk.si"');

  const french = await get('/?lang=fr');
  expect(await french.text()).toContain('<html lang="fr">');

  const queriedEmbed = await get('/embed?q=coffee&lang=de', { 'Accept-Language': 'fr' });
  expect(await queriedEmbed.text()).toContain('<html lang="en">');
});

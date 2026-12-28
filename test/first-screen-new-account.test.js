import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

test('an account with no key is shown how to get its first answer', () => {
  const keys = readFileSync(new URL('../web/src/pages/Keys.tsx', import.meta.url), 'utf8');
  expect(keys).toContain('Your first answer in three steps');
  expect(keys).toContain('!data.keys.length');
});

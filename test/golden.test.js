import { test, expect, describe } from 'bun:test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dir, '..');
const goldenDir = path.join(root, 'test', 'golden');
const ALLOWED_INTENTS = ['concept', 'how-to', 'install-docs', 'local-language', 'navigational', 'news', 'place', 'product'];

const files = readdirSync(goldenDir).filter((f) => f.endsWith('.json')).sort();

describe('golden sets', () => {
  test('there are golden files', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const f of files) {
    describe(f, () => {
      const set = JSON.parse(readFileSync(path.join(goldenDir, f), 'utf8'));

      test('has a persona string and exactly 12 queries', () => {
        expect(typeof set.persona).toBe('string');
        expect(set.persona.length).toBeGreaterThan(0);
        expect(Array.isArray(set.queries)).toBe(true);
        expect(set.queries.length).toBe(12);
      });

      test('every query has the expected shape', () => {
        for (const item of set.queries) {
          expect(typeof item.q).toBe('string');
          expect(item.q.trim().length).toBeGreaterThan(0);
          expect(ALLOWED_INTENTS).toContain(item.intent);
          expect(Array.isArray(item.expectHosts)).toBe(true);
          expect(item.expectHosts.every((h) => typeof h === 'string')).toBe(true);
          expect(Array.isArray(item.banHosts)).toBe(true);
          expect(item.banHosts.every((h) => typeof h === 'string')).toBe(true);
          expect(typeof item.places).toBe('boolean');
        }
      });
    });
  }
});

describe('golden runner', () => {
  test('scripts/golden.mjs exists', () => {
    expect(existsSync(path.join(root, 'scripts', 'golden.mjs'))).toBe(true);
  });
});

// The list of the ethics gate for a test: the one that Search is deployed with, and these blocked sites or trusted ones.
import COPY from '../src/ethics-rules.json';
import { forgetRules } from '../src/ethics.js';
import { readRules } from '../src/gate.js';

export async function useRules({ blocked = [], trusted = COPY.trusted.domains } = {}) {
  forgetRules();
  await readRules(async () => Response.json({ ...COPY, trusted: { ...COPY.trusted, domains: trusted }, blocked: { ...COPY.blocked, domains: blocked } }), null);
}
export const blocking = (...blocked) => useRules({ blocked });

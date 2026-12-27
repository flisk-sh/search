import { defineConfig, mergeConfig } from 'vite';
import { cabinetCall } from '../src/cabinet.js';
import { portalVite } from './kit/vite.ts';

// The pages of /console. `bun run dev` runs the cabinet's own Worker code beside them, with a database in memory and a stand-in for the
// sign-in. The build goes next to the Worker's other files, in a folder of its own: "/" of the site is not one of these pages.
export default defineConfig(async ({ command }) => {
  if (command === 'build') return mergeConfig(portalVite({ handle: async () => Response.json({}) }), { base: '/_console/', build: { outDir: '../public/_console', emptyOutDir: true } });
  // Only bun has the database of the tests, and the build runs in node, so the name is not one that Vite follows.
  const database = new URL('../test/d1.js', import.meta.url).href;
  const { fakeD1 } = await import(database) as { fakeD1: () => unknown };
  return portalVite({ handle: (req, env, ctx) => cabinetCall(req, env, { waitUntil: ctx.waitUntil }), env: { DB: fakeD1() } });
});

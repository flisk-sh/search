#!/usr/bin/env bun
// Run by the deploy (.github/workflows/deploy.yml), so nobody handles a secret by hand. SESSION_SECRET is random and made
// only when the Worker has none: replacing it would sign everyone out. The value goes to wrangler on stdin, never to a log.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

/** Pure: the secrets to set, given the names the Worker has. */
export const plan = (existing: string[], random = () => randomBytes(32).toString('hex')): [string, string][] =>
  ['SESSION_SECRET'].filter((name) => !existing.includes(name)).map((name): [string, string] => [name, random()]);

if (import.meta.main) {
  const wrangler = (args: string[], input?: string) => execFileSync(process.execPath, ['x', 'wrangler@4', ...args], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] });
  const names = (JSON.parse(wrangler(['secret', 'list', '--format', 'json'])) as { name: string }[]).map((s) => s.name);
  for (const [name, value] of plan(names)) {
    wrangler(['secret', 'put', name], value);
    process.stdout.write(`set ${name}\n`);
  }
}

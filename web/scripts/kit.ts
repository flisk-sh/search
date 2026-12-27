#!/usr/bin/env bun
// kit/ has one source: flisk-sh/portal-template. Every portal has a copy that nobody edits (docs/adr/0001).
//   bun run kit stamp    in the template, after a change in kit/: writes the new fingerprint
//   bun run kit update   in a portal: takes the newest kit from the template
//   bun run kit check    in a portal: fails when the copy is behind the template
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SOURCE = 'https://github.com/flisk-sh/portal-template.git';
const STAMP = 'KIT';
const GEL_MARK = Buffer.from('// gel:shared ');

/** One fingerprint for the names and contents of every file in a kit folder. A file marked "gel:shared" is left out: flisk-sh/gel
 *  owns it, checks it and renews it in every repository by itself. */
export function fingerprint(dir: string): string {
  const hash = createHash('sha256');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== STAMP).map((f) => join(f.parentPath, f.name).slice(dir.length).replaceAll('\\', '/')).sort((a, b) => (a < b ? -1 : 1));
  for (const f of files) {
    const text = readFileSync(join(dir, f));
    if (!text.subarray(0, 14).equals(GEL_MARK)) hash.update(`${f}\0`).update(text).update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}
export const stampOf = (dir: string) => readFileSync(join(dir, STAMP), 'utf8').trim();

if (import.meta.main) {
  const what = process.argv[2];
  if (what === 'stamp') writeFileSync(join('kit', STAMP), `${fingerprint('kit')}\n`);
  else if (what === 'update' || what === 'check') {
    const dir = mkdtempSync(join(tmpdir(), 'portal-kit-'));
    try {
      const got = Bun.spawnSync(['git', 'clone', '--quiet', '--depth', '1', SOURCE, dir], { stderr: 'inherit' });
      if (got.exitCode) throw new Error('Could not read the template.');
      const theirs = join(dir, 'kit');
      if (fingerprint(theirs) === fingerprint('kit')) console.log('The kit is the newest one.');
      else if (what === 'check') { console.error('The kit is behind flisk-sh/portal-template. Run: bun run kit update'); process.exitCode = 1; }
      else { rmSync('kit', { recursive: true }); cpSync(theirs, 'kit', { recursive: true }); console.log('Updated kit/. Run: bun install && bun run check'); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  } else { console.error('Say what to do: stamp, update or check.'); process.exitCode = 1; }
}

// Golden-set runner for search.flisk.si.
// Reads test/golden/*.json, runs every query against /api/search, and checks:
//   hit    : one of the first 3 web results has a host equal to, or ending in ".", an expectHosts entry
//            (skipped when expectHosts is empty)
//   ban    : none of the first 5 web results matches banHosts
//   places : (places.length > 0) equals the query's places flag
// Prints one line per query and a summary per persona plus overall. Always exits 0.
// Env: SEARCH_URL overrides the base (default https://search.flisk.si).

import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const goldenDir = path.join(here, '..', 'test', 'golden');
const base = (process.env.SEARCH_URL || 'https://search.flisk.si').replace(/\/+$/, '');
const DELAY_MS = 1200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hostOf = (url) => {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
};
const matchesHost = (host, pattern) => {
  const p = String(pattern).toLowerCase().replace(/^\.+/, '');
  return !!host && (host === p || host.endsWith('.' + p));
};

async function loadGolden() {
  const files = (await readdir(goldenDir)).filter((f) => f.endsWith('.json')).sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));
  const sets = [];
  for (const f of files) {
    sets.push(JSON.parse(await readFile(path.join(goldenDir, f), 'utf8')));
  }
  return sets;
}

async function runQuery(q) {
  const url = `${base}/api/search?q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function main() {
  let sets;
  try {
    sets = await loadGolden();
  } catch (e) {
    console.log(`Could not read golden files: ${e.message}`);
    return;
  }

  const overall = { pass: 0, total: 0 };
  let first = true;

  for (const set of sets) {
    const persona = set.persona || path.basename(set.file || 'unknown');
    const perPersona = { pass: 0, total: 0 };
    console.log(`\n== ${persona} (${set.queries.length} queries)`);

    for (const item of set.queries) {
      if (!first) await sleep(DELAY_MS);
      first = false;

      const reasons = [];
      let web = [];
      let places = [];
      let top3 = [];
      try {
        const data = await runQuery(item.q);
        web = Array.isArray(data.web) ? data.web : [];
        places = Array.isArray(data.places) ? data.places : [];
        top3 = web.slice(0, 3).map((r) => hostOf(r.url) || '(no host)');

        const expect = item.expectHosts || [];
        if (expect.length > 0) {
          const hit = web.slice(0, 3).some((r) => {
            const h = hostOf(r.url);
            return expect.some((p) => matchesHost(h, p));
          });
          if (!hit) reasons.push(`no expected host [${expect.join(', ')}] in top 3`);
        }

        const bans = item.banHosts || [];
        if (bans.length > 0) {
          const banned = web.slice(0, 5).find((r) => {
            const h = hostOf(r.url);
            return bans.some((p) => matchesHost(h, p));
          });
          if (banned) reasons.push(`banned host ${hostOf(banned.url)} in top 5`);
        }

        if ((places.length > 0) !== item.places) {
          reasons.push(`places ${places.length > 0 ? 'present' : 'absent'}, expected ${item.places ? 'present' : 'absent'}`);
        }
      } catch (e) {
        reasons.push(`request error: ${e.message}`);
      }

      const ok = reasons.length === 0;
      perPersona.total++;
      overall.total++;
      if (ok) { perPersona.pass++; overall.pass++; }
      const hosts = top3.length ? top3.join(', ') : '-';
      console.log(`${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(item.q)}${ok ? '' : ' :: ' + reasons.join('; ')} | top3: ${hosts}`);
    }

    const pct = perPersona.total ? ((100 * perPersona.pass) / perPersona.total).toFixed(1) : '0.0';
    console.log(`-- ${persona}: ${perPersona.pass}/${perPersona.total} (${pct}%)`);
  }

  const pct = overall.total ? ((100 * overall.pass) / overall.total).toFixed(1) : '0.0';
  console.log(`\nOVERALL: ${overall.pass}/${overall.total} (${pct}%) against ${base}`);
}

main().catch((e) => {
  console.log(`golden run failed: ${e.message}`);
}).finally(() => {
  process.exitCode = 0;
});

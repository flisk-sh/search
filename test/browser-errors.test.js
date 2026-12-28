// Search's problems reach Flisk Traces, its own and its pages' (flisk-sh/gel ADR 0098).
import { expect, spyOn, test } from 'bun:test';
import worker from '../src/index.js';

async function call(url, init, env = {}) {
  const rows = [], work = [];
  const res = await worker.fetch(new Request(url, init), { TRACES: { report: async (r) => { rows.push(r); return { ok: true }; } }, ...env }, { waitUntil: (p) => { work.push(p); } });
  await Promise.all(work);
  return { res, rows };
}

test('an error the API turns into a 500 is told with the real error', async () => {
  const quiet = spyOn(console, 'error').mockImplementation(() => {});
  const DB = { prepare: () => { throw new TypeError('no table for "what somebody asked"'); } };
  const { res, rows } = await call('https://search.flisk.si/v1/search', { method: 'POST', headers: { authorization: `Bearer search_${'a'.repeat(40)}` } }, { DB });
  quiet.mockRestore();
  expect(res.status).toBe(500);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ route: '/v1', kind: 'error' });
  expect(JSON.stringify(rows[0])).not.toContain('somebody');
});

test('a report of a broken page becomes a row, and a normal answer tells nothing', async () => {
  const body = JSON.stringify({ name: 'TypeError', message: 'x is not a function', file: 'https://search.flisk.si/_console/a.js', line: 1, col: 2, page: '/console/keys' });
  const { res, rows } = await call('https://search.flisk.si/api/trace', { method: 'POST', headers: { origin: 'https://search.flisk.si', 'content-length': String(body.length) }, body });
  expect(res.status).toBe(204);
  expect(rows).toHaveLength(1);
  expect((await call('https://search.flisk.si/')).rows).toEqual([]);
});

test('the pages load the script and may run it', async () => {
  const { res } = await call('https://search.flisk.si/');
  expect(await res.text()).toContain('<script src="/trace.js"></script>');
  expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
  expect(await Bun.file(new URL('../web/index.html', import.meta.url)).text()).toContain('<script src="/trace.js" defer></script>');
});

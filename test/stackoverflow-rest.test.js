// Stack Exchange refused 367 calls in one day, because the site asked on after it was told to wait.
import { expect, test } from 'bun:test';
import { searchWeb } from '../src/web.js';

function world(answer) {
  const kept = new Map(), asked = [];
  const at = (req) => (typeof req === 'string' ? req : req.url);
  const cache = {
    match: async (req) => kept.get(at(req))?.clone(),
    put: async (req, res) => { kept.set(at(req), res); },
  };
  const fetch = async (u) => { if (String(u).startsWith('https://api.stackexchange.com/')) asked.push(String(u)); return answer(); };
  const ask = (q) => searchWeb(q, { fetch, cache, only: ['stackoverflow'] });
  const rest = () => [...kept].find(([k]) => k.includes('/rest/'))?.[1].headers.get('cache-control');
  return { ask, asked, rest };
}
const throttled = (seconds, status = 400) => () => Response.json({ error_id: 502, error_name: 'throttle_violation', error_message: `too many requests from this IP, more requests available in ${seconds} seconds` }, { status });

test('after a refusal Stack Overflow is not asked again until its wait is over', async () => {
  const w = world(throttled(900));
  await w.ask('bun install windows');
  await w.ask('deno install windows');
  expect(w.asked).toHaveLength(1);
  expect(w.rest()).toBe('public, max-age=900');
});

test('a 429 without a time rests an hour, and a very long wait is cut to six hours', async () => {
  const plain = world(() => new Response('slow down', { status: 429 }));
  await plain.ask('bun install windows');
  expect(plain.rest()).toBe('public, max-age=3600');
  const long = world(throttled(80_000, 429));
  await long.ask('bun install windows');
  expect(long.rest()).toBe('public, max-age=21600');
});

test('an answer that asks for a pause is shown, and the pause is kept', async () => {
  const w = world(() => Response.json({ backoff: 10, items: [{ title: 'Install bun on windows', link: 'https://stackoverflow.com/q/1', tags: [] }] }));
  expect((await w.ask('bun install windows')).results).toHaveLength(1);
  expect(w.rest()).toBe('public, max-age=10');
});

test('another mistake does not rest the source', async () => {
  const w = world(() => Response.json({ error_name: 'bad_parameter' }, { status: 400 }));
  await w.ask('bun install windows');
  await w.ask('deno install windows');
  expect(w.asked).toHaveLength(2);
});

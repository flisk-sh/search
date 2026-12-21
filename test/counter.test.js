import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import worker, { CallCounter } from '../src/index.js';

const db = new Database(':memory:');
const counter = new CallCounter({ storage: { sql: { exec: (query, ...bindings) => db.query(query).all(...bindings) } } });
let broken = false;
const COUNTER = {
  idFromName: (name) => name,
  get: () => ({
    fetch: async (url, init) => {
      if (broken) throw new Error('counter down');
      return counter.fetch(new Request(url, init));
    },
  }),
};

// One request to the Worker, after everything it left for later has finished.
async function send(path, body, headers = {}) {
  const later = [];
  const response = await worker.fetch(
    new Request(`https://search.flisk.si${path}`, body ? { method: 'POST', body: JSON.stringify(body), headers } : { headers }),
    { COUNTER },
    { waitUntil: (p) => void later.push(p) },
  );
  await Promise.all(later);
  return response;
}
const made = async () => (await (await send('/api/count')).json()).made;
// no query, so the tool answers without a network request
const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_web', arguments: {} } };

describe('tool call count', () => {
  it("counts calls of known tools only, and not GEL's own requests", async () => {
    expect(await made()).toBe(0);
    await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    await send('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    await send('/mcp', { ...call, params: { name: 'no_such_tool' } });
    await send('/mcp', call, { 'user-agent': 'gel-mcp-probe/1.0' });
    expect(await made()).toBe(0);
    await send('/mcp', call);
    expect(await made()).toBe(1);
  });

  it('stores a tool name and a number, nothing from the call', () => {
    expect(db.query('SELECT * FROM calls').all()).toEqual([{ tool: 'search_web', n: 1 }]);
  });

  it('answers the tool call when the counter fails, and does not report zero', async () => {
    broken = true;
    const error = console.error;
    console.error = () => {};
    try {
      const response = await send('/mcp', call);
      expect(response.status).toBe(200);
      expect((await response.json()).result.content[0].type).toBe('text');
      expect((await send('/api/count')).status).toBe(503);
    } finally {
      console.error = error;
      broken = false;
    }
  });
});

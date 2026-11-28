// A small, read-only MCP server (JSON-RPC 2.0 over HTTP POST, no sessions, no storage), after app-factory's.
// Nothing here reads a secret: tools get the same `deps` (fetch, cache, searx) the HTTP API uses and never echo them.
const PROTOCOL = '2025-03-26';
const CORS = { 'access-control-allow-origin': '*' };
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });

// A tool answer: the JSON as text (for clients that only read content) and as structuredContent (an object).
export const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
export const problem = (message) => ({ isError: true, content: [{ type: 'text', text: String(message) }] });

export async function handleMcp(request, product, deps = {}) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, mcp-protocol-version, mcp-session-id', 'access-control-max-age': '86400' } });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed', hint: 'POST JSON-RPC 2.0 messages to /mcp (see https://search.flisk.si for the docs)' }, 405);
  let msg;
  try {
    msg = await request.json();
  } catch {
    return json(fail(null, -32700, 'Parse error'), 400);
  }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return json(fail(msg?.id ?? null, -32600, 'Invalid Request'), 400);
  const { id, method, params } = msg;
  if (id === undefined) return new Response(null, { status: 202, headers: CORS });
  if (method === 'initialize')
    return json(rpc(id, { protocolVersion: PROTOCOL, capabilities: { tools: {}, prompts: {} }, serverInfo: { name: product.serverName, version: product.version }, instructions: product.instructions }));
  if (method === 'ping') return json(rpc(id, {}));
  if (method === 'tools/list') return json(rpc(id, { tools: product.tools.map(({ run, ...t }) => t) }));
  if (method === 'prompts/list') return json(rpc(id, { prompts: product.prompts.map(({ build, ...p }) => p) }));
  if (method === 'tools/call') {
    const tool = product.tools.find((t) => t.name === params?.name);
    if (!tool) return json(fail(id, -32602, `Unknown tool: ${String(params?.name).slice(0, 60)}`));
    const args = params?.arguments;
    if (args != null && (typeof args !== 'object' || Array.isArray(args))) return json(rpc(id, problem('arguments must be an object')));
    try {
      return json(rpc(id, await tool.run(args ?? {}, deps)));
    } catch {
      return json(rpc(id, problem('The search failed. Try again in a moment.'))); // no detail: it could carry a URL
    }
  }
  if (method === 'prompts/get') {
    const prompt = product.prompts.find((p) => p.name === params?.name);
    const args = params?.arguments ?? {};
    const missing = (prompt?.arguments ?? []).filter((a) => a.required && !(typeof args[a.name] === 'string' && args[a.name].trim()));
    if (!prompt || missing.length) return json(fail(id, -32602, `Unknown prompt or missing argument: ${String(params?.name).slice(0, 60)}`));
    return json(rpc(id, prompt.build(args)));
  }
  return json(fail(id, -32601, `Method not found: ${String(method).slice(0, 60)}`));
}

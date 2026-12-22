// A small, read-only MCP server (JSON-RPC 2.0 over HTTP POST, no sessions, no storage of its own), after app-factory's.
// Nothing here reads a secret: tools get the same `deps` (fetch, cache, searx) the HTTP API uses and never echo them.
const PROTOCOL = '2025-03-26';
// The stateless revision: no initialize handshake, and lists say how long they may be cached. A client that finds it in
// `server/discover` skips `initialize` and `notifications/initialized`, which saves Worker requests on every session.
const MODERN = '2026-07-28';
const VERSIONS = [MODERN, PROTOCOL];
const META_VERSION = 'io.modelcontextprotocol/protocolVersion';
const META_SERVER = 'io.modelcontextprotocol/serverInfo';
const CACHE_HINT = { ttlMs: 3600 * 1000, cacheScope: 'public' }; // the lists change only with a deploy
const CORS = { 'access-control-allow-origin': '*' };
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message, data) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });

// A tool answer: the JSON as text (for clients that only read content) and as structuredContent (an object).
export const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
export const problem = (message) => ({ isError: true, content: [{ type: 'text', text: String(message) }] });

// Why a request that names its version in `_meta` cannot be answered (sent with HTTP 400), or null. Requests without
// one are from before 2026-07-28 and are answered as they always were.
function versionError(id, method, version, headers) {
  if (version === undefined) return null;
  const sent = headers.get('mcp-protocol-version');
  if (sent != null && sent !== version) return fail(id, -32020, 'MCP-Protocol-Version header does not match the request');
  if (!VERSIONS.includes(version)) return fail(id, -32022, 'Unsupported protocol version', { supported: VERSIONS, requested: version });
  const named = headers.get('mcp-method');
  if (named != null && named !== method) return fail(id, -32020, 'Mcp-Method header does not match the request');
  return null;
}

export async function handleMcp(request, product, deps = {}) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name', 'access-control-max-age': '86400' } });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed', hint: 'POST JSON-RPC 2.0 messages to /mcp (see https://search.flisk.si for the docs)' }, 405);
  let msg;
  try {
    msg = await request.json();
  } catch {
    return json(fail(null, -32700, 'Parse error'), 400);
  }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return json(fail(msg?.id ?? null, -32600, 'Invalid Request'), 400);
  const { id, method, params } = msg;
  const named = params?._meta?.[META_VERSION];
  const version = typeof named === 'string' ? named : undefined;
  const refused = versionError(id, method, version, request.headers);
  if (refused) return json(refused, 400);
  if (id === undefined) return new Response(null, { status: 202, headers: CORS });
  deps.onList?.(method, id);
  const modern = (version ?? request.headers.get('mcp-protocol-version')) === MODERN;
  const serverInfo = { name: product.serverName, version: product.version };
  // 2026-07-28 wants `resultType` on every result and the server's name beside it; older clients get the plain result.
  const ok = (result) => json(rpc(id, modern ? { resultType: 'complete', ...result, _meta: { ...result._meta, [META_SERVER]: serverInfo } } : result));
  const cached = (result) => ok(modern ? { ...result, ...CACHE_HINT } : result);
  if (method === 'server/discover')
    return json(rpc(id, { resultType: 'complete', supportedVersions: VERSIONS, capabilities: { tools: {}, prompts: {} }, instructions: product.instructions, _meta: { [META_SERVER]: serverInfo }, ...CACHE_HINT }));
  if (method === 'initialize')
    return ok({ protocolVersion: PROTOCOL, capabilities: { tools: {}, prompts: {} }, serverInfo, instructions: product.instructions });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return cached({ tools: product.tools.map(({ run, ...t }) => t) });
  if (method === 'prompts/list') return cached({ prompts: product.prompts.map(({ build, ...p }) => p) });
  if (method === 'tools/call') {
    const tool = product.tools.find((t) => t.name === params?.name);
    if (!tool) return json(fail(id, -32602, `Unknown tool: ${String(params?.name).slice(0, 60)}`));
    deps.onCall?.(tool.name);
    const args = params?.arguments;
    if (args != null && (typeof args !== 'object' || Array.isArray(args))) return ok(problem('arguments must be an object'));
    try {
      return ok(await tool.run(args ?? {}, deps));
    } catch {
      return ok(problem('The search failed. Try again in a moment.')); // no detail: it could carry a URL
    }
  }
  if (method === 'prompts/get') {
    const prompt = product.prompts.find((p) => p.name === params?.name);
    const args = params?.arguments ?? {};
    const missing = (prompt?.arguments ?? []).filter((a) => a.required && !(typeof args[a.name] === 'string' && args[a.name].trim()));
    if (!prompt || missing.length) return json(fail(id, -32602, `Unknown prompt or missing argument: ${String(params?.name).slice(0, 60)}`));
    return ok(prompt.build(args));
  }
  return json(fail(id, -32601, `Method not found: ${String(method).slice(0, 60)}`));
}

// gel:shared trace/trace.js 53c9375e
// Reports a Worker's problems to traces.flisk.si, without a key (flisk-sh/connectors ADR 0149). The Worker's wrangler.toml names the app:
//   [[services]] binding = "TRACES", service = "flisk-traces", entrypoint = "Intake", props = { app = "<this app>" }
//   [version_metadata] binding = "CF_VERSION_METADATA"      the commit, which the shared deploy puts on the version
// Use: export default { fetch: traced(handler, { routes: ['/api/check'] }) }. Where the app itself turns an error into a 500, call
// failed(request, error) first, so the row holds the real error and not only "500".
// A normal request sends nothing. A row never holds a full address, a body, a header, a name, an email or a prompt, and reporting never
// delays or breaks an answer. Without the binding, as on a developer's computer, nothing is sent.

const errors = new WeakMap(); // request -> the error the app caught itself

/** Keeps the error behind an answer the app makes itself. */
export function failed(request, error) {
  errors.set(request, error);
}

/** An error message without what a person may have typed: quoted text, addresses, emails, keys and ids. */
export function cleanMessage(text) {
  return String(text)
    .slice(0, 2000)
    .replaceAll(/"[^"]*("|$)/g, '[text]')
    .replaceAll(/\bBearer\s+\S+/gi, '[key]')
    .replaceAll(/\b[a-z]{2,12}:\/\/\S+/gi, '[address]')
    .replaceAll(/[^\s@]{1,64}@[^\s@]{1,255}/g, '[email]')
    .replaceAll(/\b(?:sk|rk|pk|key|gsk|xai|ghp|gho|ghs|github_pat)[-_][\w-]{6,}/gi, '[key]')
    .replaceAll(/\b(?=[\w-]*\d)[\w-]{20,}/g, '[id]')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** The first place in our own code: "save index.js:120:7". */
export function placeOf(error) {
  for (const line of String(error?.stack || '').split('\n')) {
    const at = /^\s*at (?:async )?(?:([\w$.<>]+) \()?([^()\s]+):(\d+):(\d+)\)?$/.exec(line);
    if (!at || /(?:^(?:node|cloudflare|bun):)|(?:node_modules)/.test(at[2])) continue;
    return `${at[1] ? `${at[1]} ` : ''}${at[2].slice(at[2].lastIndexOf('/') + 1)}:${at[3]}:${at[4]}`;
  }
  return undefined;
}

// Only the first part of the path, or a fixed path that the app listed: anything longer can hold a person's name.
const routeOf = (request, routes) => {
  const { pathname } = new URL(request.url);
  return routes.includes(pathname) ? pathname : `/${pathname.split('/')[1]}`.slice(0, 40);
};

/** The row for one answer, or null when nothing is wrong. */
export function problemOf({ route, status, ms, error, slowMs }) {
  if (error) {
    const name = /^\w{1,40}$/.test(error?.name) ? error.name : 'Error';
    return { route, kind: 'error', why: `${name}: ${cleanMessage(error?.message ?? error)}`, detail: placeOf(error), status, ms };
  }
  if (status === 429) return { route, kind: 'capped', why: 'a request was refused by a limit', status, ms };
  if (status >= 500) return { route, kind: 'error', why: `a request failed with ${status}`, status, ms };
  if (ms > slowMs) return { route, kind: 'slow', why: 'a request was slow', status, ms };
  return null;
}

/** Sends one row after the answer. */
export function sendTrace(env, ctx, event) {
  if (!event || !env?.TRACES) return;
  const tag = String(env.CF_VERSION_METADATA?.tag ?? '');
  const row = Object.fromEntries(Object.entries({ ...event, sha: /^[0-9a-f]{7,40}$/i.test(tag) ? tag : undefined }).filter(([, v]) => v !== undefined));
  const work = (async () => {
    const answer = await env.TRACES.report(row);
    if (answer?.ok === false) console.warn('[trace] not stored:', answer.error);
  })().catch((e) => console.warn('[trace] not sent:', e?.message));
  ctx?.waitUntil?.(work);
}

/**
 * Wraps a Worker's fetch. The answer, or the error it throws, is unchanged.
 * @param {(request: Request, env: any, ctx?: any) => Response | Promise<Response>} handler
 * @param {{ routes?: string[], slowMs?: number }} [options] routes: fixed paths to report in full; slowMs: a longer answer is slow
 */
export function traced(handler, { routes = [], slowMs = 15_000 } = {}) {
  return async (request, env, ctx) => {
    const started = Date.now();
    const tell = (status, error) => {
      try {
        sendTrace(env, ctx, problemOf({ route: routeOf(request, routes), status, ms: Date.now() - started, error, slowMs }));
      } catch (e) {
        console.warn('[trace]', e?.message);
      }
    };
    let answer;
    try {
      answer = await handler(request, env, ctx);
    } catch (error) {
      tell(500, error ?? new Error('unknown'));
      throw error;
    }
    tell(answer.status, answer.status >= 500 ? errors.get(request) : undefined);
    return answer;
  };
}

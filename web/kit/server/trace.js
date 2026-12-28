// gel:shared trace/trace.js 8fc2aee1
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

// Errors in the visitor's browser (flisk-sh/gel ADR 0098), off unless the app asks: traced(handler, { browser: true }) and, on its pages,
// <script src="/api/trace.js" defer></script>. A report is the error's type, a fixed sentence for its message, the script's file and line, and the first
// part of the page's path. Anyone can send one, so it is never of the kind 'error', which can end in a revert.
const BROWSER_PATH = '/api/trace', BROWSER_PER_MINUTE = 10, BROWSER_BYTES = 2000; // the cap leaves room for the server's own rows
// An error's message can hold what a person typed, quoted or not, also as a name in the browser's own sentence ("reading 'x'" of a computed
// key). So no part of a message is kept: it only picks one of these fixed sentences, or none, and the place in our script says the rest. The
// error's name is kept only when it is a standard one. The page does this before it sends, and the Worker does it again.
const KINDS = [
  ['is not a function', / is not a function$/],
  ['is not defined', / is not defined$/],
  ['is not a constructor', / is not a constructor$/],
  ['is not iterable', / is not iterable$/],
  ['read of a missing value', /^(?:Cannot read properties of (?:undefined|null)\b|can't access property |(?:undefined|null) is not an object\b)|^[\w$.]+ is (?:undefined|null)$/],
  ['write to a missing value', /^Cannot set properties of (?:undefined|null)\b/],
  ['used before it was set', /^Cannot access .* before initialization$/],
  ['too much recursion', /^(?:Maximum call stack size exceeded|too much recursion)$/],
  ['write to a constant', /^Assignment to constant variable\.$/],
  ['unexpected end of input', /^Unexpected end of (?:JSON )?input$/],
  ['request failed', /^(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.)$/],
];
const NAMES = ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'EvalError', 'URIError', 'AggregateError', 'AbortError', 'NotAllowedError', 'NotFoundError', 'SecurityError', 'QuotaExceededError', 'InvalidStateError', 'NetworkError', 'DataCloneError'];
const BROWSER_SCRIPT = `(()=>{let n=0;const kinds=[${KINDS.map(([label, pattern]) => `['${label}',${pattern}]`)}];const send=(e,file,line,col)=>{if(n++>=5)return;try{const m=String(e&&e.message||e).slice(0,300);const k=kinds.find((x)=>x[1].test(m));navigator.sendBeacon('/api/trace',JSON.stringify({name:e&&e.name,message:k?k[0]:'',file,line,col,page:location.pathname}))}catch{}};
addEventListener('error',(v)=>{if(v.filename&&v.filename.startsWith(location.origin))send(v.error||v.message,v.filename,v.lineno,v.colno)});
addEventListener('unhandledrejection',(v)=>{const r=v.reason;if(r&&r.stack&&r.stack.includes(location.origin))send(r)})})();`;
let minute = 0, inMinute = 0; // per isolate

/** The row for one report of a browser, or null when it is not one. */
export function browserProblem(text, { routes = [] } = {}) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (typeof d?.message !== 'string' || typeof d.page !== 'string') return null;
  const name = NAMES.includes(d.name) ? d.name : 'Error';
  const kind = KINDS.find(([label, pattern]) => d.message === label || pattern.test(d.message))?.[0];
  const file = String(d.file ?? '').split(/[?#]/)[0].split('/').pop();
  const at = /^[\w.-]{1,80}\.m?js$/.test(file) && Number.isInteger(d.line) && Number.isInteger(d.col) ? `${file}:${d.line}:${d.col}` : undefined;
  let route;
  try { route = routeOf({ url: new URL(d.page, 'https://page.invalid').href }, routes); } catch { return null; }
  return { route, kind: 'unexpected', why: kind ? `browser: ${name}: ${kind}` : `browser: ${name}`, detail: at };
}

/**
 * The browser's part alone, for an app that reports its server's problems itself: the answer for /api/trace(.js), else null.
 * @param {string[]} [routes] fixed paths to report in full
 */
export async function fromBrowser(request, env, ctx, routes = []) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === `${BROWSER_PATH}.js`) return new Response(BROWSER_SCRIPT, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } });
  if (request.method !== 'POST' || url.pathname !== BROWSER_PATH) return null;
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) [minute, inMinute] = [now, 0];
  if (request.headers.get('origin') === url.origin && /^[1-9]\d{0,3}$/.test(request.headers.get('content-length') ?? '') && Number(request.headers.get('content-length')) <= BROWSER_BYTES && ++inMinute <= BROWSER_PER_MINUTE) sendTrace(env, ctx, browserProblem((await request.text()).slice(0, BROWSER_BYTES), { routes }));
  return new Response(null, { status: 204 });
}

/**
 * Wraps a Worker's fetch. The answer, or the error it throws, is unchanged.
 * @param {(request: Request, env: any, ctx?: any) => Response | Promise<Response>} handler
 * @param {{ routes?: string[], slowMs?: number, browser?: boolean }} [options] routes: fixed paths to report in full; slowMs: a longer answer is slow;
 *   browser: also take the errors of the app's own pages
 */
export function traced(handler, { routes = [], slowMs = 15_000, browser = false } = {}) {
  return async (request, env, ctx) => {
    const own = browser ? await fromBrowser(request, env, ctx, routes) : null;
    if (own) return own;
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

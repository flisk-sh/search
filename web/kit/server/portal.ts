// The Worker side of every portal: sign-in with login.flisk.si (flisk-sh/connectors ADR 0126 and 0133), the session, and the
// checks before a portal's own API runs. The pages are static files, so this runs only for /api, /auth and /healthz.
import { fliskSession } from './flisk-session.js';
import { failed, traced } from './trace.js';
import { forgetWho, whoCookie } from './who.js';

/** Who a person is, and when they signed in (ms). An action in another service can ask for a fresh sign-in. */
export interface User { login: string; id: number; since: number }

export interface PortalEnv { PUBLIC_ORIGIN: string; LOGIN_ORIGIN: string; LOGIN_PUBLIC_KEY: string; SESSION_SECRET?: string }
export interface Ctx { waitUntil(work: Promise<unknown>): void }
/** What a test replaces: the clock, the network and the cache. */
export interface Deps { now?: number; fetch?: typeof fetch; cache?: Pick<Cache, 'match' | 'put'> }
export interface OpenCall<E> { req: Request; env: E; ctx: Ctx; url: URL; now: number; deps: Deps }
export interface ApiCall<E> extends OpenCall<E> { user: User }
type Answer = Promise<Response | null> | Response | null;
/** A portal's own API. `api` is called for signed-in people only, `open` for everyone. Both return null for a path they do not know. */
export type Api<E> = (call: ApiCall<E>) => Answer;
export type OpenApi<E> = (call: OpenCall<E>) => Answer;

export const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
};
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...HEADERS, ...headers } });
export const fail = (status: number, error: string, needs?: string) => json({ error, needs }, status);
const withHeaders = (res: Response) => {
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v);
  return res;
};

/** `routes` are the fixed paths that an error report names in full, such as /api/check. Any other is cut to its first part. */
export function createWorker<E extends PortalEnv>({ slug, api, open, routes = [], hasWhoCookie = false }: { slug: string; api?: Api<E>; open?: OpenApi<E>; routes?: string[]; hasWhoCookie?: boolean }) {
  const auth = fliskSession({ slug });

  async function handle(req: Request, env: E, ctx: Ctx = { waitUntil() {} }, deps: Deps = {}): Promise<Response> {
    const now = deps.now ?? Date.now();
    const url = new URL(req.url);
    const path = url.pathname;
    const reading = req.method === 'GET' || req.method === 'HEAD';

    if (path === '/healthz') return json({ ok: true });

    // With ?switch=1 GitHub shows its own account picker. The session changes only when that sign-in is complete.
    if (path === '/auth/start' && reading) return withHeaders(auth.start(req, env));
    if (path === '/auth/done' && reading) {
      const { user, next } = await auth.done(req, env, now);
      if (!user || !auth.ready(env)) return withHeaders(auth.failed(env, '/?signin=failed'));
      const done = withHeaders(await auth.finish(env, user, next, now));
      if (hasWhoCookie) done.headers.append('set-cookie', whoCookie(env, slug, user));
      return done;
    }

    // Everything that changes something must come from a page of this site.
    if (!reading && !auth.fromOurPages(req, env)) return fail(403, 'This request did not come from this site.');
    // /auth/logout is the old address: a page opened before the move still calls it.
    if ((path === '/auth/signout' || path === '/auth/logout') && req.method === 'POST') return signedOut(env);
    if (!path.startsWith('/api/')) return fail(404, 'Not found.');

    const call = { req, env, ctx, url, now, deps };
    const answer = await open?.(call);
    if (answer) return answer;

    const user = await auth.read(req, env, now);
    if (path === '/api/me' && reading) return json({ login: user?.login ?? null, id: user?.id ?? null });
    if (!user) {
      const res = fail(401, 'Sign in first.');
      // The page thinks somebody is signed in: it is told that nobody is.
      if (hasWhoCookie) res.headers.append('set-cookie', forgetWho(env, slug));
      return res;
    }
    // The page says which account it was opened with. A tab from before a switch must not show or change the new account's things.
    const opened = req.headers.get('x-flisk-account');
    if (opened !== String(user.id) && (opened || !reading)) {
      return fail(409, opened ? `You switched to ${user.login} in another tab. Reload this page to go on.` : 'This page is out of date. Reload it to go on.', 'reload');
    }
    return (await api?.({ ...call, user })) ?? fail(404, 'Not found.');
  }

  /** The answer that signs a person out, for a portal that deletes their data. */
  const signedOut = (env: E) => {
    const res = json({ ok: true }, 200, { 'set-cookie': auth.signOut(env) });
    if (hasWhoCookie) res.headers.append('set-cookie', forgetWho(env, slug));
    return res;
  };

  return {
    handle,
    signedOut,
    /** What is deployed. A problem also goes to traces.flisk.si, when wrangler.toml has the TRACES binding (flisk-sh/connectors ADR 0149). */
    fetch: traced(async (req: Request, env: E, ctx?: Ctx): Promise<Response> => {
      try {
        return await handle(req, env, ctx);
      } catch (e) {
        console.error('unhandled', e instanceof Error ? e.stack : e);
        failed(req, e);
        return fail(500, 'Something broke on our side. Try again.');
      }
    }, { routes: ['/api/me', '/auth/start', '/auth/done', '/auth/signout', '/auth/logout', ...routes], browser: true }) as (req: Request, env: E, ctx?: Ctx) => Promise<Response>,
  };
}

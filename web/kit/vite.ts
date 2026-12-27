// The Vite setup of every portal. `bun run dev` serves the pages and runs the real Worker code beside them. Sign-in is a local
// stand-in for login.flisk.si: it signs you in as "dev" with a key made for this run, on localhost only. Switch account goes to "dev-two".
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig, type Connect, type Plugin } from 'vite';
import type { PortalEnv } from './server/portal.ts';

const b64u = (b: ArrayBuffer | string) => Buffer.from(b as string).toString('base64url');
// The address of the stand-in for the Worker. No such site exists: the Worker always opens /start of an origin, and here that would be a
// page of the portal. So a redirect to it goes to /dev-login of this server.
const DEV_LOGIN = 'https://dev-login.invalid';
type Handle = (req: Request, env: never, ctx: { waitUntil(work: Promise<unknown>): void }) => Promise<Response>;

function worker(handle: Handle, extra: Record<string, unknown>, paths?: RegExp): Plugin {
  const use = async (middlewares: Connect.Server) => {
    const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
    const shared = { LOGIN_PUBLIC_KEY: b64u(await crypto.subtle.exportKey('raw', keys.publicKey) as ArrayBuffer), SESSION_SECRET: crypto.randomUUID(), ...extra };
    middlewares.use(async (req, res, next) => {
      const origin = `http://${req.headers.host}`;
      const url = new URL(req.url ?? '/', origin);
      let out: Response | null = null;
      if (url.pathname === '/dev-login/start') {
        const back = new URL(url.searchParams.get('return') ?? '/', origin);
        if (back.origin !== origin) { res.statusCode = 400; res.end(); return; }
        const isSecond = url.searchParams.get('prompt') === 'select_account';
        const payload = b64u(JSON.stringify({ aud: origin, login: isSecond ? 'dev-two' : 'dev', id: isSecond ? 2 : 1, exp: Date.now() / 1000 + 60 }));
        back.searchParams.set('flisk_token', `${payload}.${b64u(await crypto.subtle.sign('Ed25519', keys.privateKey, Buffer.from(payload)))}`);
        out = new Response(null, { status: 302, headers: { location: back.href } });
      } else if (/^\/(api|auth)\/|^\/healthz$/.test(url.pathname) || paths?.test(url.pathname)) {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const env = { ...shared, PUBLIC_ORIGIN: origin, LOGIN_ORIGIN: DEV_LOGIN } satisfies PortalEnv;
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        out = await handle(new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body }), env as never, { waitUntil() {} });
      }
      if (!out) { next(); return; }
      res.statusCode = out.status;
      out.headers.forEach((v, k) => { if (k !== 'set-cookie') res.setHeader(k, v.startsWith(`${DEV_LOGIN}/`) ? v.replace(DEV_LOGIN, '/dev-login') : v); });
      const cookies = out.headers.getSetCookie();
      if (cookies.length) res.setHeader('set-cookie', cookies);
      // In pieces, as they come: an answer can be a stream.
      if (out.body) for await (const piece of out.body as unknown as AsyncIterable<Uint8Array>) res.write(piece);
      res.end();
    });
  };
  return { name: 'portal-worker', configureServer: (s) => use(s.middlewares), configurePreviewServer: (s) => use(s.middlewares) };
}

/** `bun run preview` answers with the same security headers as the live site, so a page they block fails here first. */
function liveHeaders(): Plugin {
  return {
    name: 'portal-headers',
    configurePreviewServer(server) {
      const policy = /Content-Security-Policy: (.*)/.exec(readFileSync('public/_headers', 'utf8'))?.[1];
      server.middlewares.use((_req, res, next) => { if (policy) res.setHeader('content-security-policy', policy); next(); });
    },
  };
}

/** `paths`: what else the Worker answers, as in run_worker_first: /^\/i\// for pictures, for example. */
export const portalVite = ({ handle, env = {}, paths }: { handle: Handle; env?: Record<string, unknown>; paths?: RegExp }) => defineConfig({
  plugins: [react(), liveHeaders(), worker(handle, env, paths)],
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
});

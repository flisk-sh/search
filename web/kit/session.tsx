// Who is signed in. The Worker answers /api/me; nothing about the person is kept in the browser.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { readWho, type Person } from './who.ts';

export type { Person };
/** undefined: not known yet. null: signed out. */
type Who = Person | null | undefined;

const Session = createContext<{ who: Who; signOut: () => Promise<void>; switched: string; hasSignIn: boolean }>({ who: undefined, signOut: async () => {}, switched: '', hasSignIn: true });
const SWITCHED = 'portal:switched';
const SIGNED_OUT = 'portal:signed-out';

export const signInUrl = (next = location.pathname + location.search) => `/auth/start?next=${encodeURIComponent(next)}`;
export const switchUrl = '/auth/start?switch=1&next=%2F';

/** What went wrong, in words a person can read. `needs` names the way on, for example "signin". */
export class CallError extends Error {
  constructor(message: string, readonly status = 0, readonly needs?: string) { super(message); }
}
export const wordsOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

// The page says which account it was opened with, so an old tab cannot act for an account that was switched to later.
let openedAs: number | null = null;
let whoIsFromCookie = false;

/** One call to this portal's own API. It fails with a CallError. */
export async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  const headers: Record<string, string> = {};
  // A form with a file goes as it is; the browser says what it is.
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (init.body !== undefined && !isForm) headers['content-type'] = 'application/json';
  if (openedAs) headers['x-flisk-account'] = String(openedAs);
  try {
    res = await fetch(path, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : isForm ? init.body as FormData : JSON.stringify(init.body) });
  } catch {
    throw new CallError('No connection. Check your network and try again.');
  }
  const body = await res.json().catch(() => ({})) as T & { error?: string; needs?: string };
  // Only a read takes the screen away. A refused change says why where it was sent from, so nothing that was typed is lost.
  const isRead = (init.method ?? 'GET') === 'GET';
  if (body.needs === 'reload' && isRead) dispatchEvent(new CustomEvent(SWITCHED, { detail: body.error }));
  // The cookie can say that somebody is signed in when nobody is. A portal that asked /api/me knows, so its screen stays and shows the
  // error itself: a log that is being read does not make place for a sign-in page.
  if (res.status === 401 && isRead && whoIsFromCookie) dispatchEvent(new CustomEvent(SIGNED_OUT));
  if (!res.ok) throw new CallError(body.error || `The server answered ${res.status}.`, res.status, body.needs);
  return body;
}

/** `whoCookieOf`: the portal's slug, when who is signed in is read from its cookie and not asked (kit/server/who.js). */
export function SessionProvider({ hasSignIn = true, whoCookieOf, children }: { hasSignIn?: boolean; whoCookieOf?: string; children: ReactNode }) {
  // Set while the page is first drawn: a screen asks for its data before an effect of this component would run.
  const [who, setWho] = useState<Who>(() => {
    whoIsFromCookie = Boolean(whoCookieOf);
    if (!hasSignIn) return null;
    if (!whoCookieOf) return undefined;
    const me = readWho(globalThis.document?.cookie ?? '', whoCookieOf, globalThis.location?.protocol !== 'http:');
    openedAs = me?.id ?? null;
    return me;
  });
  const [switched, setSwitched] = useState('');
  useEffect(() => {
    const told = (e: Event) => setSwitched((e as CustomEvent<string>).detail);
    const out = () => setWho(null);
    addEventListener(SWITCHED, told);
    addEventListener(SIGNED_OUT, out);
    return () => { removeEventListener(SWITCHED, told); removeEventListener(SIGNED_OUT, out); };
  }, []);
  useEffect(() => {
    if (!hasSignIn || whoCookieOf) return;
    call<{ id: number | null; login: string | null }>('/api/me').then(
      (me) => { openedAs = me.id; setWho(me.id && me.login ? { id: me.id, login: me.login } : null); },
      () => setWho(null),
    );
  }, [hasSignIn, whoCookieOf]);
  const signOut = useCallback(async () => { await call('/auth/signout', { method: 'POST' }); location.assign('/'); }, []);
  const value = useMemo(() => ({ who, signOut, switched, hasSignIn }), [who, signOut, switched, hasSignIn]);
  return <Session value={value}>{children}</Session>;
}
export const useSession = () => useContext(Session);

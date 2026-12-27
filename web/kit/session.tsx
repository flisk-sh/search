// Who is signed in. The Worker answers /api/me; nothing about the person is kept in the browser.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface Person { id: number; login: string }
/** undefined: not known yet. null: signed out. */
type Who = Person | null | undefined;

const Session = createContext<{ who: Who; signOut: () => Promise<void>; switched: string; hasSignIn: boolean }>({ who: undefined, signOut: async () => {}, switched: '', hasSignIn: true });
const SWITCHED = 'portal:switched';

export const signInUrl = (next = location.pathname + location.search) => `/auth/start?next=${encodeURIComponent(next)}`;
export const switchUrl = '/auth/start?switch=1&next=%2F';

/** What went wrong, in words a person can read. `needs` names the way on, for example "signin". */
export class CallError extends Error {
  constructor(message: string, readonly status = 0, readonly needs?: string) { super(message); }
}
export const wordsOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

// The page says which account it was opened with, so an old tab cannot act for an account that was switched to later.
let openedAs: number | null = null;

/** One call to this portal's own API. It fails with a CallError. */
export async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (openedAs) headers['x-flisk-account'] = String(openedAs);
  try {
    res = await fetch(path, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  } catch {
    throw new CallError('No connection. Check your network and try again.');
  }
  const body = await res.json().catch(() => ({})) as T & { error?: string; needs?: string };
  if (body.needs === 'reload') dispatchEvent(new CustomEvent(SWITCHED, { detail: body.error }));
  if (!res.ok) throw new CallError(body.error || `The server answered ${res.status}.`, res.status, body.needs);
  return body;
}

export function SessionProvider({ hasSignIn = true, children }: { hasSignIn?: boolean; children: ReactNode }) {
  const [who, setWho] = useState<Who>(hasSignIn ? undefined : null);
  const [switched, setSwitched] = useState('');
  useEffect(() => {
    const told = (e: Event) => setSwitched((e as CustomEvent<string>).detail);
    addEventListener(SWITCHED, told);
    return () => removeEventListener(SWITCHED, told);
  }, []);
  useEffect(() => {
    if (!hasSignIn) return;
    call<{ id: number | null; login: string | null }>('/api/me').then(
      (me) => { openedAs = me.id; setWho(me.id && me.login ? { id: me.id, login: me.login } : null); },
      () => setWho(null),
    );
  }, [hasSignIn]);
  const signOut = useCallback(async () => { await call('/auth/logout', { method: 'POST' }); location.assign('/'); }, []);
  const value = useMemo(() => ({ who, signOut, switched, hasSignIn }), [who, signOut, switched, hasSignIn]);
  return <Session value={value}>{children}</Session>;
}
export const useSession = () => useContext(Session);

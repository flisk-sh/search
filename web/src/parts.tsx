// Small parts that several screens use.
import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { call, CallError, signInUrl, wordsOf } from '../kit/session.tsx';

/** Reads one address of the cabinet's API when the screen opens. '' reads nothing. */
export function useAsked<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!path) return;
    try { setData(await call<T>(path)); setError(''); } catch (e) { setError(wordsOf(e)); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}

/** Why a press did not work. */
export function Problem({ of }: { of: unknown }) {
  if (!of) return null;
  const isOut = of instanceof CallError && of.status === 401;
  return <Banner status="error" title={isOut ? 'Your sign-in ended' : wordsOf(of)} description={isOut ? 'Sign in again to go on.' : undefined} endContent={isOut ? <Button size="sm" label="Sign in" href={signInUrl()} /> : undefined} />;
}

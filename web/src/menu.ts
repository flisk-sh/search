// The menu says what each screen would answer: the pages in Search, the keys, the calls that are left today.
import { useEffect, useMemo, useState } from 'react';
import type { Live, MenuItem, Signal } from '../kit/config.ts';
import { useRoute } from '../kit/router.ts';
import { call, useSession } from '../kit/session.tsx';
import { siteName, type KeysAnswer, type Site, type SitesAnswer, type UseAnswer } from './api.ts';

export interface Known { sites?: Site[]; keys?: number; left?: number }
const SITES = '/console/sites';
const pathOf = (s: Site) => `${SITES}/${encodeURIComponent(s.id)}`;
const isOut = (s: Site) => s.state === 'unproven';
/** What a site says for itself, or nothing when its pages were not counted. */
const lineOf = (s: Site) => (isOut(s) ? 'Not proven yet' : s.pages ? `${s.pages.in} in Search` : undefined);

/** The answers next to the rows. Only what the cabinet's own API said: a call that failed leaves its row without words. */
export function signalsOf({ sites, keys, left }: Known): Record<string, Signal | undefined> {
  const pages = sites?.reduce((n, s) => n + (s.pages?.in ?? 0), 0) ?? 0;
  const open = sites?.filter(isOut).length ?? 0;
  return {
    [SITES]: open ? { text: `${open} to prove`, tone: 'bad' } : sites?.length ? { text: `${pages} in Search`, tone: pages ? 'good' : 'quiet' } : undefined,
    '/console/keys': keys ? { text: String(keys), tone: 'quiet' } : undefined,
    '/console/use': left === undefined ? undefined : { text: left ? `${left} left today` : 'None left today', tone: left ? 'quiet' : 'bad' },
  };
}

export function liveOf(rows: MenuItem[], known: Known, path: string): Live {
  const said = signalsOf(known);
  const { sites = [] } = known;
  const now = sites.find((s) => pathOf(s) === path);
  const open = sites.find(isOut);
  return {
    scope: sites.length ? {
      label: 'Your sites', placeholder: 'Choose a site', now: now && pathOf(now), all: { label: 'All sites', to: SITES },
      options: sites.map((s) => ({ label: siteName(s.address), to: pathOf(s), about: lineOf(s), status: isOut(s) ? { variant: 'warning', label: 'Not proven yet' } : { variant: 'success', label: 'Yours' } })),
    } : undefined,
    first: [{ title: 'Cabinet', isTitleHidden: true, items: rows.map((r) => ({ ...r, signal: r.to ? said[r.to] : undefined })) }],
    // On the page of the site itself the way to prove it is already open.
    alert: open && open !== now ? { title: `${siteName(open.address)} is not proven yet`, detail: 'We read its pages after you show that it is yours.', action: 'Show how', to: pathOf(open) } : undefined,
  };
}

const CHANGED = 'search:changed';
/** Something the menu counts is different now: a key, a site, a call. */
export const menuChanged = () => { dispatchEvent(new Event(CHANGED)); };

async function read(): Promise<Known> {
  const [sites, keys, use] = await Promise.allSettled([call<Partial<SitesAnswer>>('/api/console/sites'), call<Partial<KeysAnswer>>('/api/console/keys'), call<Partial<UseAnswer>>('/api/console/use')]);
  return {
    // The menu is on every screen, so an answer that is not whole must not take it away.
    sites: sites.status === 'fulfilled' ? sites.value.sites?.filter((s) => s.id && s.address) : undefined,
    keys: keys.status === 'fulfilled' ? keys.value.keys?.length : undefined,
    left: use.status === 'fulfilled' ? use.value.today?.left : undefined,
  };
}

export function useMenu(rows: MenuItem[]): Live {
  const { who } = useSession();
  const { path } = useRoute();
  const [known, setKnown] = useState<Known>({});
  const login = who?.login;
  useEffect(() => {
    if (!login) return;
    let isOn = true;
    const ask = () => { void read().then((k) => { if (isOn) setKnown(k); }); };
    ask();
    addEventListener(CHANGED, ask);
    return () => { isOn = false; removeEventListener(CHANGED, ask); };
  }, [login]);
  return useMemo(() => liveOf(rows, login ? known : {}, path), [rows, known, login, path]);
}

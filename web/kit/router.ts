// The browser's own history is enough for a portal. Astryx draws the links, so this only listens: a click on a link to one
// of our screens changes the address without loading the page again. New tab, copy and middle click keep working.
import { useSyncExternalStore } from 'react';

const CHANGED = 'portal:route';

export function go(to: string, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  dispatchEvent(new Event(CHANGED));
}

export function listenToLinks(isScreen: (path: string) => boolean) {
  const onClick = (e: MouseEvent) => {
    const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if ((link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || !isScreen(url.pathname) || (url.hash && url.pathname === location.pathname)) return;
    e.preventDefault();
    if (url.href !== location.href) go(url.pathname + url.search + url.hash);
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}

const subscribe = (tell: () => void) => {
  addEventListener('popstate', tell);
  addEventListener(CHANGED, tell);
  return () => { removeEventListener('popstate', tell); removeEventListener(CHANGED, tell); };
};

export function useRoute() {
  const here = useSyncExternalStore(subscribe, () => location.pathname + location.search);
  const url = new URL(here, location.origin);
  return { path: url.pathname, query: url.searchParams };
}

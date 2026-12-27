// The browser's own history is enough for a portal. Astryx draws the links, so this only listens: a click on a link to one
// of our screens changes the address without loading the page again. New tab, copy and middle click keep working.
import { useEffect, useSyncExternalStore } from 'react';

const CHANGED = 'portal:route';
// The question to ask before a page with something unsaved is left, and the address of that page.
let question = '';
let kept = '';

export function go(to: string, { replace = false } = {}) {
  if (question && !replace && new URL(to, location.href).pathname !== location.pathname) {
    if (!confirm(question)) return;
    question = '';
  }
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  if (question) kept = location.href;
  dispatchEvent(new Event(CHANGED));
}

/** Call before a step that is meant to leave, such as Delete or Sign out: it asks nothing. */
export const leaveNow = () => { question = ''; };

/** While `isUnsaved`, leaving the page asks first: a link, Back, closing the tab or another address. */
export function useLeaveGuard(isUnsaved: boolean, words = 'Leave this page? What you typed is not saved.') {
  useEffect(() => {
    if (!isUnsaved) return;
    question = words;
    kept = location.href;
    const onUnload = (e: BeforeUnloadEvent) => { if (question) e.preventDefault(); };
    // Capture: before the router reads the new address.
    const onBack = () => {
      if (!question || new URL(kept).pathname === location.pathname) return;
      if (confirm(question)) question = '';
      else history.pushState(null, '', kept);
    };
    addEventListener('beforeunload', onUnload);
    addEventListener('popstate', onBack, true);
    return () => { question = ''; removeEventListener('beforeunload', onUnload); removeEventListener('popstate', onBack, true); };
  }, [isUnsaved, words]);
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

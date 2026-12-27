// Where a person is: the portal, its colour and the picture of the open page. The frame knows it, and the pages read it.
import { createContext, useContext, useEffect } from 'react';
import type { CoverColor, MenuItem, MenuSection } from './config.ts';

export interface Here { name: string; color: CoverColor; /** By its file name in the Flisk family: 'ship'. */ picture?: string }
export const HereContext = createContext<Here>({ name: '', color: 'blue' });
export const useHere = () => useContext(HereContext);

/** The picture the menu shows for an address. A child without one has the picture of its parent. */
export function pictureAt(menu: MenuSection[], path: string): string | undefined {
  const find = (items: MenuItem[], above?: string): string | undefined => {
    for (const i of items) {
      const own = i.picture ?? above;
      const found = i.to === path ? own : find(i.items ?? [], own);
      if (found) return found;
    }
    return undefined;
  };
  return find(menu.flatMap((s) => s.items));
}

// The title in index.html says what the portal is, so the first page keeps it.
const homeTitle = typeof document === 'undefined' ? '' : document.title;

/** What the browser tab says. */
export function useTitle(title: string) {
  const { name } = useHere();
  useEffect(() => { document.title = location.pathname === '/' ? homeTitle : `${title} · ${name}`; }, [title, name]);
}

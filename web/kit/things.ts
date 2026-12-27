// A menu about one chosen thing: a project, a site, a shop (docs/adr/0005). The thing is in the address, so a link opens the right
// screen and choosing another one keeps the screen. This file has the addresses and the menu; ThingScreen.tsx has the pages.
import type { StatusDotVariant } from '@astryxdesign/core/StatusDot';
import type { IconType } from '@astryxdesign/core/Icon';
import type { Live, MenuItem } from './config.ts';

/** One screen of the chosen thing. `part` is the end of its address, '' for the first one: /p/42 and /p/42/deploy. */
export interface ThingScreen { part: string; label: string; icon: IconType; selectedIcon?: IconType; picture?: string }

export interface Things {
  screens: readonly ThingScreen[];
  path: (id: string, part?: string) => string;
  /** The chosen thing and its open screen, from an address. null on a page that is not about one thing. */
  read: (path: string) => { id: string; part: string } | null;
  menu: (id: string) => MenuItem[];
  /** The choice on top of the menu and the screens under it, for `useLive` of a portal. The screens are there for everyone, also signed out or with nothing chosen. */
  live: (all: readonly { id: string; name: string; about?: string; status?: { variant: StatusDotVariant; label: string } }[] | null, path: string, words: { label: string; placeholder: string }) => Pick<Live, 'scope' | 'first' | 'isLoading'>;
}

/** `base` is the first part of the address: "/p". */
export function defineThings({ base, screens }: { base: string; screens: readonly ThingScreen[] }): Things {
  if (!/^\/[a-z-]+$/.test(base)) throw new Error('base is one part of an address, such as "/p".');
  if (screens[0]?.part !== '' || new Set(screens.map((s) => s.part)).size !== screens.length) throw new Error("The first screen has part '', and every part is used once.");
  const path = (id: string, part = '') => `${base}/${encodeURIComponent(id)}${part && `/${part}`}`;
  const read = (address: string) => {
    const [first, id, part = '', ...rest] = address.split('/').filter(Boolean);
    if (`/${first}` !== base || !id || rest.length) return null;
    // An id that is not written as an address is nobody's.
    try { return { id: decodeURIComponent(id), part }; } catch { return null; }
  };
  const menu = (id: string) => screens.map(({ part, ...item }) => ({ ...item, to: path(id, part) }));
  // Nothing is chosen yet: the same screens at /deploy, where `Choose` of ThingScreen.tsx asks which one. The first screen is only about a thing.
  const unchosen = screens.filter((s) => s.part).map(({ part, ...item }) => ({ ...item, to: `/${part}` }));
  return {
    screens, path, read, menu,
    live(all, address, { label, placeholder }) {
      const open = read(address);
      const one = all?.find((t) => t.id === open?.id);
      // Until the list is read, the address is believed, so the menu does not jump.
      const id = one?.id ?? (all ? undefined : open?.id);
      const part = id === undefined ? screens.find((s) => s.part && `/${s.part}` === address.replace(/\/$/, ''))?.part : open?.part;
      return {
        isLoading: all === null,
        scope: all?.length ? { label, placeholder, now: one && path(one.id, part), options: all.map((t) => ({ label: t.name, to: path(t.id, part), about: t.about, status: t.status })) } : undefined,
        first: [{ title: label, isTitleHidden: id !== undefined, items: id === undefined ? unchosen : menu(id) }],
      };
    },
  };
}

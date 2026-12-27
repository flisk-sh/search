// What a portal says about itself. Everything else (the frame, the menu, search, sign-in, light and dark) is the kit.
import type { ComponentType, ReactNode } from 'react';
import type { IconType } from '@astryxdesign/core/Icon';
import type { StatusDotVariant } from '@astryxdesign/core/StatusDot';

export const COLORS = ['blue', 'cyan', 'green', 'orange', 'pink', 'purple', 'teal', 'yellow'] as const;
export type CoverColor = (typeof COLORS)[number];

export type Params = Record<string, string>;

export interface Screen {
  /** A path of this portal. ":id" matches one part: /projects/:id */
  path: string;
  title: string;
  page: ComponentType<{ params: Params }>;
  /** Other words that find this screen in search. */
  words?: string[];
  /** Left out of search, for example because it needs an id. */
  isHidden?: boolean;
  /** Shows the sign-in screen to visitors who are signed out. */
  needsSignIn?: boolean;
}

export interface MenuItem {
  label: string;
  /** Leave it out on an item that only opens its children. */
  to?: string;
  icon?: IconType;
  /** The filled icon, shown on the open page. */
  selectedIcon?: IconType;
  /** A color picture of the Flisk family in place of the icon, by its file name in https://flisk.si/assets/icons: "chat". Search keeps the icon. */
  picture?: string;
  /** A number that wants attention: 3 failed deploys. Not decoration. */
  count?: number;
  status?: { variant: StatusDotVariant; label: string };
  items?: MenuItem[];
}

export interface MenuSection {
  title: string;
  /** The first section usually needs no title on screen. It is still read out. */
  isTitleHidden?: boolean;
  items: MenuItem[];
}

/** One result in search, next to the screens. */
export interface Findable { id: string; label: string; group: string; to: string; icon: IconType; words?: string[]; about?: string }

/** A choice of one thing. `now` is the address of the chosen one, left out when none is. */
export interface Scope { label: string; placeholder: string; now?: string; options: { label: string; to: string }[] }

/** What a portal only knows while it runs: a person's own projects, for example. */
export interface Live {
  /** What the menu is about right now: one of a person's projects, for example. It sits on top of the menu, and choosing another one opens its address. */
  scope?: Scope;
  /** Sections before the fixed menu: the screens of the chosen thing. */
  first?: MenuSection[];
  /** Sections after the fixed menu. */
  menu?: MenuSection[];
  find?: Findable[];
  /** Rows in the account menu, after "Sign out". Shown to signed-in people. */
  account?: { label: string; icon: IconType; variant?: 'destructive'; onClick: () => void }[];
}

export interface PortalConfig {
  /** "Flisk Platform" */
  name: string;
  /** One word for storage and cookies: "platform". */
  slug: string;
  icon: IconType;
  /** The portal's own color picture of the Flisk family, shown next to its name in place of the icon: "ship". */
  picture?: string;
  /** The colour on top of every page. Each portal has its own, so a person sees at once where they are. Blue when left out. */
  color?: CoverColor;
  menu: MenuSection[];
  screens: Screen[];
  /** The one thing people come here to make. It gets the button on top of the menu. */
  create?: { label: string; to: string; needsSignIn?: boolean };
  /** The row under the menu: help, source, privacy. */
  links: { label: string; href: string; icon: IconType }[];
  /** For a portal where nobody signs in: no sign-in in the menu, and no page asks the Worker who is there. Otherwise every page view,
   *  also of a robot, is a Worker request (docs/adr/0004). Then leave /api and /auth out of run_worker_first too. */
  hasNoSignIn?: boolean;
  /** Goes around all screens, for state that they share. */
  around?: ComponentType<{ children: ReactNode }>;
  /** A hook. Keep what it returns stable with useMemo. */
  useLive?: () => Live;
}

/** Types the config where it is written, and refuses a menu item that leads nowhere. */
export function definePortal(config: PortalConfig): PortalConfig {
  const lost = menuPaths(config.menu).filter((to) => !findScreen(config.screens, to));
  if (lost.length) throw new Error(`These menu items have no screen: ${lost.join(', ')}`);
  return config;
}

export const menuPaths = (menu: MenuSection[]): string[] => {
  const walk = (items: MenuItem[]): string[] => items.flatMap((i) => [...(i.to ? [i.to] : []), ...walk(i.items ?? [])]);
  return menu.flatMap((s) => walk(s.items));
};

/** The params of a path when it fits the pattern; null when it does not. */
export function matchPath(pattern: string, path: string): Params | null {
  const want = pattern.split('/').filter(Boolean);
  const have = path.split('/').filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Params = {};
  for (const [i, part] of want.entries()) {
    const value = have[i] ?? '';
    if (!part.startsWith(':')) { if (part !== value) return null; continue; }
    try { params[part.slice(1)] = decodeURIComponent(value); } catch { return null; }
  }
  return params;
}

export function findScreen(screens: Screen[], path: string): { screen: Screen; params: Params } | null {
  // A fixed path wins over one with a parameter: /projects/new is not the project "new".
  for (const screen of [...screens].sort((a, b) => Number(a.path.includes(':')) - Number(b.path.includes(':')))) {
    const params = matchPath(screen.path, path);
    if (params) return { screen, params };
  }
  return null;
}

/** A color picture of the Flisk family, by its file name: 'ship'. */
export const pictureUrl = (name: string) => `https://flisk.si/assets/icons/${name}.svg`;

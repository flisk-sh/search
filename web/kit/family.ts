// The Flisk sites that the menu leads to. The list comes from the catalogue of flisk.si, through the header script that every
// portal loads (https://flisk.si/assets/bar.js, window.fliskFamily), so a new portal is one line there and every menu shows it
// without a new kit (docs/adr/0007, 0009). The list below is what a menu shows until the header has answered, and when it cannot.
import { useSyncExternalStore } from 'react';

export interface Site { name: string; href: string; picture: string; about: string }
export interface Family {
  /** The portals, in the switch under the portal's name. */
  portals: readonly Site[];
  /** More of Flisk, as pictures at the foot of the menu. */
  more: readonly Site[];
}

const site = (name: string, href: string, picture: string, about: string): Site => ({ name, href, picture, about });

export const FAMILY: Family = {
  portals: [
    site('Flisk', 'https://flisk.si/', 'flisk-cli', 'For everyone'),
    site('Flisk Business', 'https://business.flisk.si/', 'business', 'For people who sell something'),
    site('Flisk Platform', 'https://platform.flisk.si/', 'platform', 'For developers'),
    site('Grow', 'https://grow.flisk.si/', 'grow', 'Find your buyers'),
  ],
  more: [
    site('Chat', 'https://chat.flisk.si/', 'chat', 'Ask for anything'),
    site('Search', 'https://search.flisk.si/', 'search', 'The web and the map'),
    site('Maps', 'https://maps.flisk.si/', 'maps', 'Places and directions'),
    site('Studio', 'https://studio.flisk.si/', 'studio', 'Photos and PDFs'),
    site('See everything', 'https://flisk.si/everything/', 'flisk-tools', 'Every Flisk site'),
  ],
};

/** The header's list, when it is whole and only leads to https addresses. A broken part keeps the list above. */
export function readFamily(given: unknown): Family {
  const part = (list: unknown, or: readonly Site[]) => (Array.isArray(list) && list.length && list.every((s: Partial<Site> | null) => s && typeof s.name === 'string' && /^https:\/\//.test(s.href ?? '') && /^[a-z0-9-]+$/.test(s.picture ?? ''))
    ? (list as Site[]).map((s) => site(s.name, s.href, s.picture, typeof s.about === 'string' ? s.about : ''))
    : or);
  const { portals, more } = (given ?? {}) as Partial<Family>;
  return { portals: part(portals, FAMILY.portals), more: part(more, FAMILY.more) };
}

// The header runs on its own time, so it says when its list is there.
const listen = (changed: () => void) => { window.addEventListener('flisk:family', changed); return () => window.removeEventListener('flisk:family', changed); };
let seen: unknown;
let kept = FAMILY;
const now = () => {
  const given = (window as { fliskFamily?: unknown }).fliskFamily;
  if (given !== seen) { seen = given; kept = readFamily(given); }
  return kept;
};
export const useFamily = () => useSyncExternalStore(listen, now, () => FAMILY);

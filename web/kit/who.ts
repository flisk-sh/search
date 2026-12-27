// Reads what kit/server/who.js wrote: "<id>.<login>" and then any marks.
export interface Person { id: number; login: string; marks?: string[] }

/** Over https only the __Host- cookie counts: a page on another flisk.si address can write a plain one, but not that. */
export function readWho(cookies: string, slug: string, isSecure = true): Person | null {
  const value = new RegExp(`(?:^|;\\s*)${isSecure ? '__Host-' : ''}flisk_${slug}_who=([A-Za-z0-9.-]+)`).exec(cookies)?.[1];
  const [id, login, ...marks] = value?.split('.') ?? [];
  return login && /^[1-9]\d*$/.test(id ?? '') ? { id: Number(id), login, ...(marks.length ? { marks } : {}) } : null;
}

// The GitHub repositories to offer to a person, so that nobody types owner/repo from memory (docs/adr/0013).
// The browser asks GitHub itself and without a key: only what everybody can see is listed, and no new right is asked of anyone.
// GitHub allows 60 such calls an hour from one address, so a list is kept for 5 minutes in the tab.

export interface Repo { name: string; description: string; pushed: string }

const API = 'https://api.github.com';
const KEPT_MS = 5 * 60_000;
/** Organizations a person shows in public, besides their own account. */
const MAX_ORGS = 3;
const OWNER = /^[A-Za-z0-9-]{1,39}$/;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }
export interface Deps { fetch?: Fetch; store?: Store; now?: () => number }

const tabStore = (): Store | undefined => { try { return globalThis.sessionStorage; } catch { return undefined; } };

async function ask<T>(path: string, { fetch: get = (u, i) => fetch(u, i), store = tabStore(), now = Date.now }: Deps, read: (body: unknown) => T): Promise<T> {
  const key = `kit.github:${path.toLowerCase()}`;
  try {
    const kept = JSON.parse(store?.getItem(key) ?? 'null') as { at: number; value: T } | null;
    if (kept && now() - kept.at < KEPT_MS) return kept.value;
  } catch { /* a broken note is no note */ }
  const res = await get(`${API}${path}`, { headers: { accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const value = read(await res.json());
  try { store?.setItem(key, JSON.stringify({ at: now(), value })); } catch { /* storage is full or blocked: it is asked again */ }
  return value;
}

const listOf = (body: unknown) => (Array.isArray(body) ? body as Record<string, unknown>[] : []);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** The newest 100 repositories of one account or organization. Archived ones are left out. */
export function reposOf(owner: string, deps: Deps = {}): Promise<Repo[]> {
  if (!OWNER.test(owner)) return Promise.resolve([]);
  return ask(`/users/${owner}/repos?sort=pushed&per_page=100`, deps, (body) => listOf(body)
    .filter((r) => !r.archived && text(r.full_name))
    .map((r) => ({ name: text(r.full_name), description: text(r.description), pushed: text(r.pushed_at) })));
}

/** The person's own repositories and those of their public organizations, the last pushed first. A part that fails is left out. */
export async function myRepos(login: string, deps: Deps = {}): Promise<Repo[]> {
  const orgs = await ask(`/users/${login}/orgs`, deps, (body) => listOf(body).map((o) => text(o.login)).filter((o) => OWNER.test(o)).slice(0, MAX_ORGS)).catch(() => []);
  const lists = await Promise.allSettled([login, ...orgs].map((o) => reposOf(o, deps)));
  if (lists.every((l) => l.status === 'rejected')) throw new Error('GitHub did not answer');
  return lists.flatMap((l) => (l.status === 'fulfilled' ? l.value : [])).sort((a, b) => b.pushed.localeCompare(a.pushed));
}

/** What a person has typed so far, without the address of GitHub in front of it. */
export const typed = (query: string) => query.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/^git@github\.com:/i, '').toLowerCase();

/** The account named before a slash, such as "vercel" in "vercel/": its repositories are offered too. */
export function namedOwner(query: string): string {
  const at = /^([a-z0-9-]{1,39})\//.exec(typed(query));
  return at ? at[1]! : '';
}

/** Those that fit what is typed. A name that starts with it comes before one that only has it inside. */
export function matching(repos: Repo[], query: string, limit = 6): Repo[] {
  const q = typed(query);
  if (!q) return repos.slice(0, limit);
  const rank = (r: Repo) => {
    const full = r.name.toLowerCase();
    return full.startsWith(q) || full.split('/')[1]!.startsWith(q) ? 0 : full.includes(q) ? 1 : 2;
  };
  return repos.filter((r) => rank(r) < 2).sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

// What the cabinet's own API answers (../../src/cabinet.js), and small rules without a screen.
export interface Key { id: string; name: string; last4: string; createdAt: string; lastUsed: string | null }
export interface KeysAnswer { keys: Key[]; max: number }
export interface Today { day: string; calls: number; limit: number; left: number; resetsAt: string }
export interface UseAnswer { today: Today; days: { day: string; keyId: string; calls: number }[]; keys: Key[] }
export interface Found { title: string; url: string; publishedDate: string | null; highlights?: string[]; text?: string | null; source: string }
export interface SearchAnswer { requestId: string; results: Found[]; shownFor?: string; degraded?: boolean }
export interface Proof { kind: 'file' | 'meta' | 'dns'; address: string; value: string }
export interface Site { id: string; address: string; state: 'proven' | 'unproven'; addedAt: string; proof: Proof['kind'] | 'ship' | null; pages?: Record<PageState, number>; proofs?: Proof[] }
export interface SitesAnswer { sites: Site[]; max: number }
export type PageState = 'in' | 'waiting' | 'out';
export interface SitePage { url: string; title: string; state: PageState; reason: string | null; why: string | null; readAt: string | null }
export interface PagesAnswer { pages: SitePage[]; next: string | null }
export interface SeenPage extends SitePage { description: string; text: string; lang: string | null; publishedDate: string | null; nextReadAt: string | null }
export interface MapAnswer { sitemap: string | null; isFound: boolean }
export interface Question { query: string; numResults: number; contents?: { text?: boolean; highlights?: boolean } }

const ORIGIN = 'https://search.flisk.si';
/** The same question as code. In a shell, a quote inside single quotes has to be written '\''. */
export const curlOf = (q: Question) => `curl ${ORIGIN}/v1/search \\
  -H "Authorization: Bearer $SEARCH_KEY" \\
  -H "content-type: application/json" \\
  -d '${JSON.stringify(q).replaceAll("'", `'\\''`)}'`;
export const jsOf = (q: Question) => `const res = await fetch('${ORIGIN}/v1/search', {
  method: 'POST',
  headers: {
    authorization: \`Bearer \${process.env.SEARCH_KEY}\`,
    'content-type': 'application/json',
  },
  body: JSON.stringify(${JSON.stringify(q)}),
});
const { results } = await res.json();`;

const DAY = 86_400_000;
/** One row for each of the last `n` days, also for a day without calls. A day is counted in UTC. */
export function lastDays(days: UseAnswer['days'], today: string, n = 14) {
  const sums = new Map<string, number>();
  for (const d of days) sums.set(d.day, (sums.get(d.day) ?? 0) + d.calls);
  return Array.from({ length: n }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) - (n - 1 - i) * DAY).toISOString().slice(0, 10)).map((day) => ({ day, calls: sums.get(day) ?? 0 }));
}
/** Calls of the last 30 days for each key, most first. A removed key keeps its calls. */
export function byKey({ days, keys }: UseAnswer) {
  const sums = new Map<string, number>();
  for (const d of days) sums.set(d.keyId, (sums.get(d.keyId) ?? 0) + d.calls);
  const gone = [...sums].filter(([id]) => id !== 'console' && !keys.some((k) => k.id === id)).reduce((n, [, calls]) => n + calls, 0);
  return [
    ...keys.map((k) => ({ id: k.id, name: k.name, calls: sums.get(k.id) ?? 0 })),
    ...(sums.has('console') ? [{ id: 'console', name: 'Try it, here in the cabinet', calls: sums.get('console') ?? 0 }] : []),
    ...(gone ? [{ id: 'gone', name: 'Removed keys', calls: gone }] : []),
  ].sort((a, b) => b.calls - a.calls);
}
export const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dateOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
/** "03:00", when the counting starts again, on the clock of the person. */
export const hourOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "example.com/shop": an address of a site without the parts that say nothing. */
export const siteName = (address: string) => address.replace(/^https?:\/\//, '').replace(/\/$/, '');
/** What we know about one page, in one line. */
export function pageLine({ state, why, readAt }: Pick<SitePage, 'state' | 'why' | 'readAt'>) {
  if (state === 'waiting') return 'Waiting to be read';
  const when = readAt ? `Read ${dateOf(readAt)}` : 'Not read yet';
  return state === 'in' ? `In Search. ${when}` : `Not in Search: ${why ?? 'we could not read it'}. ${when}`;
}

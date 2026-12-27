// The Durable Object that fills the index (docs/adr/0008). It wakes, does one piece of work, and sets the next alarm: one page a second for all
// sites together, so never more for one site, and a limit for the day. It stores two rows: the day with the pages read on it, and
// when to ask Ship for its list of apps.
import { setOwnSites, step } from './pages.js';
import { checkOneProof } from './sites.js';
import { matchApps } from './ship-apps.js';

export const PAGES_A_DAY = 2000;
const BETWEEN = 1000;
const LONGEST_SLEEP = 6 * 3_600_000; // it looks again after this, whatever it thought was next
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export class Reader {
  constructor(state, env, deps = {}) {
    this.storage = state.storage;
    this.env = env;
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /** Any call makes it look at once if there is work. */
  async fetch() {
    await setOwnSites(this.env.DB, this.now());
    const soon = this.now() + BETWEEN;
    const next = await this.storage.getAlarm();
    if (next === null || next > soon) await this.storage.setAlarm(soon);
    return new Response(null, { status: 204 });
  }

  async alarm() {
    const now = this.now();
    let wake = now + 60_000; // when the database does not answer
    try {
      const get = (...args) => globalThis.fetch(...args);
      if (((await this.storage.get('apps')) ?? 0) <= now) await this.storage.put('apps', await matchApps(this.env, now, this.deps.fetch ?? get));
      const day = dayOf(now);
      const today = await this.storage.get('today');
      const read = today?.day === day ? today.read : 0;
      if (read >= PAGES_A_DAY) {
        wake = Date.parse(`${day}T00:00:00Z`) + 86_400_000 + BETWEEN;
      } else {
        const deps = { fetch: get, cache: globalThis.caches?.default, ...this.deps, memo: new Map() };
        const proof = await checkOneProof(this.env.DB, now, deps);
        const { did, next } = await step(this.env.DB, now, deps);
        if (did) await this.storage.put('today', { day, read: read + 1 });
        wake = Math.max(this.now() + BETWEEN, Math.min(next ?? Infinity, proof, now + LONGEST_SLEEP));
      }
    } catch (e) {
      console.error('reader', e instanceof Error ? e.stack : e);
    }
    // Somebody may have asked for an earlier one meanwhile.
    await this.storage.setAlarm(Math.min(wake, (await this.storage.getAlarm()) ?? Infinity));
  }
}

export const startReader = (namespace) => namespace.get(namespace.idFromName('reader')).fetch('https://reader/');

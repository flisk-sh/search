// The Durable Object that fills the index (docs/adr/0008). It wakes, does one piece of work, and sets the next alarm: one page a second for all
// sites together, so never more for one site, and a limit for the day. It stores three rows: the day with the pages read on it,
// the day with the pages that got numbers for search by meaning, and when to ask Ship for its list of apps.
import { readRules } from './gate.js';
import { setOwnSites, step } from './pages.js';
import { checkOneProof } from './sites.js';
import { matchApps } from './ship-apps.js';
import { addVectors } from './meaning.js';
import { sharedAI } from './share.js';

export const PAGES_A_DAY = 2000;
export const VECTORS_A_DAY = 300; // about 200 of the 500 neurons that Search has for a day, when every page is long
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
    await readRules(this.deps.fetch);
    await setOwnSites(this.env.DB, this.now());
    const soon = this.now() + BETWEEN;
    const next = await this.storage.getAlarm();
    if (next === null || next > soon) await this.storage.setAlarm(soon);
    return new Response(null, { status: 204 });
  }

  /** Numbers for pages that were read, when nothing waits to be read. Returns when there is more to do. */
  async #vectors(now) {
    const ai = this.deps.ai ?? sharedAI(this.env);
    if (!ai?.run) return Infinity;
    const day = dayOf(now);
    const kept = await this.storage.get('vectors');
    const made = kept?.day === day ? kept.made : 0;
    if (made >= VECTORS_A_DAY) return Infinity;
    try {
      const more = await addVectors(this.env.DB, ai);
      if (more) await this.storage.put('vectors', { day, made: made + more });
      return more ? now + BETWEEN : Infinity;
    } catch (e) {
      // The share of the day is used up, or the model is down. The next time it wakes it tries again.
      console.error('vectors', e instanceof Error ? e.message : e);
      return Infinity;
    }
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
        // After the last page it wakes once more, for the numbers.
        const vectors = did ? now + BETWEEN : await this.#vectors(now);
        wake = Math.max(this.now() + BETWEEN, Math.min(next ?? Infinity, proof, vectors, now + LONGEST_SLEEP));
      }
    } catch (e) {
      console.error('reader', e instanceof Error ? e.stack : e);
    }
    // Somebody may have asked for an earlier one meanwhile.
    await this.storage.setAlarm(Math.min(wake, (await this.storage.getAlarm()) ?? Infinity));
  }
}

export const startReader = (namespace) => namespace.get(namespace.idFromName('reader')).fetch('https://reader/');

import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const UA = 'PalestineWeatherWeb/1.0 (+https://palestine-weather.vercel.app)';

/**
 * Upstream fetch with two cache layers:
 *  - memory, for `ttl` seconds, so many visitors share one upstream request;
 *  - disk, kept indefinitely, served (marked stale) when the upstream fails.
 * Concurrent requests for the same key share a single in-flight fetch.
 */
export class Cache {
  /** `maxEntries` bounds the memory and the disk copies, so made-up places cannot fill either. */
  /**
   * `shared` (optional) is a store all server instances see, such as Vercel's Runtime Cache, with
   * `get(key)` and `set(key, value, {ttl})`: a fresh instance takes what another one already worked out.
   */
  constructor(dir, fetchImpl = fetch, maxEntries = 4000, shared = null) {
    this.maxEntries = maxEntries;
    this.shared = shared;
    this.dir = dir;
    this.fetch = fetchImpl;
    this.memory = new Map();
    this.inflight = new Map();
  }

  file(key) {
    return path.join(this.dir, key.replace(/[^A-Za-z0-9_.-]/g, '_') + '.json');
  }

  /**
   * @param {string} key cache key
   * @param {number} ttl seconds before refetching
   * @param {() => Promise<any>} load fetches and parses the upstream value
   * @returns {Promise<{data:any, fetchedAt:number, stale:boolean}>}
   */
  async get(key, ttl, load) {
    const hit = this.memory.get(key);
    if (hit && Date.now() - hit.fetchedAt < ttl * 1000) return { ...hit, stale: false };
    if (this.inflight.has(key)) return this.inflight.get(key);

    const p = (async () => {
      const remote = await this.sharedGet(key);
      if (remote && Date.now() - remote.fetchedAt < ttl * 1000) {
        this.remember(key, remote);
        this.inflight.delete(key);
        return { ...remote, stale: false };
      }
      try {
        const data = await load();
        const entry = { data, fetchedAt: Date.now() };
        this.remember(key, entry);
        this.sharedSet(key, entry, ttl);
        await mkdir(this.dir, { recursive: true });
        await writeFile(this.file(key), JSON.stringify(entry)).catch(() => {});
        return { ...entry, stale: false };
      } catch (err) {
        const old = hit ?? remote ?? (await readFile(this.file(key), 'utf8').then(JSON.parse).catch(() => null));
        if (old) return { ...old, stale: true };
        throw err;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  remember(key, entry) {
    this.memory.delete(key);
    this.memory.set(key, entry);
    // Over the bound: the oldest entry goes, from memory and from disk.
    while (this.memory.size > this.maxEntries) {
      const oldest = this.memory.keys().next().value;
      this.memory.delete(oldest);
      unlink(this.file(oldest)).catch(() => {});
    }
  }

  /** The shared copy, or null; a slow or failing shared store never holds a request up. */
  async sharedGet(key) {
    if (!this.shared) return null;
    try {
      const v = await Promise.race([this.shared.get(key), new Promise((r) => setTimeout(() => r(null), 800).unref?.())]);
      return v && typeof v.fetchedAt === 'number' ? v : null;
    } catch { return null; }
  }

  /** Kept well past its freshness, so it can stand in (marked stale) while the upstream is down. */
  sharedSet(key, entry, ttl) {
    if (!this.shared) return;
    try {
      if (JSON.stringify(entry).length > 1_900_000) return; // the store refuses items over 2 MB
      Promise.resolve(this.shared.set(key, entry, { ttl: Math.min(Math.max(ttl * 4, 86400), 30 * 86400) })).catch(() => {});
    } catch { /* not cacheable: fine */ }
  }

  async json(url, headers = {}) {
    // Nominatim's usage policy asks for an identifying User-Agent.
    const res = await this.fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return res.json();
  }

  async text(url) {
    const res = await this.fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return res.text();
  }
}

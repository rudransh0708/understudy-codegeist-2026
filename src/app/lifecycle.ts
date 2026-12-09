// Install and upgrade: bring the SQL schema up to date (D7), and clear the KVS records the
// Step 1 spike and the old per-call health log left behind (the spike tables are dropped by
// the v011/v012 migrations).
// Events: https://developer.atlassian.com/platform/forge/events-reference/life-cycle/
// KVS query by prefix: https://developer.atlassian.com/platform/forge/storage-reference/kvs-api-query/
import { kvs, WhereConditions } from '@forge/kvs';
import { ensureSchema } from '../storage/migrations';

/** Key prefixes of records nothing reads any more. */
export const STALE_PREFIXES = ['spike:', 'rovo:s7:'] as const;

/** The KVS calls cleanup needs, so it is tested without Forge. */
export interface KeyStore {
  keys(prefix: string, cursor?: string): Promise<{ keys: string[]; next?: string }>;
  delete(key: string): Promise<void>;
}

const forgeKeys: KeyStore = {
  async keys(prefix, cursor) {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const r = await q.getMany();
    return { keys: r.results.map((x) => x.key), next: r.nextCursor };
  },
  delete: (key) => kvs.delete(key),
};

/** Deletes every key under the stale prefixes; returns how many. Keys are listed first, so
 *  deleting never moves the cursor under us. */
export async function clearStaleKeys(store: KeyStore = forgeKeys): Promise<number> {
  let n = 0;
  for (const prefix of STALE_PREFIXES) {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.keys(prefix, cursor);
      keys.push(...page.keys);
      cursor = page.next;
    } while (cursor);
    for (const k of keys) await store.delete(k);
    n += keys.length;
  }
  return n;
}

export async function handler() {
  await ensureSchema(true);
  const cleared = await clearStaleKeys().catch((err: unknown) => {
    console.warn('Understudy: stale KVS cleanup failed', String(err));
    return 0;
  });
  if (cleared) console.log(`Understudy: cleared ${cleared} stale KVS records`);
}

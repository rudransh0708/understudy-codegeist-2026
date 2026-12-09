import { describe, expect, it } from 'vitest';
import { clearStaleKeys, type KeyStore } from '../src/app/lifecycle';

function memory(keys: string[], page = 2): KeyStore & { left: Set<string> } {
  const left = new Set(keys);
  return {
    left,
    async keys(prefix, cursor) {
      const all = [...left].filter((k) => k.startsWith(prefix)).sort();
      const start = Number(cursor ?? 0);
      const slice = all.slice(start, start + page);
      return { keys: slice, next: start + page < all.length ? String(start + page) : undefined };
    },
    async delete(key) {
      left.delete(key);
    },
  };
}

describe('install/upgrade cleanup', () => {
  it('deletes the spike records and the old health log, nothing else', async () => {
    const store = memory([
      'spike:heartbeat',
      'spike:lifecycle:1',
      'spike:s2:a',
      'rovo:s7:20261208',
      'sql:schema',
      'health:graph',
      'scan:state:acc:10000',
    ]);
    expect(await clearStaleKeys(store)).toBe(4);
    expect([...store.left].sort()).toEqual(['health:graph', 'scan:state:acc:10000', 'sql:schema']);
    expect(await clearStaleKeys(store)).toBe(0);
  });
});

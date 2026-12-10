// D17: personal data reporting. The weekly cycle (closed → erase, updated → refresh the name),
// the name rewrite inside stored JSON, and the SQL store's statements on mocked Forge storage.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import {
  isAccountId,
  personalDataCycle,
  REFRESHED_KEY,
  renameText,
  type PersonalDataStore,
  type StoredAccount,
} from '../src/app/personal-data';
import { MemoryKv } from './helpers/memory-kv';

// Guide test ids: https://developer.atlassian.com/cloud/jira/platform/user-privacy-developer-guide/
const ACTIVE = '5be24ad8b1653240376955d2';
const CLOSED = '5be24ba3f91c106033269289';
const RENAMED = '0000000000000000000000a1';

const sql = vi.hoisted(() => ({
  log: [] as { query: string; params: unknown[] }[],
  answer: ((): unknown[] => []) as (q: string, p: unknown[]) => unknown[],
}));
vi.mock('@forge/sql', () => ({
  sql: {
    prepare: (query: string) => ({
      bindParams: (...params: unknown[]) => ({
        execute: async () => {
          sql.log.push({ query, params });
          return { rows: sql.answer(query, params) };
        },
      }),
    }),
  },
}));
const kvsDeleted = vi.hoisted(() => [] as string[]);
vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: (p: string) => p },
  kvs: {
    delete: async (k: string) => void kvsDeleted.push(k),
    query: () => {
      let prefix = '';
      const q = {
        where: (_f: string, p: string) => ((prefix = p), q),
        limit: () => q,
        cursor: () => q,
        getMany: async () => ({
          results: [`scan:${CLOSED}:10001`, `vis:${CLOSED}:s1`]
            .filter((k) => k.startsWith(prefix))
            .map((key) => ({ key })),
        }),
      };
      return q;
    },
  },
}));
vi.mock('../src/storage/migrations', () => ({ ensureSchema: async () => undefined }));

class FakeStore implements PersonalDataStore {
  erased: string[] = [];
  renamed: [string, string, string][] = [];
  constructor(private readonly list: StoredAccount[]) {}
  accounts = async () => this.list;
  erase = async (id: string) => (this.erased.push(id), 1);
  rename = async (id: string, from: string, to: string) => (this.renamed.push([id, from, to]), 1);
}

const at = (iso: string) => () => new Date(iso);

describe('personal data reporting (D17)', () => {
  it('reports every stored account with the age of its data; closed → erased, updated → renamed', async () => {
    const store = new FakeStore([
      { accountId: ACTIVE, since: '2026-12-03T10:00:00.000Z', name: 'Priya' },
      { accountId: CLOSED, since: '2026-12-04T10:00:00.000Z', name: 'Lena' },
      { accountId: RENAMED, since: '2026-12-03T09:00:00.000Z', name: 'Sam' },
    ]);
    const kv = new MemoryKv();
    await kv.set(REFRESHED_KEY, {
      [ACTIVE]: '2026-12-05T00:00:00.000Z',
      [CLOSED]: '2026-12-01T00:00:00.000Z',
      gone: '2026-12-01T00:00:00.000Z',
    });
    const report = vi.fn(async () => [
      { accountId: CLOSED, status: 'closed' as const },
      { accountId: RENAMED, status: 'updated' as const },
    ]);
    const r = await personalDataCycle({
      store,
      report,
      displayName: async () => 'Sam Rivera',
      kv,
      now: at('2026-12-10T12:00:00.000Z'),
    });
    expect(report).toHaveBeenCalledWith([
      // Refreshed after it was stored: the refresh is its age.
      { accountId: ACTIVE, updatedAt: '2026-12-05T00:00:00.000Z' },
      // A refresh older than the stored copy doesn't count.
      { accountId: CLOSED, updatedAt: '2026-12-04T10:00:00.000Z' },
      { accountId: RENAMED, updatedAt: '2026-12-03T09:00:00.000Z' },
    ]);
    expect(store.erased).toEqual([CLOSED]);
    expect(store.renamed).toEqual([[RENAMED, 'Sam', 'Sam Rivera']]);
    expect(r).toEqual({ reported: 3, closed: 1, updated: 1, unresolved: 0 });
    // The closed account and ids no longer stored leave the record.
    expect(await kv.get(REFRESHED_KEY)).toEqual({
      [ACTIVE]: '2026-12-05T00:00:00.000Z',
      [RENAMED]: '2026-12-10T12:00:00.000Z',
    });
  });

  it('nothing stored: no report call; an unreadable new name is retried next week', async () => {
    const report = vi.fn(async () => []);
    const kv = new MemoryKv();
    const empty = await personalDataCycle({
      store: new FakeStore([]),
      report,
      displayName: async () => null,
      kv,
      now: at('2026-12-10T00:00:00Z'),
    });
    expect(report).not.toHaveBeenCalled();
    expect(empty.reported).toBe(0);

    const store = new FakeStore([
      { accountId: RENAMED, since: '2026-12-03T00:00:00Z', name: 'Sam' },
    ]);
    const r = await personalDataCycle({
      store,
      report: async () => [{ accountId: RENAMED, status: 'updated' }],
      displayName: async () => {
        throw new Error('404');
      },
      kv,
      now: at('2026-12-10T00:00:00Z'),
    });
    expect(r.unresolved).toBe(1);
    expect(store.renamed).toEqual([]);
    expect(await kv.get(REFRESHED_KEY)).toEqual({});
  });

  it('only real account ids are reported: never "unknown" or the sample’s people', () => {
    expect([ACTIVE, CLOSED, RENAMED].every(isAccountId)).toBe(true);
    for (const id of ['unknown', 'sample', 'nw:person:priya', '', 'a%b', 'x'.repeat(129)])
      expect(isAccountId(id)).toBe(false);
  });

  it('renames whole words inside stored JSON, and keeps it valid JSON', () => {
    const body = JSON.stringify({
      reason: 'Known only by Sam; Samira reviewed it. (Sam)',
      knowers: [{ id: RENAMED, name: 'Sam' }],
    });
    const out = renameText(body, 'Sam', 'Sam "S" $& Rivera');
    const parsed = JSON.parse(out) as { reason: string; knowers: { name: string }[] };
    expect(parsed.reason).toBe(
      'Known only by Sam "S" $& Rivera; Samira reviewed it. (Sam "S" $& Rivera)',
    );
    expect(parsed.knowers[0]?.name).toBe('Sam "S" $& Rivera');
    expect(renameText(body, 'Nobody', 'X')).toBe(body);
  });

  it('the weekly trigger is declared and points at the privacy handler', () => {
    const m = parse(readFileSync('manifest.yml', 'utf8')) as {
      modules: {
        scheduledTrigger: { key: string; function: string; interval: string }[];
        function: { key: string; handler: string }[];
      };
    };
    const t = m.modules.scheduledTrigger.find((x) => x.key === 'understudy-personal-data');
    expect(t?.interval).toBe('week');
    expect(m.modules.function.find((f) => f.key === t?.function)?.handler).toBe(
      'app/privacy.handler',
    );
  });
});

describe('SqlPersonalDataStore (D17, mocked Forge storage)', () => {
  it('lists accounts from scans, consents and plans with their oldest time and a name', async () => {
    const { SqlPersonalDataStore } = await import('../src/storage/personal-data-store');
    sql.log = [];
    sql.answer = (q) => {
      if (q.startsWith('SELECT scan_id, created_at'))
        return [{ scan_id: 's1', created_at: '2026-12-03T10:00:00Z' }];
      if (q.startsWith('SELECT body FROM scan_discovery'))
        return [
          {
            body: JSON.stringify({
              people: [
                { id: ACTIVE, name: 'Priya', accountType: 'atlassian' },
                { id: 'bot-1', name: 'Automation', accountType: 'app' },
              ],
            }),
          },
        ];
      if (q.startsWith('SELECT viewer, fetched_at'))
        return [{ viewer: RENAMED, fetched_at: '2026-12-04T00:00:00Z' }];
      if (q.startsWith('SELECT body FROM consents'))
        return [
          {
            body: JSON.stringify({
              personId: ACTIVE,
              requestedBy: RENAMED,
              requestedAt: '2026-12-02T00:00:00Z',
              at: '2026-12-05T00:00:00Z',
            }),
          },
        ];
      if (q.startsWith('SELECT body FROM handover_plans'))
        return [
          {
            body: JSON.stringify({
              backupAccountId: CLOSED,
              backupName: 'Lena',
              requestedBy: 'unknown',
              createdAt: '2026-12-06T00:00:00Z',
            }),
          },
        ];
      return [];
    };
    const accounts = await new SqlPersonalDataStore().accounts();
    expect(accounts.sort((a, b) => a.accountId.localeCompare(b.accountId))).toEqual(
      [
        { accountId: ACTIVE, since: '2026-12-02T00:00:00.000Z', name: 'Priya' },
        { accountId: CLOSED, since: '2026-12-06T00:00:00.000Z', name: 'Lena' },
        { accountId: RENAMED, since: '2026-12-02T00:00:00.000Z', name: null },
      ].sort((a, b) => a.accountId.localeCompare(b.accountId)),
    );
  });

  it('erases whole reports that name a closed account, its records and its own caches', async () => {
    const { SqlPersonalDataStore } = await import('../src/storage/personal-data-store');
    sql.log = [];
    kvsDeleted.length = 0;
    sql.answer = (q) =>
      q.startsWith('SELECT viewer, project_id, scan_id')
        ? [{ viewer: ACTIVE, project_id: '10001', scan_id: 's1' }]
        : [];
    await new SqlPersonalDataStore().erase(CLOSED);
    const deletes = sql.log.filter((x) => x.query.startsWith('DELETE')).map((x) => x.query);
    for (const table of [
      'scan_items',
      'scan_reports',
      'scan_rows',
      'scan_discovery',
      'consents',
      'consent_events',
      'handover_plans',
      'briefs',
    ])
      expect(deletes.some((q) => q.startsWith(`DELETE FROM ${table} `))).toBe(true);
    expect(kvsDeleted).toEqual([
      `scan:${ACTIVE}:10001`,
      `scan:${CLOSED}:10001`,
      `vis:${CLOSED}:s1`,
    ]);
    // Never a wildcard-only pattern: every LIKE names the account.
    for (const x of sql.log)
      for (const p of x.params)
        if (typeof p === 'string' && p.includes('%')) expect(p).toContain(CLOSED);
  });

  it('a name change rewrites the stored copies in place', async () => {
    const { SqlPersonalDataStore } = await import('../src/storage/personal-data-store');
    sql.log = [];
    sql.answer = (q) => {
      if (q.startsWith('SELECT viewer, project_id, scan_id'))
        return [{ viewer: ACTIVE, project_id: '10001', scan_id: 's1' }];
      if (q.startsWith('SELECT body FROM scan_reports'))
        return [{ body: JSON.stringify({ critical: { sentence: 'Known only by Sam' } }) }];
      if (q.startsWith('SELECT id, body FROM handover_plans'))
        return [
          { id: 'p1', body: JSON.stringify({ backupAccountId: RENAMED, backupName: 'Sam' }) },
        ];
      return [];
    };
    const n = await new SqlPersonalDataStore().rename(RENAMED, 'Sam', 'Sam Rivera');
    expect(n).toBe(2);
    const updates = sql.log.filter((x) => x.query.startsWith('UPDATE'));
    expect(updates.map((u) => u.params[0])).toEqual([
      JSON.stringify({ critical: { sentence: 'Known only by Sam Rivera' } }),
      JSON.stringify({ backupAccountId: RENAMED, backupName: 'Sam Rivera' }),
    ]);
  });
});

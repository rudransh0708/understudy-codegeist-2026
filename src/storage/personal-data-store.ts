// D17: where Understudy stores account ids, for the weekly personal data report, erasure of a
// closed account, and refreshing a changed display name. Account ids are opaque strings of
// letters, digits, ':' and '-' (no '%' or '_'), so `LIKE '%<id>%'` on a JSON body finds exactly
// the rows that name the account.
// SQL: https://developer.atlassian.com/platform/forge/storage-reference/sql-api/
// KVS query by prefix: https://developer.atlassian.com/platform/forge/storage-reference/kvs-api-query/
import { kvs, WhereConditions } from '@forge/kvs';
import { sql } from '@forge/sql';
import type { Discovery } from '../engine/ports';
import type { ConsentRecord, Plan } from '../app/handover';
import {
  isAccountId,
  renameText,
  type PersonalDataStore,
  type StoredAccount,
} from '../app/personal-data';
import { ensureSchema } from './migrations';

const iso = (t: unknown) => {
  const d = new Date(typeof t === 'string' || typeof t === 'number' ? t : String(t));
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
};

async function rows<T>(query: string, ...params: (string | number)[]): Promise<T[]> {
  const r = await sql
    .prepare<T>(query)
    .bindParams(...params)
    .execute();
  // A SELECT always returns rows (UpdateQueryResponse is for writes).
  return r.rows as T[];
}

async function run(query: string, ...params: (string | number)[]): Promise<void> {
  await sql
    .prepare(query)
    .bindParams(...params)
    .execute();
}

/** KVS keys that hold one viewer's own caches: scan state, visibility, goals (D1, D13, D14). */
const viewerPrefixes = (id: string) => [`scan:${id}:`, `vis:${id}:`, `goals:${id}:`];

async function keysWithPrefix(prefix: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((x) => x.key));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

interface ReportKey {
  viewer: string;
  project_id: string;
  scan_id: string;
}

export class SqlPersonalDataStore implements PersonalDataStore {
  async accounts(): Promise<StoredAccount[]> {
    await ensureSchema();
    const seen = new Map<string, StoredAccount>();
    const add = (id: unknown, at: string, name: string | null = null) => {
      if (!isAccountId(id)) return;
      const cur = seen.get(id);
      seen.set(id, {
        accountId: id,
        since: cur && cur.since < at ? cur.since : at,
        name: cur?.name ?? name,
      });
    };
    // Scanned people (with names), one discovery at a time: bodies can be large.
    for (const s of await rows<{ scan_id: string; created_at: unknown }>(
      'SELECT scan_id, created_at FROM scan_discovery',
    )) {
      const [b] = await rows<{ body: string }>(
        'SELECT body FROM scan_discovery WHERE scan_id = ?',
        s.scan_id,
      );
      const d = b ? (JSON.parse(b.body) as Discovery) : null;
      for (const p of d?.people ?? [])
        if (p.accountType === 'atlassian') add(p.id, iso(s.created_at), p.name);
    }
    for (const r of await rows<{ viewer: string; fetched_at: string }>(
      'SELECT viewer, fetched_at FROM scan_reports WHERE sample = FALSE',
    ))
      add(r.viewer, iso(r.fetched_at));
    for (const r of await rows<{ body: string }>('SELECT body FROM consents')) {
      const c = JSON.parse(r.body) as ConsentRecord;
      add(c.personId, iso(c.requestedAt ?? c.at));
      add(c.requestedBy, iso(c.requestedAt ?? c.at));
    }
    for (const r of await rows<{ person_id: string; actor: string; at: string }>(
      'SELECT person_id, actor, at FROM consent_events',
    )) {
      add(r.person_id, iso(r.at));
      add(r.actor, iso(r.at));
    }
    for (const r of await rows<{ body: string }>('SELECT body FROM handover_plans')) {
      const p = JSON.parse(r.body) as Plan;
      add(p.backupAccountId, iso(p.createdAt), p.backupName);
      add(p.requestedBy, iso(p.createdAt));
    }
    return [...seen.values()];
  }

  /** Stored reports that name the account, as viewer, in the report, or in its scan's data. */
  private async reportsNaming(id: string): Promise<ReportKey[]> {
    const like = `%${id}%`;
    const keys = await rows<ReportKey>(
      'SELECT viewer, project_id, scan_id FROM scan_reports WHERE viewer = ? OR body LIKE ? ' +
        'OR scan_id IN (SELECT scan_id FROM scan_discovery WHERE body LIKE ?) ' +
        'OR (viewer, project_id) IN (SELECT viewer, project_id FROM scan_items WHERE body LIKE ?)',
      id,
      like,
      like,
      like,
    );
    return keys;
  }

  async erase(id: string): Promise<number> {
    if (!isAccountId(id)) return 0;
    await ensureSchema();
    const like = `%${id}%`;
    let n = 0;
    // Whole reports go (summary, ranked rows, their scan's data, the scan state): a report
    // with a hole in it would be wrong. The next scan rebuilds it without the account.
    for (const k of await this.reportsNaming(id)) {
      await run(
        'DELETE FROM scan_items WHERE viewer = ? AND project_id = ?',
        k.viewer,
        k.project_id,
      );
      await run(
        'DELETE FROM scan_reports WHERE viewer = ? AND project_id = ?',
        k.viewer,
        k.project_id,
      );
      await run('DELETE FROM scan_rows WHERE scan_id = ?', k.scan_id);
      await run('DELETE FROM scan_discovery WHERE scan_id = ?', k.scan_id);
      await kvs.delete(`scan:${k.viewer}:${k.project_id}`);
      n++;
    }
    // Scans still running, and every record of the account's answers, plans and briefs.
    for (const q of [
      ['DELETE FROM scan_discovery WHERE body LIKE ?', like],
      ['DELETE FROM scan_rows WHERE body LIKE ?', like],
      ['DELETE FROM consents WHERE person_id = ? OR body LIKE ?', id, like],
      ['DELETE FROM consent_events WHERE person_id = ? OR actor = ?', id, id],
      ['DELETE FROM handover_plans WHERE body LIKE ?', like],
      ['DELETE FROM briefs WHERE body LIKE ?', like],
    ] as const) {
      const [query, ...params] = q;
      await run(query, ...params);
      n++;
    }
    for (const prefix of viewerPrefixes(id))
      for (const key of await keysWithPrefix(prefix)) {
        await kvs.delete(key);
        n++;
      }
    return n;
  }

  async rename(id: string, oldName: string, newName: string): Promise<number> {
    if (!isAccountId(id) || !oldName || oldName === newName) return 0;
    await ensureSchema();
    const like = `%${id}%`;
    const oldLike = `%${oldName}%`;
    let n = 0;
    const rewrite = async (
      select: string,
      params: (string | number)[],
      update: (body: string, row: Record<string, string>) => Promise<void>,
    ) => {
      for (const r of await rows<Record<string, string> & { body: string }>(select, ...params)) {
        const body = renameText(r.body, oldName, newName);
        if (body !== r.body) {
          await update(body, r);
          n++;
        }
      }
    };
    // The account's reports: the name also sits in sentences ("known only by …").
    for (const k of await this.reportsNaming(id)) {
      await rewrite(
        'SELECT body FROM scan_reports WHERE viewer = ? AND project_id = ?',
        [k.viewer, k.project_id],
        (body) =>
          run(
            'UPDATE scan_reports SET body = ? WHERE viewer = ? AND project_id = ?',
            body,
            k.viewer,
            k.project_id,
          ),
      );
      await rewrite(
        'SELECT unit_id, body FROM scan_items WHERE viewer = ? AND project_id = ? AND body LIKE ?',
        [k.viewer, k.project_id, oldLike],
        (body, r) =>
          run(
            'UPDATE scan_items SET body = ? WHERE viewer = ? AND project_id = ? AND unit_id = ?',
            body,
            k.viewer,
            k.project_id,
            r.unit_id ?? '',
          ),
      );
      await rewrite('SELECT body FROM scan_discovery WHERE scan_id = ?', [k.scan_id], (body) =>
        run('UPDATE scan_discovery SET body = ? WHERE scan_id = ?', body, k.scan_id),
      );
      await rewrite(
        'SELECT target_id, body FROM scan_rows WHERE scan_id = ? AND body LIKE ?',
        [k.scan_id, oldLike],
        (body, r) =>
          run(
            'UPDATE scan_rows SET body = ? WHERE scan_id = ? AND target_id = ?',
            body,
            k.scan_id,
            r.target_id ?? '',
          ),
      );
      await rewrite(
        'SELECT id, body FROM briefs WHERE project_id = ? AND body LIKE ?',
        [k.project_id, oldLike],
        (body, r) => run('UPDATE briefs SET body = ? WHERE id = ?', body, r.id ?? ''),
      );
    }
    await rewrite(
      'SELECT project_id, unit_id, person_id, body FROM consents WHERE body LIKE ?',
      [like],
      (body, r) =>
        run(
          'UPDATE consents SET body = ? WHERE project_id = ? AND unit_id = ? AND person_id = ?',
          body,
          r.project_id ?? '',
          r.unit_id ?? '',
          r.person_id ?? '',
        ),
    );
    await rewrite('SELECT id, body FROM handover_plans WHERE body LIKE ?', [like], (body, r) =>
      run('UPDATE handover_plans SET body = ? WHERE id = ?', body, r.id ?? ''),
    );
    return n;
  }
}

// S8 evidence: the spike's handover plans, for the spike page's "Check spike plans" button. The
// Rovo actions themselves moved to src/actions/rovo.ts in Step 3.
import { sql } from '@forge/sql';
import { idTail } from './handover';
import { ensureSchema } from '../storage/migrations';

export async function listSpikePlans() {
  await ensureSchema();
  const r = await sql
    .prepare<{ id: string; issue_key: string; created_at: string }>(
      'SELECT id, issue_key, created_at FROM spike_plans ORDER BY created_at DESC LIMIT 20',
    )
    .execute();
  // The key holds a full account id; show only its tail.
  return r.rows.map((row) => {
    const [issue, account, date] = row.id.split('|');
    return {
      id: `${issue}|${idTail(account)}|${date}`,
      issueKey: row.issue_key,
      createdAt: row.created_at,
    };
  });
}

// Consent, plan and brief stores on Forge SQL (D5). Each row keeps its record as JSON in `body`,
// with the columns we filter on beside it.
// https://developer.atlassian.com/platform/forge/storage-reference/sql-api/
import { sql } from '@forge/sql';
import { randomUUID } from 'node:crypto';
import type { JiraArtifact } from '../app/jira-artifact';
import type {
  BriefStore,
  ConsentRecord,
  ConsentStore,
  Plan,
  PlanStore,
  StoredBrief,
} from '../app/handover';
import { ensureSchema } from './migrations';

const bodies = <T>(rows: { body: string }[]) => rows.map((r) => JSON.parse(r.body) as T);

export class SqlConsentStore implements ConsentStore {
  async forProject(projectId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>('SELECT body FROM consents WHERE project_id = ?')
      .bindParams(projectId)
      .execute();
    return bodies<ConsentRecord>(r.rows);
  }

  async forPerson(personId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>('SELECT body FROM consents WHERE person_id = ?')
      .bindParams(personId)
      .execute();
    return bodies<ConsentRecord>(r.rows);
  }

  async put(c: ConsentRecord, actor: string) {
    await ensureSchema();
    await sql
      .prepare(
        'INSERT INTO consents (project_id, unit_id, person_id, body, state, updated_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE body = VALUES(body), ' +
          'state = VALUES(state), updated_at = VALUES(updated_at)',
      )
      .bindParams(c.projectId, c.unitId, c.personId, JSON.stringify(c), c.state, c.at)
      .execute();
    await sql
      .prepare(
        'INSERT INTO consent_events (id, project_id, unit_id, person_id, state, actor, at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bindParams(randomUUID(), c.projectId, c.unitId, c.personId, c.state, actor, c.at)
      .execute();
  }
}

export class SqlPlanStore implements PlanStore {
  async find(id: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>('SELECT body FROM handover_plans WHERE id = ?')
      .bindParams(id)
      .execute();
    return bodies<Plan>(r.rows)[0] ?? null;
  }

  /** Plain INSERT, never REPLACE or upsert: a duplicate key fails (D5). */
  async insert(p: Plan) {
    await ensureSchema();
    await sql
      .prepare(
        'INSERT INTO handover_plans (id, project_id, unit_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bindParams(p.id, p.projectId, p.unitId, JSON.stringify(p), p.createdAt)
      .execute();
  }

  async forUnit(projectId: string, unitId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>(
        'SELECT body FROM handover_plans WHERE project_id = ? AND unit_id = ? ORDER BY created_at DESC',
      )
      .bindParams(projectId, unitId)
      .execute();
    return bodies<Plan>(r.rows);
  }

  async forProject(projectId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>(
        'SELECT body FROM handover_plans WHERE project_id = ? ORDER BY created_at DESC',
      )
      .bindParams(projectId)
      .execute();
    return bodies<Plan>(r.rows);
  }
  /** UPDATE of the row's body only: the key, project and unit never change (D5). */
  async setJira(id: string, jira: JiraArtifact) {
    const plan = await this.find(id);
    if (!plan) throw new Error(`No handover plan ${id}`);
    await sql
      .prepare('UPDATE handover_plans SET body = ? WHERE id = ?')
      .bindParams(JSON.stringify({ ...plan, jira }), id)
      .execute();
  }
}

export class SqlBriefStore implements BriefStore {
  async latest(projectId: string, unitId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>(
        'SELECT body FROM briefs WHERE project_id = ? AND unit_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .bindParams(projectId, unitId)
      .execute();
    return bodies<StoredBrief>(r.rows)[0] ?? null;
  }

  async byHash(projectId: string, unitId: string, hash: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>(
        'SELECT body FROM briefs WHERE project_id = ? AND unit_id = ? AND sources_hash = ?',
      )
      .bindParams(projectId, unitId, hash)
      .execute();
    return bodies<StoredBrief>(r.rows)[0] ?? null;
  }

  async put(b: StoredBrief) {
    await ensureSchema();
    await sql
      .prepare(
        'INSERT INTO briefs (id, project_id, unit_id, sources_hash, cost_usd, body, created_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE body = VALUES(body)',
      )
      .bindParams(b.id, b.projectId, b.unitId, b.hash, b.costUsd, JSON.stringify(b), b.createdAt)
      .execute();
  }
}

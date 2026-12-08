// In-memory consent, plan and brief stores, with JSON round trips like SQL.
import type { JiraArtifact } from '../../src/app/jira-artifact';
import type {
  BriefStore,
  ConsentRecord,
  ConsentStore,
  Plan,
  PlanStore,
  StoredBrief,
} from '../../src/app/handover';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MemoryConsents implements ConsentStore {
  rows = new Map<string, ConsentRecord>();
  events: { state: string; actor: string; at: string }[] = [];
  async forProject(projectId: string) {
    return [...this.rows.values()].filter((r) => r.projectId === projectId).map(clone);
  }
  async forPerson(personId: string) {
    return [...this.rows.values()].filter((r) => r.personId === personId).map(clone);
  }
  async put(r: ConsentRecord, actor: string) {
    this.rows.set(`${r.projectId}|${r.unitId}|${r.personId}`, clone(r));
    this.events.push({ state: r.state, actor, at: r.at });
  }
}

export class MemoryPlans implements PlanStore {
  rows = new Map<string, Plan>();
  /** Simulates a concurrent insert that wins the race. */
  raceOnce = false;
  async find(id: string) {
    const p = this.rows.get(id);
    return p ? clone(p) : null;
  }
  async insert(p: Plan) {
    if (this.raceOnce) {
      this.raceOnce = false;
      this.rows.set(p.id, clone(p));
      throw new Error('Unknown SQL execution error');
    }
    if (this.rows.has(p.id)) throw new Error('Unknown SQL execution error');
    this.rows.set(p.id, clone(p));
  }
  async forUnit(projectId: string, unitId: string) {
    return [...this.rows.values()]
      .filter((p) => p.projectId === projectId && p.unitId === unitId)
      .map(clone);
  }
  async forProject(projectId: string) {
    return [...this.rows.values()].filter((p) => p.projectId === projectId).map(clone);
  }
  async setJira(id: string, jira: JiraArtifact) {
    const p = this.rows.get(id);
    if (!p) throw new Error(`No handover plan ${id}`);
    this.rows.set(id, clone({ ...p, jira }));
  }
}

export class MemoryBriefs implements BriefStore {
  rows: StoredBrief[] = [];
  async latest(projectId: string, unitId: string) {
    const all = this.rows.filter((b) => b.projectId === projectId && b.unitId === unitId);
    return all.length ? clone(all[all.length - 1] as StoredBrief) : null;
  }
  async byHash(projectId: string, unitId: string, hash: string) {
    const b = this.rows.find(
      (x) => x.projectId === projectId && x.unitId === unitId && x.hash === hash,
    );
    return b ? clone(b) : null;
  }
  async put(b: StoredBrief) {
    this.rows.push(clone(b));
  }
}

// In-memory ScanStore, with JSON round trips so tests see what SQL/KVS would hand back.
import type { ScanKey, ScanState, ScanStore, StoredReport } from '../../src/scan/job';
import type { Discovery } from '../../src/engine/ports';
import type { DetailRow } from '../../src/scan/split';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const k = (key: ScanKey) => `${key.viewer}|${key.projectId}`;

export class MemoryStore implements ScanStore {
  states = new Map<string, ScanState>();
  discoveries = new Map<string, Discovery>();
  rows = new Map<string, Map<string, DetailRow>>();
  reports = new Map<string, StoredReport>();

  async getState(key: ScanKey) {
    const s = this.states.get(k(key));
    return s ? clone(s) : null;
  }
  async setState(key: ScanKey, s: ScanState) {
    this.states.set(k(key), clone(s));
  }
  async putDiscovery(id: string, d: Discovery) {
    this.discoveries.set(id, clone(d));
  }
  async getDiscovery(id: string) {
    const d = this.discoveries.get(id);
    return d ? clone(d) : null;
  }
  async putRows(id: string, rows: Map<string, DetailRow>) {
    const m = this.rows.get(id) ?? new Map<string, DetailRow>();
    for (const [rid, r] of rows) m.set(rid, clone(r));
    this.rows.set(id, m);
  }
  async copyRows(from: string, to: string, ids: readonly string[]) {
    const src = this.rows.get(from) ?? new Map<string, DetailRow>();
    const picked = new Map([...src].filter(([id]) => ids.includes(id)));
    await this.putRows(to, picked);
    return picked.size;
  }
  async getRows(id: string) {
    return clone([...(this.rows.get(id) ?? new Map<string, DetailRow>())]).reduce(
      (m, [rid, r]) => m.set(rid, r),
      new Map<string, DetailRow>(),
    );
  }
  async putReport(key: ScanKey, r: StoredReport) {
    this.reports.set(k(key), clone(r));
  }
  async latestViewerOf(projectId: string) {
    const own = [...this.reports.entries()]
      .filter(([key, r]) => key.endsWith(`|${projectId}`) && !r.sample)
      .sort(([, a], [, b]) => b.report.meta.fetchedAt.localeCompare(a.report.meta.fetchedAt));
    return own[0]?.[0].split('|')[0] ?? null;
  }
  async projectsOf(viewer: string) {
    return [...this.reports.entries()]
      .filter(([key, r]) => key.startsWith(`${viewer}|`) && !r.sample)
      .map(([key]) => key.slice(viewer.length + 1))
      .sort();
  }
  async getReport(key: ScanKey) {
    const r = this.reports.get(k(key));
    return r ? clone(r) : null;
  }
  async deleteScan(id: string) {
    this.discoveries.delete(id);
    this.rows.delete(id);
  }
}

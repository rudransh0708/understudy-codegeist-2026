// What the resolver does, with storage and the graph source injected so it runs in tests.
import type { Consent } from '../engine/pick';
import { withDefaults } from '../engine/settings';
import { scanHealth, withoutBefore } from '../scan/health';
import type { GraphSource } from '../engine/ports';
import { progressOf, scanBatch, startScan, type ScanKey, type ScanStore } from '../scan/job';
import { staleSince, type Results } from './contract';
import { ensureSample } from './sample';

/** Small values read by key (D5): settings per project. */
export interface KeyValue {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export interface Project {
  id: string;
  key: string;
}

export interface ServiceDeps {
  store: ScanStore;
  kv: KeyValue;
  /** Built lazily: only scans need the live source. */
  source: () => GraphSource;
  now: () => Date;
  newId: () => string;
  /** Consent records for a project: pledges count toward K on the next scan (D10). */
  consents?: (projectId: string) => Promise<Consent[]>;
}

const settingsKey = (projectId: string) => `settings:${projectId}`;

export class Service {
  constructor(private readonly d: ServiceDeps) {}

  private key(viewer: string, project: Project): ScanKey {
    return { viewer, projectId: project.id };
  }

  async settings(projectId: string) {
    return withDefaults(await this.d.kv.get(settingsKey(projectId)));
  }

  async saveSettings(projectId: string, overloadCap: number) {
    const s = withDefaults({ overloadCap });
    if (s.overloadCap !== overloadCap)
      throw new Error('The overload cap must be a whole number from 1 to 100');
    await this.d.kv.set(settingsKey(projectId), { overloadCap });
    return { overloadCap };
  }

  /**
   * The viewer's own scan of this project, or the Northwind sample when they have none yet or
   * ask for it (`sample`): one click both ways, never mixed (D7, revised in Step 5).
   */
  async results(
    viewer: string,
    project: Project,
    opts: { sample?: boolean } = {},
  ): Promise<Results> {
    const key = this.key(viewer, project);
    const [own, state, settings] = await Promise.all([
      this.d.store.getReport(key),
      this.d.store.getState(key),
      this.settings(project.id),
    ]);
    const shown =
      own && !opts.sample ? own : await ensureSample(this.d.store, this.d.now(), withDefaults());
    const health = shown === own && own ? scanHealth(own.report.meta) : null;
    return {
      project,
      report: shown ? (health?.degraded ? withoutBefore(shown.report) : shown.report) : null,
      health,
      degradedRun: shown === own ? (own?.degradedRun ?? null) : null,
      sample: shown?.sample ?? false,
      hasOwnScan: Boolean(own),
      reused: shown?.reused ?? 0,
      progress: state ? progressOf(state) : null,
      staleSince: own && shown === own ? staleSince(own.report.meta.fetchedAt, this.d.now()) : null,
      overloadCap: settings.overloadCap,
    };
  }

  private async jobDeps(projectId: string) {
    return {
      source: this.d.source(),
      store: this.d.store,
      settings: await this.settings(projectId),
      now: this.d.now,
      newId: this.d.newId,
      consents: this.d.consents
        ? () => this.d.consents?.(projectId) ?? Promise.resolve([])
        : undefined,
    };
  }

  async start(viewer: string, project: Project, incremental: boolean) {
    const deps = await this.jobDeps(project.id);
    const p = await startScan(
      deps,
      this.key(viewer, project),
      { jiraSpaceId: project.id, jiraSpaceKey: project.key },
      incremental,
    );
    return p;
  }

  async batch(viewer: string, project: Project) {
    return scanBatch(await this.jobDeps(project.id), this.key(viewer, project));
  }
}

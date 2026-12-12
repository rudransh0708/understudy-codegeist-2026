// What the resolver does, with storage and the graph source injected so it runs in tests.
import type { Consent } from '../engine/pick';
import type { OwnArtifacts } from '../scan/own-work';
import { withDefaults } from '../engine/settings';
import { scanHealth, withoutBefore } from '../scan/health';
import type { GraphSource } from '../engine/ports';
import { progressOf, scanBatch, startScan, type ScanKey, type ScanStore } from '../scan/job';
import { staleSince, type Results } from './contract';
import { projectScan } from './project-scan';
import type { VisibilityPort } from './visibility';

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
  /** The scan's source, as this viewer (their goal cache, D14). */
  source: (viewer: string) => GraphSource;
  now: () => Date;
  newId: () => string;
  /** As the viewer: what they can open, to filter a colleague's scan (D13). */
  visibility?: VisibilityPort;
  /** Consent records for a project: pledges count toward K on the next scan (D10). */
  consents?: (projectId: string) => Promise<Consent[]>;
  /** Understudy's own Jira writes in a project, label-verified: never knowledge (own-work.ts). */
  ownArtifacts?: (projectId: string) => Promise<OwnArtifacts>;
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
   * What the viewer sees for this project (D13, src/app/project-scan.ts): their own scan, a
   * colleague's filtered to what they can open, or the sample; "View sample" switches.
   */
  async results(
    viewer: string,
    project: Project,
    opts: { sample?: boolean } = {},
  ): Promise<Results> {
    const key = this.key(viewer, project);
    const [view, real, state, settings] = await Promise.all([
      projectScan(this.d, viewer, project.id, opts),
      opts.sample
        ? projectScan(this.d, viewer, project.id).then((v) => v.source !== 'sample')
        : null,
      this.d.store.getState(key),
      this.settings(project.id),
    ]);
    const live = view.source !== 'sample';
    const health = live ? scanHealth(view.stored.report.meta) : null;
    return {
      project,
      report: health?.degraded ? withoutBefore(view.report) : view.report,
      health,
      degradedRun: live ? (view.stored.degradedRun ?? null) : null,
      sample: !live,
      source: view.source,
      hasScan: real ?? live,
      someHidden: view.hiddenItems > 0,
      hasOwnScan: view.hasOwnScan,
      reused: live ? view.stored.reused : 0,
      progress: state ? progressOf(state) : null,
      staleSince: live ? staleSince(view.stored.report.meta.fetchedAt, this.d.now()) : null,
      overloadCap: settings.overloadCap,
    };
  }

  private async jobDeps(projectId: string, viewer: string) {
    return {
      source: this.d.source(viewer),
      store: this.d.store,
      settings: await this.settings(projectId),
      now: this.d.now,
      newId: this.d.newId,
      consents: this.d.consents
        ? () => this.d.consents?.(projectId) ?? Promise.resolve([])
        : undefined,
      ownArtifacts: this.d.ownArtifacts
        ? () =>
            this.d.ownArtifacts?.(projectId) ?? Promise.resolve({ issueKeys: [], commentIds: [] })
        : undefined,
    };
  }

  async start(viewer: string, project: Project, incremental: boolean, lastTry = false) {
    const deps = await this.jobDeps(project.id, viewer);
    const p = await startScan(
      deps,
      this.key(viewer, project),
      { jiraSpaceId: project.id, jiraSpaceKey: project.key, lastTry },
      incremental,
    );
    return p;
  }

  async batch(viewer: string, project: Project) {
    return scanBatch(await this.jobDeps(project.id, viewer), this.key(viewer, project));
  }
}

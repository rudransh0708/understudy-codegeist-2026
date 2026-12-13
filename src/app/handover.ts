// PICK, the consent loop, DRAFT and the one write, behind ports so tests run without Forge.
// One code path for the app's resolvers and the Rovo actions (D8, D10).
//
// - The pick comes from the viewer's cached scan (D1), with live consent states applied.
// - Consent is answered only by the candidate, as themselves: the resolver passes the invoking
//   accountId, and only that person can pledge, decline or mark training done.
// - The one write, create_handover_plan, is idempotent by row existence (D5): the key
//   (issueKey, backupAccountId, date) is the plans table's PRIMARY KEY.
import { LEFT_OUT } from './contract';
import { simulateAbsence, type AbsenceResult } from '../engine/absence';
import { AI_UNAVAILABLE, briefCapReached, UserFacingError } from './errors';
import { allScores, type ItemScore } from '../engine/analyze';
import { canMove, effectiveState } from '../engine/consent';
import {
  evaluateBackup,
  manualOptions,
  presentPick,
  type Candidate,
  type Consent,
  type ConsentState,
  type UnderstudyPick,
} from '../engine/pick';
import { newcomerOnly } from './newcomer';
import { buildScope, buildUnits, planDocs } from '../engine/scope';
import { withDefaults } from '../engine/settings';
import type { Snapshot } from '../engine/types';
import { assembleSnapshot } from '../engine/snapshot';
import {
  briefKey,
  CITATION_CHECK_VERSION,
  droppedOverall,
  generateBrief,
  PROMPT_VERSION,
  sourcesHash,
  verifyBrief,
  type Brief,
  type BriefModel,
  type Dropped,
} from '../llm/brief';
import { briefInputFrom, type PageText } from '../llm/retrieve';
import { writeArtifact, type JiraArtifact, type JiraPort } from './jira-artifact';
import type { ScanStore, StoredReport } from '../scan/job';
import { scanHealth } from '../scan/health';
import { loadSnapshot, projectScan, type ProjectScan } from './project-scan';
import { sampleBrief } from './sample-brief';
import { CLASSIC_DEFINITION, ONE_ABSENCE_DEFINITION } from '../engine/wording';
import { classicText } from './classic-line';
import { SAMPLE_STORY } from './sample';
import type { KeyValue } from './service';
import {
  scrubber,
  scrubDeep,
  withoutHidden,
  type HiddenThing,
  type VisibilityPort,
} from './visibility';
import { sourcesLine } from './sources';
import { coverage, fragilityLoad, type Coverage } from '../engine/coverage';

export interface ConsentRecord extends Consent {
  projectId: string;
  projectKey: string;
  itemKey: string | null;
  itemTitle: string;
  requestedBy: string;
  requestedAt: string;
  /** Asked by hand ("Ask someone else"), not a PICK suggestion. */
  manual?: boolean;
  /** No linked or shared work yet: shown on the request and in the plan. */
  newToWork?: boolean;
}

export interface ConsentStore {
  forProject(projectId: string): Promise<ConsentRecord[]>;
  forPerson(personId: string): Promise<ConsentRecord[]>;
  /** Upserts the current state and appends an event (who, what, when). */
  put(r: ConsentRecord, actor: string): Promise<void>;
}

export interface Plan {
  id: string;
  projectId: string;
  unitId: string;
  issueKey: string;
  backupAccountId: string;
  backupName: string;
  steps: string[];
  briefId: string | null;
  requestedBy: string;
  createdAt: string;
  /** The plan's one Jira artifact (Step 4): created, or the last failed attempt. */
  jira?: JiraArtifact | null;
  /** The backup was new to this work when the plan was made (the longer orientation plan). */
  newToWork?: boolean;
}

export interface PlanStore {
  find(id: string): Promise<Plan | null>;
  /** Plain INSERT on the PRIMARY KEY: a duplicate fails (D5). */
  insert(p: Plan): Promise<void>;
  forUnit(projectId: string, unitId: string): Promise<Plan[]>;
  forProject(projectId: string): Promise<Plan[]>;
  /** Records the plan's Jira artifact on its row (UPDATE of the body; the key never changes). */
  setJira(id: string, jira: JiraArtifact): Promise<void>;
}

/** A plan as listed: its status follows the backup's answer (D10). */
export interface PlanListing extends Plan {
  status: 'waiting for the backup' | 'in progress' | 'done' | 'backup stepped back';
}

export interface StoredBrief {
  id: string;
  projectId: string;
  unitId: string;
  hash: string;
  model: string;
  brief: Brief | null;
  dropped: Dropped[];
  /** Comment id → the item key it is on, for links. */
  citations: Record<string, string>;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** The raw model output of the last attempt, so a live run can become a CI recording. */
  raw: unknown;
  createdAt: string;
  /** What the brief was drafted from (sourcesHash); `hash` is the versioned key (D22). */
  sources?: string;
  promptVersion?: string;
  checkVersion?: string;
  /** Re-checked from an earlier brief's model output with the current check: no AI call. */
  recheckedFrom?: string;
}

export interface BriefStore {
  latest(projectId: string, unitId: string): Promise<StoredBrief | null>;
  byHash(projectId: string, unitId: string, hash: string): Promise<StoredBrief | null>;
  put(b: StoredBrief): Promise<void>;
}

export interface HandoverDeps {
  scans: ScanStore;
  consents: ConsentStore;
  plans: PlanStore;
  briefs: BriefStore;
  /** Built lazily: only a new brief needs the model. */
  model: () => Promise<BriefModel>;
  /** The work item's description (Jira REST, as the viewer). */
  description: (issueKey: string) => Promise<string>;
  /** A linked Confluence page's body as ADF (Confluence REST, as the viewer). */
  page: (pageId: string) => Promise<{ title: string; adf: unknown }>;
  /** A linked page's footer comments with their text (Confluence REST, as the viewer). */
  pageComments: (pageId: string) => Promise<{ id: string; text: string }[]>;
  /** Jira REST as the viewer, for the plan's one artifact (write:jira-work). */
  jira: JiraPort;
  now: () => Date;
  /** Per-viewer cache of what they can open (D13). */
  kv: KeyValue;
  /** As the viewer: what they can open, to filter a colleague's scan (D13). */
  visibility?: VisibilityPort;
  /** D16: new AI briefs per site per UTC day (default BRIEF_CAP). */
  briefCap?: number;
}

/** D16: new AI briefs per site per UTC day. App storage is per installation, so per site. */
export const BRIEF_CAP = 50;
const briefCountKey = (day: string) => `llm:briefs:${day}`;

/** A report as one viewer sees it, with what they can't open (D13). */
type Viewed = StoredReport & { hidden: HiddenThing[] };

export interface Project {
  id: string;
  key: string;
}

export interface PickView {
  item: Pick<ItemScore, 'id' | 'key' | 'title' | 'F' | 'K' | 'I' | 'label' | 'before'> & {
    knowers: string[];
  };
  pick: UnderstudyPick | null;
  /** Shown above the suggestions when every one is new to this work (newcomer.ts). */
  newcomerOnly: string | null;
  plans: Plan[];
  brief: StoredBrief | null;
  /** The bundled sample: read-only, nothing can be asked, drafted or written. */
  sample: boolean;
  /** Why there is no pick (a low-fragility item). */
  note: string | null;
  /** Where the shown scan's data came from, so no surface claims more graph than there was. */
  scan: {
    scoredOn: string;
    sources: string;
    graphShare: number | null;
    degraded: boolean;
    /** Plain words for people; `why` is for Details only. */
    summary: string | null;
    /** D14: complete, but a secondary input (goals) wasn't refreshed. */
    note: string | null;
    why: string | null;
    /** A later scan that was degraded and kept out of the view. */
    degradedRun: { finishedAt: string; summary: string | null; why: string | null } | null;
  };
  /** Why a stored brief isn't shown to this viewer (D13). */
  briefNote?: string;
  /** LEFT_OUT when the scan has work this viewer can't open; never a count (D13). */
  leftOut: string | null;
}

/** The absence simulator's answer, with the scan it came from and who can be chosen. */
export interface AbsenceView extends AbsenceResult {
  sample: boolean;
  /** LEFT_OUT when the scan has work this viewer can't open; never a count (D13). */
  leftOut: string | null;
  /** The team's two bus factors in the page's words (null on small teams, as on the page). */
  resilience: {
    oneAbsence: string;
    /** The R6 definition, word for word (D18). */
    oneAbsenceMeans: string;
    classic: string;
    /** The R7 definition, word for word (D18). */
    classicMeans: string;
    contrast: string | null;
  } | null;
  scan: PickView['scan'];
  /** The team coverage line (D15), as on the page. */
  coverage: Coverage;
  /** The team's people, for the picker. */
  members: { id: string; name: string }[];
}

export interface AbsenceRequest {
  /** Account ids or names ("Priya", "Priya Raman"); empty → the critical bus factor's group. */
  people?: string[];
  from?: string;
  to?: string;
  /** Simulate on the Northwind sample even if the viewer has their own scan. */
  sample?: boolean;
}

/** The Jira issue panel: the item's view, or why there is none yet. */
export type IssueItem =
  { status: 'scanned'; view: PickView } | { status: 'not scanned'; message: string };

/** The Confluence byline: one line on pages the viewer's scans know. Read-only. */
export interface PageBadge {
  known: boolean;
  /** "Known only by Priya · documents Billing retries". */
  line: string;
  tooltip: string;
  page: { title: string; F: number; label: string; knowers: string[] } | null;
  /** The Jira item the page documents, to link to. */
  item: { key: string; title: string } | null;
  backup: { name: string; consent: ConsentState | null } | null;
  scoredOn: string | null;
}

export type PlanResult =
  | { status: 'created'; plan: Plan; jira: JiraArtifact }
  | { status: 'already done'; plan: Plan; note: string; jira: JiraArtifact | null }
  | { status: 'error'; error: string };

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
export const utcDate = (d: Date) => d.toISOString().slice(0, 10);
export const planKey = (issueKey: string, backup: string, on: Date) =>
  `${issueKey}|${backup}|${utcDate(on)}`;

/** Outcome of the idempotent write, by row existence, never by error text (D5, S8). */
export function planStatus(
  rowBefore: boolean,
  insert?: { ok: boolean; rowAfter?: boolean },
): 'already done' | 'created' | 'error' {
  if (rowBefore) return 'already done';
  if (!insert) return 'error';
  if (insert.ok) return 'created';
  return insert.rowAfter ? 'already done' : 'error';
}

export class HandoverService {
  constructor(private readonly d: HandoverDeps) {}

  /**
   * What the viewer sees (D13, project-scan.ts): their own scan, a colleague's filtered to what
   * they can open, or (read-only paths) the sample: when nobody has scanned, when they ask for
   * it, or when the unit asked about is a sample unit (the panel opened in sample view).
   * Writes (ask, plan) need a real scan, and the unit must be one the viewer can open.
   */
  private async report(
    viewer: string,
    project: Project,
    allowSample = false,
    want: { sample?: boolean; unitId?: string } = {},
  ): Promise<Viewed> {
    const deps = {
      store: this.d.scans,
      kv: this.d.kv,
      now: this.d.now,
      visibility: this.d.visibility,
    };
    const real = await projectScan(deps, viewer, project.id);
    const viewed = (v: ProjectScan): Viewed => ({
      ...v.stored,
      report: v.report,
      hidden: v.hidden,
    });
    if (!allowSample) {
      if (real.source === 'sample')
        throw new UserFacingError(
          `Scan ${project.key} first: asking people and creating plans need a real scan, not the sample.`,
        );
      return viewed(real);
    }
    const inReal =
      real.source !== 'sample' && want.unitId
        ? allScores(real.report).some((s) => s.id === want.unitId)
        : true;
    if (real.source !== 'sample' && !want.sample && inReal) return viewed(real);
    if (real.source === 'shared' && want.unitId && real.hidden.some((h) => h.id === want.unitId))
      throw new UserFacingError('You don’t have access to this item, so Understudy can’t show it.');
    return viewed(await projectScan(deps, viewer, project.id, { sample: true }));
  }

  /**
   * For Rovo on a project nobody has scanned: the sample's most fragile item, so the answer
   * shows what Understudy does and says it is the sample (Part C). Null once a scan exists.
   */
  async sampleUnitIfUnscanned(viewer: string, project: Project): Promise<string | null> {
    const deps = {
      store: this.d.scans,
      kv: this.d.kv,
      now: this.d.now,
      visibility: this.d.visibility,
    };
    const real = await projectScan(deps, viewer, project.id);
    return real.source === 'sample' ? (real.report.ranked.find((r) => r.pick)?.id ?? null) : null;
  }

  /** Hidden titles and keys out of anything built from the scan's snapshot (D13). */
  private static scrub<T>(r: Viewed, value: T): T {
    // Always walked: plan steps are also put in reading order (superseded docs last).
    return scrubDeep(value, r.hidden.length ? scrubber(r.hidden) : (s) => s);
  }

  private static row(r: StoredReport, unitId: string): ItemScore {
    const row = allScores(r.report).find((s) => s.id === unitId);
    if (!row) throw new Error('This item is not in the last scan. Rescan, then try again.');
    return row;
  }

  private static scanInfo(r: StoredReport): PickView['scan'] {
    const health = r.sample ? null : scanHealth(r.report.meta);
    return {
      scoredOn: r.report.referenceDate,
      sources: sourcesLine(r.report.meta),
      graphShare: health?.graphShare ?? null,
      degraded: health?.degraded ?? false,
      summary: health?.summary ?? null,
      note: health?.note ?? null,
      why: health?.why ?? null,
      degradedRun: r.degradedRun
        ? {
            finishedAt: r.degradedRun.finishedAt,
            summary: r.degradedRun.health.summary,
            why: r.degradedRun.health.why,
          }
        : null,
    };
  }

  /** The scan's snapshot, rebuilt from its stored discovery and rows (the sample: the fixture). */
  private async snapshot(r: StoredReport): Promise<Snapshot> {
    return loadSnapshot(this.d.scans, r, this.d.now());
  }

  /**
   * The absence simulator, on the last good scan (a degraded scan never replaces it). Read-only,
   * so the sample works too. Backups use the scan's settings and today's consent states.
   */
  async simulate(viewer: string, project: Project, req: AbsenceRequest = {}): Promise<AbsenceView> {
    const r = await this.report(viewer, project, true, { sample: req.sample });
    const snapshot = await this.snapshot(r);
    const members = buildScope(snapshot)
      .members.map((m) => ({ id: m.id, name: m.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // The sample opens on the evaluation's absence A: Priya out from today + 12 to today + 28
    // days (15–31 Dec from the fixture's 3 Dec), so it never looks stale (Part C).
    const people = req.people?.length ? req.people : r.sample ? ['Priya'] : [];
    const out = people.length
      ? resolvePeople(people, members)
      : (r.report.critical.groups[0]?.people.map((p) => p.id) ?? []);
    const { from, to } = r.sample
      ? sampleWindow(this.d.now(), req)
      : defaultWindow(this.d.now(), req);
    const now = this.d.now().toISOString();
    const consents = r.sample ? [] : await this.consents(project.id);
    const result = simulateAbsence(
      snapshot,
      r.report,
      { out, from, to },
      {
        settings: withDefaults({ overloadCap: r.report.settings.overloadCap }),
        now,
        consents: consents.map((c) => ({ ...c, state: effectiveState(c, now) ?? c.state })),
      },
    );
    return HandoverService.scrub(r, {
      ...result,
      sample: r.sample,
      leftOut: r.hidden.length ? LEFT_OUT : null,
      resilience: r.report.readiness?.hideTeamFactors
        ? null
        : {
            oneAbsence: r.report.critical.sentence,
            oneAbsenceMeans: ONE_ABSENCE_DEFINITION,
            classic: classicText(r.report.classic, r.report.readiness?.liveItems),
            classicMeans: CLASSIC_DEFINITION,
            contrast: r.report.contrast,
          },
      scan: HandoverService.scanInfo(r),
      coverage: await this.coverage(viewer, project, { sample: r.sample }),
      members,
    });
  }

  /** Consents for the project, with unanswered requests past 14 days stored as expired. */
  private async consents(projectId: string): Promise<ConsentRecord[]> {
    const now = this.d.now().toISOString();
    const all = await this.d.consents.forProject(projectId);
    for (const c of all)
      if (c.state === 'requested' && effectiveState(c, now) === 'expired') {
        c.state = 'expired';
        c.at = now;
        await this.d.consents.put(c, 'system: request expired');
      }
    return all;
  }

  /** The panel for one ranked item: its pick (live consent applied), plans and latest brief. */
  async view(viewer: string, project: Project, unitId: string): Promise<PickView> {
    const r = await this.report(viewer, project, true, { unitId });
    const row = HandoverService.row(r, unitId);
    const pick = row.pick ?? r.report.ranked.find((x) => x.docs.some((d) => d.id === unitId))?.pick;
    const consents = await this.consents(project.id);
    const now = this.d.now().toISOString();
    const scan = HandoverService.scanInfo(r);
    const [plans, stored] = await Promise.all([
      this.d.plans.forUnit(project.id, unitId),
      this.d.briefs.latest(project.id, unitId),
    ]);
    // A stored brief was drafted as someone else: show it only if this viewer can open every
    // source it could have read (the unit's items and the plan's docs), else say why (D13).
    const sources = await this.briefSources(r, unitId);
    const blocked = r.hidden.some((h) => sources.has(h.id));
    // The sample shows its recorded brief (no AI call, no cost); a real scan its stored one.
    const brief = r.sample
      ? await sampleBrief(await this.snapshot(r), unitId, this.d.now())
      : blocked
        ? null
        : stored;
    const shownPick = pick
      ? await this.withManual(r, unitId, presentPick(pick, consents, now), consents)
      : null;
    return HandoverService.scrub(r, {
      item: {
        id: row.id,
        key: row.key,
        title: row.title,
        F: row.F,
        K: row.K,
        I: row.I,
        label: row.label,
        // A degraded scan's drop is missing data, not cover: no "before → after".
        before: scan.degraded ? undefined : row.before,
        knowers: row.knowers.map((k) => k.name),
      },
      pick: shownPick,
      newcomerOnly: shownPick ? newcomerOnly(shownPick.candidates) : null,
      plans,
      brief,
      sample: r.sample,
      scan,
      leftOut: r.hidden.length ? LEFT_OUT : null,
      note: pick
        ? null
        : 'Low fragility: more than one person knows this well enough, so no backup is needed.',
      ...(blocked &&
        stored && {
          briefNote:
            'A brief exists, but it is only shown to people who can open all of its sources. Draft one as you to see what you can.',
        }),
    });
  }

  /** Everything a brief for this unit may read: its items, children, and the plan's docs. */
  private async briefSources(r: Viewed, unitId: string): Promise<Set<string>> {
    if (!r.hidden.length) return new Set();
    const snapshot = await this.snapshot(r);
    const unit = buildScope(snapshot).allUnits.find((u) => u.id === unitId);
    if (!unit) return new Set([unitId]);
    return new Set([unit.id, ...unit.itemIds, ...planDocs(snapshot, unit).map((p) => p.id)]);
  }

  private async candidate(viewer: string, project: Project, unitId: string, personId: string) {
    const view = await this.view(viewer, project, unitId);
    if (view.sample) throw new Error(`Scan ${project.key} first: the sample team is read-only`);
    const c = view.pick?.candidates.find((x) => x.id === personId);
    if (!c) throw new Error('That person is not a suggested backup for this item');
    if (c.status !== 'eligible') throw new Error(`${c.name} can’t be asked: ${c.status}`);
    return { view, c };
  }

  /**
   * People a lead asked by hand stay in the pick (after the suggestions), evaluated afresh
   * with their consent, so pledging and "Create handover plan" work for them as for anyone.
   */
  private async withManual(
    r: StoredReport,
    unitId: string,
    pick: UnderstudyPick,
    consents: readonly ConsentRecord[],
  ): Promise<UnderstudyPick> {
    const manual = new Set(
      consents.filter((c) => c.unitId === unitId && c.manual).map((c) => c.personId),
    );
    // A suggested person a lead asked by hand (e.g. over capacity, after the extra confirm).
    const candidates = pick.candidates.map((c) => (manual.has(c.id) ? { ...c, manual: true } : c));
    const shown = new Set(candidates.map((c) => c.id));
    const asked = [...manual].filter((id) => !shown.has(id));
    if (!asked.length || r.sample) return { ...pick, candidates };
    const snapshot = await this.snapshot(r);
    const opts = this.pickOpts(r, consents);
    const knowers = pick.covering.map((c) => c.id);
    const extra = asked.flatMap((id) => {
      try {
        return [evaluateBackup(snapshot, unitId, knowers, id, opts)];
      } catch {
        return []; // They became a knower (or left the team) since: no longer a backup.
      }
    });
    return { ...pick, candidates: [...candidates, ...extra] };
  }

  private pickOpts(r: StoredReport, consents: readonly ConsentRecord[]) {
    const now = this.d.now().toISOString();
    return {
      settings: withDefaults({ overloadCap: r.report.settings.overloadCap }),
      now,
      consents: consents.map((c) => ({ ...c, state: effectiveState(c, now) ?? c.state })),
    };
  }

  /** Who is covered for an item: its knowers, plus anyone out in the simulated absence. */
  private async coverFor(
    viewer: string,
    project: Project,
    unitId: string,
    absence?: AbsenceRequest,
  ) {
    const r = await this.report(viewer, project, true);
    if (r.sample) throw new Error(`Scan ${project.key} first: the sample team is read-only`);
    const knowers = HandoverService.row(r, unitId).knowers.map((k) => k.id);
    const snapshot = await this.snapshot(r);
    const members = buildScope(snapshot).members.map((m) => ({ id: m.id, name: m.name }));
    const out = absence?.people?.length ? resolvePeople(absence.people, members) : [];
    return { r, snapshot, knowers, out };
  }

  /** "Ask someone else": the team's members a lead may pick (never knowers or people out). */
  async backupOptions(
    viewer: string,
    project: Project,
    unitId: string,
    absence?: AbsenceRequest,
  ): Promise<{ id: string; name: string }[]> {
    const { snapshot, knowers, out } = await this.coverFor(viewer, project, unitId, absence);
    return manualOptions(snapshot, knowers, out);
  }

  /** One hand-picked person, evaluated honestly (proximity, workload, new to this work, plan). */
  async evaluate(
    viewer: string,
    project: Project,
    unitId: string,
    personId: string,
    absence?: AbsenceRequest,
  ): Promise<Candidate> {
    const { r, snapshot, knowers, out } = await this.coverFor(viewer, project, unitId, absence);
    const consents = await this.consents(project.id);
    return HandoverService.scrub(
      r,
      evaluateBackup(snapshot, unitId, knowers, personId, {
        ...this.pickOpts(r, consents),
        out,
      }),
    );
  }

  /**
   * A lead asks a suggested candidate to be the backup. From the absence simulator, the
   * candidate is checked against that absence's backup (someone out changes who is closest).
   */
  async ask(
    viewer: string,
    project: Project,
    unitId: string,
    personId: string,
    absence?: AbsenceRequest,
    manual?: { acceptOverCapacity?: boolean },
  ) {
    const { view, c } = manual
      ? await this.manualCandidate(viewer, project, unitId, personId, absence, manual)
      : absence?.people?.length
        ? await this.absenceCandidate(viewer, project, unitId, personId, absence)
        : await this.candidate(viewer, project, unitId, personId);
    const current = (await this.consents(project.id)).find(
      (x) => x.unitId === unitId && x.personId === personId,
    );
    if (!canMove(current?.state ?? null, 'requested'))
      throw new Error(`${c.name} has already ${current?.state ?? 'answered'}`);
    const now = this.d.now().toISOString();
    const rec: ConsentRecord = {
      unitId,
      personId,
      state: 'requested',
      at: now,
      projectId: project.id,
      projectKey: project.key,
      itemKey: view.item.key,
      itemTitle: view.item.title,
      requestedBy: viewer,
      requestedAt: now,
      ...(manual && { manual: true }),
      ...(c.newToWork && { newToWork: true }),
    };
    await this.d.consents.put(rec, viewer);
    return rec;
  }

  /** A hand-picked person: never declined in 30 days; over capacity only after a second confirm. */
  private async manualCandidate(
    viewer: string,
    project: Project,
    unitId: string,
    personId: string,
    absence: AbsenceRequest | undefined,
    manual: { acceptOverCapacity?: boolean },
  ) {
    const c = await this.evaluate(viewer, project, unitId, personId, absence);
    if (c.status === 'declined') throw new Error(`${c.name} declined in the last 30 days`);
    if (c.status === 'over capacity' && !manual.acceptOverCapacity)
      throw new Error(
        `${c.name} is over capacity: ${c.open} open items. Confirm "Ask anyway" to ask them.`,
      );
    return { view: await this.view(viewer, project, unitId), c };
  }

  private async absenceCandidate(
    viewer: string,
    project: Project,
    unitId: string,
    personId: string,
    absence: AbsenceRequest,
  ) {
    const sim = await this.simulate(viewer, project, absence);
    if (sim.sample) throw new Error(`Scan ${project.key} first: the sample team is read-only`);
    const backup = sim.stalled.find((x) => x.id === unitId)?.understudy;
    if (!backup || backup.id !== personId)
      throw new Error('That person is not the suggested backup for this item in this absence');
    const view = await this.view(viewer, project, unitId);
    return { view, c: backup };
  }

  /** The issue panel: the same view as the project page's item panel, by issue key. */
  async issueItem(viewer: string, project: Project, issueKey: string): Promise<IssueItem> {
    let unitId: string;
    try {
      unitId = await this.unitFor(viewer, project, issueKey);
    } catch (err) {
      return { status: 'not scanned', message: err instanceof Error ? err.message : String(err) };
    }
    try {
      return { status: 'scanned', view: await this.view(viewer, project, unitId) };
    } catch (err) {
      // The item belongs to a unit that is not ranked (for example a done epic).
      return { status: 'not scanned', message: err instanceof Error ? err.message : String(err) };
    }
  }

  /** The byline for a Confluence page: found in any of the viewer's own scans. */
  /** The projects this viewer has a real (non-sample) scan of, by id. */
  scannedProjects(viewer: string): Promise<string[]> {
    return this.d.scans.projectsOf(viewer);
  }

  async pageBadge(viewer: string, pageId: string): Promise<PageBadge> {
    const none: PageBadge = {
      known: false,
      line: 'Understudy',
      tooltip: 'This page is not in your Understudy scans',
      page: null,
      item: null,
      backup: null,
      scoredOn: null,
    };
    for (const projectId of await this.d.scans.projectsOf(viewer)) {
      const r = await this.d.scans.getReport({ viewer, projectId });
      if (!r || r.sample) continue;
      for (const row of r.report.ranked) {
        const page = row.id === pageId ? row : row.docs.find((d) => d.id === pageId);
        if (!page) continue;
        const host = page === row ? null : row;
        const names = page.knowers.map((k) => k.name);
        const who =
          names.length === 1
            ? `Known only by ${names[0]}`
            : names.length
              ? `Known by ${names.join(' and ')}`
              : 'Nobody holds a knower’s share';
        const pick = page.pick ?? host?.pick;
        const consents = await this.consents(projectId);
        const best = pick
          ? presentPick(pick, consents, this.d.now().toISOString()).candidates.find(
              (c) => c.status === 'eligible',
            )
          : undefined;
        const item = host?.key ? { key: host.key, title: host.title } : null;
        return {
          known: true,
          line: `${who}${host ? ` · documents ${host.title}` : ''}`,
          tooltip: `Understudy: ${page.label} fragility (F ${page.F.toFixed(2)})${item ? `, linked to ${item.key}` : ''}`,
          page: { title: page.title, F: page.F, label: page.label, knowers: names },
          item,
          backup: best ? { name: best.name, consent: best.consent } : null,
          scoredOn: r.report.referenceDate,
        };
      }
    }
    return none;
  }

  /**
   * The project's handover plans, newest first, with the backup's progress: only plans for work
   * this viewer can open, with hidden titles scrubbed from their steps (D13). Without a real
   * scan there is nothing to check access against, so nothing is listed.
   */
  async plans(viewer: string, project: Project): Promise<PlanListing[]> {
    const seen = await this.report(viewer, project).catch(() => null);
    if (!seen) return [];
    const gone = new Set(seen.hidden.map((h) => h.id));
    const [plans, consents] = await Promise.all([
      this.d.plans.forProject(project.id),
      this.consents(project.id),
    ]);
    const now = this.d.now().toISOString();
    const listed = plans
      .filter((p) => !gone.has(p.unitId))
      .map((p): PlanListing => {
        const c = consents.find((x) => x.unitId === p.unitId && x.personId === p.backupAccountId);
        const state = effectiveState(c, now);
        const status =
          state === 'trained'
            ? 'done'
            : state === 'pledged'
              ? 'in progress'
              : state === 'declined'
                ? 'backup stepped back'
                : 'waiting for the backup';
        return { ...p, status };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return HandoverService.scrub(seen, listed);
  }

  /**
   * Team coverage (D15): fragile items with a backup who said yes, plans in progress, and the
   * fragility load against the first good scan. Read-only, from stored data; the sample shows
   * its own numbers (no consents or plans). With hidden items the percentage is left out: it
   * would compare the whole team with the part this viewer sees.
   */
  async coverage(
    viewer: string,
    project: Project,
    want: { sample?: boolean } = {},
  ): Promise<Coverage> {
    const r = await this.report(viewer, project, true, want);
    const now = this.d.now().toISOString();
    // The sample tells its own story (SAMPLE_STORY): one plan under way, one done.
    if (r.sample)
      return coverage({
        ranked: r.report.ranked,
        saidYes: new Set(SAMPLE_STORY.steps.map((x) => x.unitId)),
        plans: {
          inProgress: SAMPLE_STORY.steps.filter((x) => x.state === 'pledged').length,
          done: SAMPLE_STORY.steps.filter((x) => x.state === 'trained').length,
        },
        now: { date: r.report.referenceDate, load: fragilityLoad(r.report.ranked) },
        baseline: r.baseline ?? null,
      });
    const [consents, plans] = await Promise.all([
      this.consents(project.id),
      this.plans(viewer, project),
    ]);
    const saidYes = new Set(
      consents
        .filter((c) => ['pledged', 'trained'].includes(effectiveState(c, now) ?? c.state))
        .map((c) => c.unitId),
    );
    return coverage({
      ranked: r.report.ranked,
      saidYes,
      plans: {
        inProgress: plans.filter(
          (p) => p.status === 'in progress' || p.status === 'waiting for the backup',
        ).length,
        done: plans.filter((p) => p.status === 'done').length,
      },
      now: { date: r.report.referenceDate, load: fragilityLoad(r.report.ranked) },
      baseline: r.hidden.length ? null : (r.baseline ?? null),
    });
  }

  /** "Backup requests for you": only the viewer's own. */
  async mine(viewer: string): Promise<ConsentRecord[]> {
    const now = this.d.now().toISOString();
    return (await this.d.consents.forPerson(viewer))
      .map((c) => ({ ...c, state: effectiveState(c, now) ?? c.state }))
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  /** The candidate answers, as themselves: pledge, decline, or training done. */
  async answer(viewer: string, projectId: string, unitId: string, to: ConsentState) {
    if (!['pledged', 'declined', 'trained'].includes(to)) throw new Error(`Unknown answer ${to}`);
    const now = this.d.now().toISOString();
    const rec = (await this.d.consents.forPerson(viewer)).find(
      (c) => c.projectId === projectId && c.unitId === unitId,
    );
    if (!rec) throw new Error('There is no backup request for you on this item');
    const from = effectiveState(rec, now);
    if (!canMove(from, to)) throw new Error(`A ${from} request can’t become ${to}`);
    const next = { ...rec, state: to, at: now };
    await this.d.consents.put(next, viewer);
    return next;
  }

  /** DRAFT: a cited brief, regenerated only when its sources change. */
  async brief(viewer: string, project: Project, unitId: string) {
    const r = await this.report(viewer, project);
    const row = HandoverService.row(r, unitId);
    if (!row.key) throw new Error('Briefs are written for Jira work items');
    // From a colleague's scan, only what this viewer can open goes into their brief (D13).
    const snapshot = withoutHidden(await this.snapshot(r), r.hidden);
    // Linked pages, read as the viewer; a page they can't read is named as not included.
    const unitItems = new Set(buildUnits(snapshot).units.find((u) => u.id === unitId)?.itemIds);
    const docs = snapshot.pages.filter((p) => p.documents.some((d) => unitItems.has(d)));
    const pageTexts = await Promise.all(
      docs.map(async (p): Promise<PageText> => {
        try {
          const [body, comments] = await Promise.all([
            this.d.page(p.id),
            // The body is what matters; comments that can't be read fall back to the scan's copy.
            this.d.pageComments(p.id).catch(() => undefined),
          ]);
          return { id: p.id, ...body, ...(comments && { comments }) };
        } catch (err) {
          return { id: p.id, error: err instanceof Error ? err.message : String(err) };
        }
      }),
    );
    const { input, citations } = briefInputFrom(
      snapshot,
      unitId,
      await this.d.description(row.key),
      pageTexts,
    );
    const sources = sourcesHash(input);
    const hash = briefKey(sources);
    const cached = await this.d.briefs.byHash(project.id, unitId, hash);
    if (cached) return { ...cached, cached: true };
    // D22: the same sources under an older check: judge its model output again, $0.
    const rechecked = await this.recheck(project.id, unitId, input, citations, sources, hash);
    if (rechecked) return { ...rechecked, cached: false };
    // D16: a daily cap on new drafts (each one is billed). Cached briefs and the sample's
    // recorded brief never count. Reserved before the call, since a failed call is billed too;
    // KVS has no atomic increment, so two drafts at the same instant may both pass (a soft cap).
    const cap = this.d.briefCap ?? BRIEF_CAP;
    const day = utcDate(this.d.now());
    const drafted = (await this.d.kv.get<number>(briefCountKey(day))) ?? 0;
    if (drafted >= cap)
      throw new UserFacingError(briefCapReached(cap), `${drafted} new briefs drafted on ${day}`);
    await this.d.kv.set(briefCountKey(day), drafted + 1);
    // The AI part can be off or failing on a site (Forge LLM): say so, everything else works.
    let result: Awaited<ReturnType<typeof generateBrief>>;
    try {
      result = await generateBrief(await this.d.model(), input);
    } catch (err) {
      throw new UserFacingError(AI_UNAVAILABLE, err instanceof Error ? err.message : String(err));
    }
    const last = result.attempts.at(-1);
    const stored: StoredBrief = {
      id: `${unitId}|${hash}`,
      projectId: project.id,
      unitId,
      hash,
      model: result.model,
      brief: result.brief,
      dropped: droppedOverall(result.attempts, result.brief),
      citations,
      attempts: result.attempts.length,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      raw: last?.raw ?? null,
      createdAt: this.d.now().toISOString(),
      sources,
      promptVersion: PROMPT_VERSION,
      checkVersion: CITATION_CHECK_VERSION,
    };
    await this.d.briefs.put(stored);
    return { ...stored, cached: false };
  }

  /**
   * An earlier brief from exactly these sources (as this viewer can open them, D13), judged by
   * an older citation check: its stored model output is verified again by today's check, with
   * no AI call. Only when the prompt is the same (a brief stored before D22 has no version, and
   * counts as the same prompt: its sources match, so it saw the same input) and the output still
   * passes; otherwise a fresh draft. Briefs before D22 are keyed by their sources alone.
   */
  private async recheck(
    projectId: string,
    unitId: string,
    input: Parameters<typeof verifyBrief>[1],
    citations: Record<string, string>,
    sources: string,
    hash: string,
  ): Promise<StoredBrief | null> {
    const earlier = [
      await this.d.briefs.byHash(projectId, unitId, sources),
      await this.d.briefs.latest(projectId, unitId),
    ].find(
      (b): b is StoredBrief =>
        !!b &&
        (b.sources ?? b.hash) === sources &&
        (b.promptVersion ?? PROMPT_VERSION) === PROMPT_VERSION &&
        b.raw != null,
    );
    if (!earlier) return null;
    const v = verifyBrief(earlier.raw, input);
    if (!v.ok) return null;
    const stored: StoredBrief = {
      ...earlier,
      id: `${unitId}|${hash}`,
      hash,
      brief: v.brief,
      dropped: v.dropped,
      citations,
      attempts: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      createdAt: this.d.now().toISOString(),
      sources,
      promptVersion: PROMPT_VERSION,
      checkVersion: CITATION_CHECK_VERSION,
      recheckedFrom: earlier.id,
    };
    await this.d.briefs.put(stored);
    return stored;
  }

  /** The item's unit id for an issue key: the row itself, or the epic it belongs to. */
  async unitFor(viewer: string, project: Project, issueKey: string): Promise<string> {
    const r = await this.report(viewer, project);
    const direct = allScores(r.report).find((s) => s.key === issueKey);
    if (direct) return direct.id;
    const discovery = await this.d.scans.getDiscovery(r.scanId);
    const item = discovery?.workItems.find((w) => w.key === issueKey);
    if (!discovery || !item)
      throw new Error(`${issueKey} is not in your last scan of ${project.key}`);
    const { unitOf } = buildUnits(
      assembleSnapshot(discovery, [], { fetchedAt: '', referenceDate: '' }),
    );
    return unitOf.get(item.id) ?? item.id;
  }

  /**
   * The one write: confirmed by the user (app modal or Rovo CREATE), idempotent per day. The
   * plan row first (D5), then its one Jira artifact. Calling again with the same key is the
   * Retry: a created artifact is reported as already done; a failed one is written again,
   * and the label search inside writeArtifact keeps that from ever duplicating.
   */
  async createPlan(
    viewer: string,
    project: Project,
    unitId: string,
    backupAccountId: string,
    opts: { acceptOverCapacity?: boolean } = {},
  ): Promise<PlanResult> {
    try {
      const view = await this.view(viewer, project, unitId);
      if (view.sample) throw new Error(`Scan ${project.key} first: the sample team is read-only`);
      const issueKey = view.item.key;
      if (!issueKey || !ISSUE_KEY.test(issueKey))
        throw new Error('Handover plans are created for Jira work items');
      const now = this.d.now();
      const id = planKey(issueKey, backupAccountId, now);
      const c: Candidate | undefined = view.pick?.candidates.find((x) => x.id === backupAccountId);
      const before = await this.d.plans.find(id);
      if (before) return await this.existing(before, view);
      if (!c) throw new Error('That person is not a suggested backup for this item');
      // A hand-picked backup over capacity was warned about twice already; a third confirm here.
      const overOk = c.status === 'over capacity' && c.manual && opts.acceptOverCapacity;
      if (c.status !== 'eligible' && !overOk)
        throw new Error(
          c.status === 'over capacity' && c.manual
            ? `${c.name} is over capacity: ${c.open} open items. Confirm to create the plan anyway.`
            : `${c.name} can’t be the backup: ${c.status}`,
        );
      const plan: Plan = {
        id,
        projectId: project.id,
        unitId,
        issueKey,
        backupAccountId,
        backupName: c.name,
        steps: c.plan,
        briefId: view.brief?.id ?? null,
        requestedBy: viewer,
        createdAt: now.toISOString(),
        jira: null,
        ...(c.newToWork && { newToWork: true }),
      };
      try {
        await this.d.plans.insert(plan);
      } catch (err) {
        // A concurrent insert may have won; only the row's existence says "done" (D5).
        const after = await this.d.plans.find(id);
        if (planStatus(false, { ok: false, rowAfter: Boolean(after) }) === 'already done' && after)
          return {
            status: 'already done',
            plan: after,
            jira: after.jira ?? null,
            note: 'Another request created this plan at the same moment. Nothing new was written.',
          };
        throw err;
      }
      const jira = await this.writeJira(plan, view, c.consent);
      return { status: 'created', plan: { ...plan, jira }, jira };
    } catch (err) {
      return { status: 'error', error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** "Jira write failed · Retry" in Plans: the plan by its id, on any later day. */
  async retryJira(viewer: string, project: Project, planId: string): Promise<PlanResult> {
    try {
      const plan = await this.d.plans.find(planId);
      if (!plan || plan.projectId !== project.id) throw new Error('No such plan in this space');
      return await this.existing(plan, await this.view(viewer, project, plan.unitId));
    } catch (err) {
      return { status: 'error', error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** A plan that exists: report its Jira item, or write it if the last attempt failed. */
  private async existing(plan: Plan, view: PickView): Promise<PlanResult> {
    if (plan.jira?.state === 'created')
      return {
        status: 'already done',
        plan,
        jira: plan.jira,
        note: `Already done · ${jiraLine(plan.jira)}. Nothing new was written.`,
      };
    // No Jira item yet: a plan saved before the Jira write existed (no `jira` on the row), or a
    // failed attempt. Written once; the label search keeps a lost response from duplicating it.
    const consent =
      view.pick?.candidates.find((x) => x.id === plan.backupAccountId)?.consent ?? null;
    const jira = await this.writeJira(plan, view, consent);
    return {
      status: 'already done',
      plan: { ...plan, jira },
      jira,
      note:
        jira.state === 'created'
          ? `Already done · ${jiraLine(jira)} (${jira.reused ? 'the open handover from an earlier plan, linked' : 'added to Jira now'} for this existing plan).`
          : `Already done · the Jira write failed: ${jira.error ?? 'unknown error'}. Retry writes it once.`,
    };
  }

  /** Writes (or finds) the plan's Jira artifact and records the outcome on the row. */
  private async writeJira(
    plan: Plan,
    view: PickView,
    consent: Candidate['consent'],
  ): Promise<JiraArtifact> {
    const b = view.brief?.brief;
    // Earlier days' plans for the same handover, with the Jira item they recorded.
    const earlierKeys = (await this.d.plans.forUnit(plan.projectId, plan.unitId))
      .filter((p) => p.id !== plan.id && p.backupAccountId === plan.backupAccountId)
      .flatMap((p) =>
        p.jira?.state === 'created' && p.jira.kind !== 'comment' && p.jira.issueKey
          ? [p.jira.issueKey]
          : [],
      );
    const jira = await writeArtifact(
      this.d.jira,
      {
        planId: plan.id,
        earlierKeys,
        item: { key: plan.issueKey, title: view.item.title },
        backup: {
          accountId: plan.backupAccountId,
          name: plan.backupName,
          consent,
          ...(plan.newToWork && { newToWork: true }),
        },
        steps: plan.steps,
        brief: b
          ? {
              summary: stripCites(b.summary),
              decisions: b.decisions.map((d) => stripCites(d.text)),
            }
          : null,
      },
      this.d.now(),
    );
    await this.d.plans.setJira(plan.id, jira);
    return jira;
  }
}

/** "Jira task PAY-12", "Jira sub-task PAY-13", "Jira comment on PAY-1". */
export function jiraLine(j: JiraArtifact): string {
  if (j.kind === 'comment') return `Jira comment on ${j.issueKey ?? '?'}`;
  return `Jira ${j.kind === 'subtask' ? 'sub-task' : 'task'} ${j.issueKey ?? '?'}`;
}

/** Citation markers mean nothing outside the app: "[comment 123]" is dropped from Jira text. */
const stripCites = (t: string) => t.replace(/\s*\[(?:comments?|pages?) [^\]]+\]/g, '').trim();

/** Ids or names (full or first, any case) → team member ids; unknown names are an error. */
export function resolvePeople(
  people: readonly string[],
  members: readonly { id: string; name: string }[],
): string[] {
  const ids = people.map((raw) => {
    const q = raw.trim().toLowerCase();
    const hit =
      members.find((m) => m.id === raw.trim()) ??
      members.find((m) => m.name.toLowerCase() === q) ??
      members.find((m) => m.name.toLowerCase().split(' ')[0] === q);
    if (!hit)
      throw new Error(
        `${raw} is not in this team's scan. Team: ${members.map((m) => m.name).join(', ')}`,
      );
    return hit.id;
  });
  return [...new Set(ids)];
}

/**
 * The window asked for, else the demo default: 15–31 Dec while that is still ahead, otherwise
 * the two weeks from a week today.
 */
/** The sample's absence A (seed/ground-truth.json), as day offsets from today. */
export const SAMPLE_ABSENCE = { fromOffsetDays: 12, toOffsetDays: 28 };

export function sampleWindow(now: Date, req: { from?: string; to?: string }) {
  const plus = (d: number) => utcDate(new Date(now.getTime() + d * 86_400_000));
  return {
    from: req.from ?? plus(SAMPLE_ABSENCE.fromOffsetDays),
    to: req.to ?? plus(SAMPLE_ABSENCE.toOffsetDays),
  };
}

export function defaultWindow(now: Date, req: { from?: string; to?: string }) {
  if (req.from && req.to) return { from: req.from, to: req.to };
  const year = now.getUTCFullYear();
  const today = utcDate(now);
  const dec15 = `${year}-12-15`;
  if (today <= dec15) return { from: req.from ?? dec15, to: req.to ?? `${year}-12-31` };
  const plus = (d: number) => utcDate(new Date(now.getTime() + d * 86_400_000));
  return { from: req.from ?? plus(7), to: req.to ?? plus(21) };
}

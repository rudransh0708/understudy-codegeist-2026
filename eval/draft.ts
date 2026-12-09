// Scores DRAFT on recorded model outputs (never the live LLM) and the one write's idempotency,
// through the same code the app runs: briefInputFrom → generateBrief, and HandoverService.
import { MemoryJira } from '../tests/helpers/memory-jira';
import { readdirSync, readFileSync } from 'node:fs';
import { HandoverService } from '../src/app/handover';
import { allScores, type TeamReport } from '../src/engine/analyze';
import { picksForReport } from '../src/engine/pick';
import type { EngineSettings } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { generateBrief, MIN_OVERLAP, overlap, sourcesOf } from '../src/llm/brief';
import { recordedModel, type Recording } from '../src/llm/recorded-model';
import { briefInputFrom } from '../src/llm/retrieve';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from '../tests/helpers/memory-handover';
import { northwindPage, northwindPages } from '../tests/helpers/northwind-pages';
import { MemoryKv } from '../tests/helpers/memory-kv';
import { MemoryStore } from '../tests/helpers/memory-store';
import type { Check } from './score';

export const DRAFT_THRESHOLDS = {
  citations: 1,
  missingNoted: 1,
  briefs: 1,
  idempotency: 1,
  retryCapFromPage: 1,
};
const DIR = 'tests/fixtures/briefs';

export interface BriefCase {
  unit: string;
  provenance: string;
  attempts: number;
  proposed: number;
  shown: number;
  shownVerified: number;
  /** Shown decisions that cite a section of a linked page. */
  pageCited: number;
  /** A shown, verified decision states the retry cap ("4 attempts") and cites a page section. */
  capFromPage: boolean;
  dropped: string[];
  /** The shown brief states every missing source (null: nothing was missing). */
  missingNoted: boolean | null;
  /** Whether the model also said so in its own text (informational). */
  modelNoted: boolean | null;
  costUsd: number;
}

export interface WriteCase {
  name: string;
  pass: boolean;
  detail: string;
}

export interface DraftEvaluation {
  checks: Check[];
  briefs: BriefCase[];
  writes: WriteCase[];
  pass: boolean;
}

const check = (name: string, hit: number, of: number, threshold: number, detail: string): Check => {
  const value = of ? Math.round((hit / of) * 100) / 100 : 1;
  return { name, value, threshold, pass: value >= threshold, detail: `${hit}/${of}. ${detail}` };
};

async function briefCases(teams: Record<string, { snap: Snapshot }>): Promise<BriefCase[]> {
  const out: BriefCase[] = [];
  for (const f of readdirSync(DIR)
    .filter((x) => x.endsWith('.json'))
    .sort()) {
    const rec = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as Recording;
    const snap = Object.values(teams).find((t) =>
      t.snap.workItems.some((w) => w.id === rec.unit),
    )?.snap;
    if (!snap) throw new Error(`${f}: ${rec.unit} is not in the fixture`);
    // Linked pages as the seed wrote them: the brief reads them since the Step 4 scopes.
    const { input } = briefInputFrom(
      snap,
      rec.unit,
      '',
      northwindPages(snap.pages.map((p) => p.id)),
    );
    const r = await generateBrief(recordedModel(rec), input);
    const sources = sourcesOf(input);
    const shown = r.brief?.decisions ?? [];
    // Re-verified here, independently of the verifier that chose them.
    const verified = shown.filter((d) => {
      const c = sources.get(d.commentId);
      return c !== undefined && overlap(d.text, c.text) >= MIN_OVERLAP;
    });
    const text = r.brief
      ? [r.brief.summary, ...r.brief.openQuestions, ...r.brief.risks].join(' ').toLowerCase()
      : '';
    out.push({
      unit: rec.unit,
      // The label up to the first ": " ("synthetic", or "live <when>, <version>, <model>, …").
      provenance: rec.provenance.split(': ')[0] ?? rec.provenance,
      attempts: r.attempts.length,
      proposed: r.attempts.reduce((n, a) => n + a.dropped.length, 0) + shown.length,
      shown: shown.length,
      shownVerified: verified.length,
      pageCited: shown.filter((d) => sources.get(d.commentId)?.kind === 'page').length,
      capFromPage: verified.some(
        (d) => sources.get(d.commentId)?.kind === 'page' && /\b(4|four) attempts\b/i.test(d.text),
      ),
      dropped: r.attempts.flatMap((a) => a.dropped.map((d) => d.why)),
      missingNoted: input.missing.length
        ? input.missing.every((m) => r.brief?.notIncluded.includes(m) ?? false)
        : null,
      modelNoted: input.missing.length ? /not (yet )?included/.test(text) : null,
      costUsd: r.costUsd,
    });
  }
  return out;
}

/** The one write through HandoverService, on a lead's stored scan of the fixture. */
async function writeCases(
  team: { snap: Snapshot; report: TeamReport },
  settings: EngineSettings,
  now: string,
): Promise<WriteCase[]> {
  const report = structuredClone(team.report);
  const picks = picksForReport(team.snap, report.ranked, { settings, now });
  for (const row of report.ranked) row.pick = picks[row.id];
  // The fixture has no Jira keys; on the seeded site this epic is PAY-1 (docs/parity.md).
  const billing = report.ranked.find((r) => r.id === 'nw:item:billing-retries');
  if (billing) billing.key = 'PAY-1';
  const project = { id: 'eval', key: 'PAY' };
  const scans = new MemoryStore();
  await scans.putReport(
    { viewer: 'lead', projectId: project.id },
    {
      scanId: 'eval',
      report,
      reused: 0,
      sample: false,
    },
  );
  const plans = new MemoryPlans();
  const jira = new MemoryJira();
  let clock = new Date(now);
  const svc = new HandoverService({
    scans,
    consents: new MemoryConsents(),
    plans,
    briefs: new MemoryBriefs(),
    model: () => Promise.reject(new Error('no model in the write eval')),
    description: async () => '',
    page: async (id) => northwindPage(id),
    pageComments: async () => [],
    jira,
    kv: new MemoryKv(),
    now: () => clock,
  });
  const unit = 'nw:item:billing-retries';
  const row = allScores(report).find((s) => s.id === unit);
  const best = row?.pick?.candidates.find((c) => c.status === 'eligible');
  const backup = best?.id ?? '';
  const create = (who = backup) => svc.createPlan('lead', project, unit, who);
  const cases: WriteCase[] = [];
  const add = (name: string, pass: boolean, detail: string) => cases.push({ name, pass, detail });

  const first = await create();
  add(
    'First request creates the plan',
    first.status === 'created',
    `${first.status === 'error' ? first.error : first.status}; ${plans.rows.size} row`,
  );
  const again = await create();
  add(
    'The same request again says "already done"',
    again.status === 'already done' && plans.rows.size === 1,
    `${again.status}; ${plans.rows.size} row`,
  );
  add(
    'The plan is one Jira item: a child task of the epic, and a repeat adds none',
    first.status === 'created' &&
      first.jira.state === 'created' &&
      first.jira.kind === 'task' &&
      again.status === 'already done' &&
      again.jira?.issueKey === first.jira.issueKey &&
      jira.created.length === 1,
    `${first.status === 'created' ? `${first.jira.state} ${first.jira.kind} ${first.jira.issueKey}` : 'no plan'}; ${jira.created.length} Jira item`,
  );
  // The next day's plan for the same item and backup links the open handover: one in Jira.
  clock = new Date(clock.getTime() + 86_400_000);
  const nextDay = await create();
  add(
    'A new day’s plan for the same item and backup links the open Jira handover',
    nextDay.status === 'created' &&
      nextDay.jira.reused === true &&
      first.status === 'created' &&
      nextDay.jira.issueKey === first.jira.issueKey &&
      jira.created.length === 1,
    `${nextDay.status === 'created' ? `${nextDay.jira.issueKey}${nextDay.jira.reused ? ' linked' : ''}` : nextDay.status}; ${plans.rows.size} rows, ${jira.created.length} Jira item`,
  );
  // That handover is then done in Jira, so the next plan needs a new item. Its write fails
  // (the response is lost after Jira created it); Retry finds it by its label.
  for (const c of jira.created) c.done = true;
  clock = new Date(clock.getTime() + 86_400_000);
  jira.loseResponseOnce = true;
  const lost = await create();
  const retried =
    lost.status === 'error' ? lost : await svc.retryJira('lead', project, lost.plan.id);
  add(
    'A failed Jira write is recorded, and Retry never duplicates the Jira item',
    lost.status === 'created' &&
      lost.jira.state === 'failed' &&
      retried.status === 'already done' &&
      retried.jira?.state === 'created' &&
      jira.created.length === 2,
    `${lost.status === 'created' ? lost.jira.state : lost.status} → ${retried.status === 'error' ? retried.error : retried.jira?.state}; ${jira.created.length} Jira items for 2 plans`,
  );
  clock = new Date(clock.getTime() + 86_400_000);
  plans.raceOnce = true;
  const race = await create();
  add(
    'A lost insert race is "already done" only because the row exists',
    race.status === 'already done' && plans.rows.size === 4,
    `${race.status}; ${plans.rows.size} rows (next day, the other insert won)`,
  );
  const over = row?.pick?.candidates.find((c) => c.status !== 'eligible');
  const refused = await create(over?.id ?? 'nw:person:nobody');
  add(
    'An ineligible backup is refused and nothing is written',
    refused.status === 'error' && plans.rows.size === 4,
    `${refused.status}; ${plans.rows.size} rows`,
  );
  add(
    'The plan carries the backup, steps, requester and time',
    first.status === 'created' &&
      first.plan.steps.length >= 3 &&
      first.plan.requestedBy === 'lead' &&
      first.plan.backupName === best?.name,
    first.status === 'created'
      ? `${first.plan.id.split('|')[0]} → ${first.plan.backupName}, ${first.plan.steps.length} steps`
      : 'no plan',
  );
  return cases;
}

export async function evaluateDraft(
  teams: Record<string, { snap: Snapshot; report: TeamReport }>,
  settings: EngineSettings,
  now: string,
  th = DRAFT_THRESHOLDS,
): Promise<DraftEvaluation> {
  const briefs = await briefCases(teams);
  const payments = teams.payments;
  if (!payments) throw new Error('no payments team');
  const writes = await writeCases(payments, settings, now);
  const sum = (f: (b: BriefCase) => number) => briefs.reduce((n, b) => n + f(b), 0);
  const noted = briefs.filter((b) => b.missingNoted !== null);
  // Recordings made with the page readable (Step 4 on): those that cite any page section.
  const paged = briefs.filter((b) => b.unit === 'nw:item:billing-retries' && b.pageCited > 0);
  const checks = [
    check(
      'Brief citations shown that verify',
      sum((b) => b.shownVerified),
      sum((b) => b.shown),
      th.citations,
      'Every decision shown cites a comment or page section that exists and shares ≥ 30% of its terms.',
    ),
    check(
      'PAY-1 briefs with page sources that state the retry cap from the page',
      paged.filter((b) => b.capFromPage).length,
      paged.length,
      th.retryCapFromPage,
      'Billing retries briefs whose recording cites the linked page: the cap (4 attempts over 72 hours) is a decision cited to the page’s decision section and verified.',
    ),
    check(
      'Briefs that say what is not included',
      noted.filter((b) => b.missingNoted).length,
      noted.length,
      th.missingNoted,
      'Stated by the app from retrieval: a linked page that could not be read. Linked pages are read since the Step 4 scopes.',
    ),
    check(
      'Recordings that yield a brief',
      briefs.filter((b) => b.shown > 0).length,
      briefs.length,
      th.briefs,
      'Within the one retry.',
    ),
    check(
      'Handover plan write rules',
      writes.filter((w) => w.pass).length,
      writes.length,
      th.idempotency,
      'Idempotent by row existence (D5); one open Jira handover per item and backup, across days; a retry finds its item by label.',
    ),
  ];
  return { checks, briefs, writes, pass: checks.every((c) => c.pass) };
}

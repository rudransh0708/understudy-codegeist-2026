// The second org and the baselines (Step 5 A.5, corrections 2–3): Harbor Logistics is scored
// against a ground truth committed before the engine ran on it, and both orgs are compared to
// simple baselines that choose from the same candidate pool. Harbor's results are reported, not
// gated: a blind truth that the engine misses is a finding, not a build failure.
import { FixtureGraphSource } from '../src/adapters/fixture';
import { allScores, analyzeTeam, type TeamReport } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import { pickUnderstudies } from '../src/engine/pick';
import type { EngineSettings } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { collectSnapshot } from '../src/scan/collect';
import { evaluateBaselines, type BaselineEvaluation, type BaselineTruth } from './baselines';
import { keyOf } from './score';

export type Teams = Record<string, { snap: Snapshot; report: TeamReport }>;

export async function scoreOrg(
  fixture: GraphSnapshot,
  teams: { key: string; teamId: string }[],
  settings: EngineSettings,
  ref: Date,
): Promise<Teams> {
  const out: Teams = {};
  for (const t of teams) {
    const src = new FixtureGraphSource(fixture, ref);
    const snap = await collectSnapshot(
      src,
      { teamId: t.teamId },
      { fetchedAt: ref.toISOString(), referenceDate: src.referenceDate },
    );
    out[t.key] = { snap, report: analyzeTeam(snap, settings) };
  }
  return out;
}

export interface HarborTruth extends BaselineTruth {
  low: string[];
  notRanked: string[];
  broadcasters: string[];
  overCapacity: string[];
  r7: Record<string, number>;
  backups: { team: string; id: string; understudy: string; reason: string }[];
}

export interface OrgCheck {
  name: string;
  expected: string;
  got: string;
  pass: boolean;
}

/** Harbor: every expectation of its blind ground truth, as expected vs got. */
export function checkHarbor(
  teams: Teams,
  truth: HarborTruth,
  settings: EngineSettings,
  now: string,
): OrgCheck[] {
  const checks: OrgCheck[] = [];
  const add = (name: string, expected: unknown, got: unknown) =>
    checks.push({
      name,
      expected: String(expected),
      got: String(got),
      pass: String(expected) === String(got),
    });
  for (const [team, t] of Object.entries(teams)) {
    const rows = allScores(t.report);
    const label = (k: string) => rows.find((r) => keyOf(r.id) === k)?.label ?? 'not ranked';
    const high = rows
      .filter((r) => r.label === 'high')
      .sort((a, b) => b.F - a.F)
      .map((r) => keyOf(r.id))
      .filter((k) => !k.includes('-runbook') && !k.includes('-notes'));
    add(
      `${team}: high items, most fragile first`,
      (truth.high[team] ?? []).join(', '),
      high.join(', '),
    );
    add(`${team}: R6 (one absence stalls work)`, truth.r6[team], t.report.critical.value);
    add(`${team}: R7 (classic truck factor)`, truth.r7[team], t.report.classic.value);
    for (const k of truth.low.filter((x) => rows.some((r) => keyOf(r.id) === x)))
      add(`${team}: ${k} is low`, 'low', label(k));
    for (const k of truth.notRanked)
      if (team === 'ware') add(`${k} not ranked`, 'not ranked', label(k));
  }
  const anyTeam = Object.values(teams)[0];
  if (anyTeam) {
    add(
      'Broadcasters',
      truth.broadcasters.join(', '),
      anyTeam.report.broadcasters.map((b) => keyOf(b.id)).join(', '),
    );
    const knowers = Object.values(teams).flatMap((t) =>
      allScores(t.report).flatMap((r) => r.knowers.map((k) => keyOf(k.id))),
    );
    add('Bot is never a knower', 'false', knowers.includes('harbor-bot'));
  }
  for (const b of truth.backups) {
    const t = teams[b.team];
    const row = t && allScores(t.report).find((r) => keyOf(r.id) === b.id);
    const got = row
      ? pickUnderstudies(
          t.snap,
          row.id,
          row.knowers.map((k) => k.id),
          { settings, now },
        )
          .candidates.filter((c) => c.status === 'eligible')
          .map((c) => keyOf(c.id))
      : [];
    checks.push({
      name: `Backup for ${b.id}`,
      expected: b.understudy,
      got: got.slice(0, 3).join(' > ') || 'none',
      pass: got[0] === b.understudy,
    });
    if (truth.overCapacity.length) {
      const all = row
        ? pickUnderstudies(
            t.snap,
            row.id,
            row.knowers.map((k) => k.id),
            { settings, now, top: 100 },
          ).candidates
        : [];
      for (const id of truth.overCapacity) {
        const c = all.find((x) => keyOf(x.id) === id);
        if (c && c.status !== 'over capacity')
          add(`${id} over capacity on ${b.id}`, 'over capacity', c.status);
      }
    }
  }
  return checks;
}

/** Northwind's ground truth (seed/ground-truth.json) in the shape the baselines score. */
export function northwindBaselineTruth(t: {
  teams: { key: string }[];
  items: unknown[];
  busFactors: { team: string; critical: { value: unknown } }[];
}): BaselineTruth {
  const items = t.items as {
    id: string;
    team: string;
    live: boolean;
    fragility: string;
    understudy?: string | null;
  }[];
  return {
    backups: items
      .filter((i) => i.understudy)
      .map((i) => ({ team: i.team, id: i.id, understudy: i.understudy as string })),
    high: Object.fromEntries(
      t.teams.map((x) => [
        x.key,
        items.filter((i) => i.team === x.key && i.live && i.fragility === 'high').map((i) => i.id),
      ]),
    ),
    r6: Object.fromEntries(t.busFactors.map((b) => [b.team, b.critical.value as number | null])),
  };
}

export function baselines(
  org: string,
  teams: Teams,
  truth: BaselineTruth,
  settings: EngineSettings,
  now: string,
): BaselineEvaluation {
  return evaluateBaselines(org, teams, truth, settings, now);
}

export function orgsMarkdown(harbor: OrgCheck[], evals: BaselineEvaluation[]): string[] {
  const passed = harbor.filter((c) => c.pass).length;
  const lines = [
    '',
    '## Second org: Harbor Logistics (blind ground truth)',
    '',
    'Freight routing and a warehouse, two teams, a broadcaster, a bot and one person over the',
    'overload cap ([org](../tests/fixtures/harbor/org.ts)). Its',
    '[ground truth](../tests/fixtures/harbor/ground-truth.json) was written from the design and',
    'the documented rules and committed on its own before the engine ever ran on Harbor (commit',
    '`e36b3ba`). Results are reported here, not gated: a miss is a finding, and the truth is',
    'never edited to match.',
    '',
    `**${passed} of ${harbor.length} expectations met.**`,
    '',
    '| Expectation | Expected | Got | |',
    '| --- | --- | --- | --- |',
    ...harbor.map((c) => `| ${c.name} | ${c.expected} | ${c.got} | ${c.pass ? '✅' : '❌'} |`),
    '',
    'What the misses mean (analysis written after the run; the truth file is unchanged):',
    '',
    '- **Label printing is medium (F 0.20), not high.** Hamid’s single edit gives him 18% of the',
    '  knowledge: below the 20% knower line, but enough that K = 1.43, so F = 0.35 × 0.57. The',
    '  truth assumed a small contribution leaves K ≈ 1. The engine is arguably right that a task',
    '  someone else has touched is less fragile; we did not change either.',
    '- **Route optimizer: Greta first, Carmen second.** Greta owns the dock-scheduling API the',
    '  optimizer relates to; personalized PageRank weighs that link more than Carmen’s one edit on',
    '  a child, and the same-team bonus (+0.25) did not close the gap. Carmen is still offered',
    '  (top-3). Whether a cross-team owner of a dependency is the better backup is a judgement',
    '  call; the truth said the teammate.',
    '',
    '## Baselines: Understudy vs simple rules',
    '',
    'Every PICK method chooses from the **same candidate pool** as Understudy: no current',
    'knowers, no broadcasters, only people who do work in the team, under the overload cap, not',
    'recently declined. Only the ranking differs. "Tied top" counts cases where two or more',
    'people share the top score, so the first place is arbitrary.',
    '',
  ];
  for (const e of evals) {
    lines.push(
      `### ${e.org}`,
      '',
      '| PICK method | Top-1 | Top-3 | Cases | Tied top |',
      '| --- | --- | --- | --- | --- |',
      ...e.pick.map((r) => `| ${r.method} | ${r.top1} | ${r.top3} | ${r.cases} | ${r.tiedTop} |`),
      '',
      '| FIND method | Most fragile item ranked first | Share of high items found |',
      '| --- | --- | --- |',
      ...e.find.map((r) => `| ${r.method} | ${r.top1} teams | ${r.precisionHigh} |`),
      '',
      '| Team | One absence stalls work (R6) | Expected R6 | Classic truck factor (R7) |',
      '| --- | --- | --- | --- |',
      ...e.teamSignal.map((r) => `| ${r.team} | ${r.r6 ?? '–'} | ${r.truthR6 ?? '–'} | ${r.r7} |`),
      '',
    );
  }
  const ties = evals.flatMap((e) => e.ties);
  lines.push(
    ties.length
      ? `**Where a baseline ties or beats Understudy:** ${ties.join('; ')}.`
      : '**No baseline ties or beats Understudy** on top-1, top-3 or high-item precision.',
    '',
    'Note: an earlier version of baseline (i) chose from everyone in the team, not PICK’s pool,',
    'and scored 0: it almost always returned the broadcaster, who comments on everything most',
    'recently. That comparison was unfair and is replaced by the one above.',
    '',
    'R7 (classic truck factor) is a team-level number: it says how many people can leave before',
    'most weighted work is orphaned. R6 says whether one absence stalls critical work. Where R7',
    'is 2 or 3 and R6 is 1, the classic number would have said the team is safe.',
    '',
  );
  return lines;
}

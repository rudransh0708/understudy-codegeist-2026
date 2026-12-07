// Scores engine reports against seed/ground-truth.json (quality bar 3). Pure: no IO.
import { allScores, type ItemScore, type TeamReport } from '../src/engine/analyze';

export interface TruthItem {
  id: string;
  title: string;
  team: string;
  live: boolean;
  goalLinked: boolean;
  dueOffsetDays: number | null;
  knowers: string[];
  dampened: string[];
  fragility: 'high' | 'medium' | 'low';
}
export interface Truth {
  people: { key: string; name: string }[];
  items: TruthItem[];
  busFactors: {
    team: string;
    critical: { value: number; orphanedBy: string[] };
    classic: { value: number; removed: string[]; orphanedShare: number; totalWeight: number };
  }[];
  absences: { id: string; out: string[]; stalls: string[] }[];
}

/** Fixture ids are nw:<kind>:<key>; the ground truth uses the bare key. */
export const keyOf = (id: string) => id.split(':').pop() ?? id;

export interface Thresholds {
  top1: number;
  precisionHigh: number;
  recallHigh: number;
  precisionFragile: number;
  recallFragile: number;
  labelAccuracy: number;
  knowerMatch: number;
  reasonChecks: number;
  standaloneRanked: number;
  liveTop1: number;
}

/** Proposed in docs/evaluation.md. The bus factors must match exactly. */
export const THRESHOLDS: Thresholds = {
  top1: 1,
  precisionHigh: 0.83,
  recallHigh: 0.83,
  precisionFragile: 0.77,
  recallFragile: 0.77,
  labelAccuracy: 0.9,
  knowerMatch: 1,
  reasonChecks: 1,
  standaloneRanked: 1,
  liveTop1: 1,
};

export interface Check {
  name: string;
  value: number;
  threshold: number;
  pass: boolean;
  detail: string;
}

export interface Evaluation {
  checks: Check[];
  busFactors: {
    team: string;
    r6: { expected: number; got: number | null; groups: string[] };
    r7: { expected: string; got: string };
    pass: boolean;
  }[];
  ranking: { rank: number; key: string; title: string; F: number; label: string; truth: string }[];
  reasonFailures: string[];
  knowerMismatches: { key: string; truth: string[]; engine: string[] }[];
  absences: { id: string; expected: string[]; got: string[]; pass: boolean }[];
  pass: boolean;
}

const precisionRecall = (ranked: string[], relevant: Set<string>, k: number) => {
  const top = ranked.slice(0, k);
  const hits = top.filter((id) => relevant.has(id)).length;
  return {
    precision: top.length ? hits / top.length : 0,
    recall: relevant.size ? hits / relevant.size : 1,
  };
};

const check = (name: string, value: number, threshold: number, detail: string): Check => ({
  name,
  value: Math.round(value * 1000) / 1000,
  threshold,
  pass: value >= threshold,
  detail,
});

/** Reason checks: names every knower, never calls a broadcaster a knower, states goal/due/doc. */
export function reasonProblems(s: ItemScore, t: TruthItem, truth: Truth): string[] {
  const first = (key: string) => truth.people.find((p) => p.key === key)?.name.split(' ')[0] ?? key;
  const problems: string[] = [];
  const knowledgePart = s.reasons[0] ?? '';
  for (const k of s.knowers)
    if (!knowledgePart.includes(k.name)) problems.push(`does not name knower ${k.name}`);
  for (const d of t.dampened)
    if (s.knowers.some((k) => k.name === first(d)))
      problems.push(`calls broadcaster ${first(d)} a knower`);
  if (t.goalLinked && !/linked to goal '/.test(s.reason)) problems.push('misses the goal link');
  if (
    t.dueOffsetDays !== null &&
    t.dueOffsetDays <= 14 &&
    !/due in \d+ days|overdue|due today/.test(s.reason)
  )
    problems.push('misses the due date');
  return problems.map((p) => `${t.id}: ${p}`);
}

/** A live work item without an epic, from the fixture: the truth tracks epics and pages only. */
export interface StandaloneItem {
  key: string;
  team: string;
}

export function evaluate(
  reports: Record<string, TeamReport>,
  truth: Truth,
  standalone: readonly StandaloneItem[] = [],
  /** The same teams under live conditions (see eval/run.ts); top-1 must hold there too. */
  liveLike: Record<string, TeamReport> = {},
  th = THRESHOLDS,
): Evaluation {
  // Pages attached to an item are scored on their own, so the truth's page rows still check.
  const all: ItemScore[] = Object.values(reports)
    .flatMap((r) => allScores(r))
    .sort((a, b) => b.F - a.F || a.title.localeCompare(b.title));
  const byKey = new Map(all.map((s) => [keyOf(s.id), s]));
  const live = truth.items.filter((i) => i.live);
  const truthByKey = new Map(truth.items.map((i) => [i.id, i]));
  const ranked = all.map((s) => keyOf(s.id));

  const high = new Set(live.filter((i) => i.fragility === 'high').map((i) => i.id));
  const fragile = new Set(live.filter((i) => i.fragility !== 'low').map((i) => i.id));
  const ph = precisionRecall(ranked, high, high.size);
  const pf = precisionRecall(ranked, fragile, fragile.size);

  // Top-1 per team.
  const top1Of = (rs: Record<string, TeamReport>) =>
    Object.entries(rs).map(([team, r]) => {
      const want = live
        .filter((i) => i.team === team && i.fragility === 'high')
        .sort(
          (a, b) =>
            Number(b.goalLinked) - Number(a.goalLinked) ||
            (a.dueOffsetDays ?? 99) - (b.dueOffsetDays ?? 99),
        )[0]?.id;
      return { team, want, got: r.ranked[0] ? keyOf(r.ranked[0].id) : undefined };
    });
  const top1 = top1Of(reports);
  const liveTop1 = top1Of(liveLike);

  const labelHits = live.filter((i) => byKey.get(i.id)?.label === i.fragility).length;
  const knowerMismatches = live
    .map((i) => ({
      key: i.id,
      truth: [...i.knowers].sort(),
      engine: (byKey.get(i.id)?.knowers ?? []).map((k) => keyOf(k.id)).sort(),
    }))
    .filter((m) => m.truth.join() !== m.engine.join());

  const reasonFailures = live
    .filter((i) => i.fragility !== 'low')
    .flatMap((i) => {
      const s = byKey.get(i.id);
      return s ? reasonProblems(s, i, truth) : [`${i.id}: not ranked`];
    });
  const reasonTotal = live.filter((i) => i.fragility !== 'low').length;
  const reasonFailedItems = new Set(reasonFailures.map((f) => f.split(':')[0])).size;

  const busFactors = truth.busFactors.map((b) => {
    const r = reports[b.team];
    const groups = (r?.critical.groups ?? []).map((g) =>
      g.people.map((p) => keyOf(p.id)).join('+'),
    );
    const expected7 = `${b.classic.value} (${b.classic.removed.join(', ')}; ${b.classic.orphanedShare})`;
    const got7 = r
      ? `${r.classic.value} (${r.classic.removed.map((m) => keyOf(m.id)).join(', ')}; ${r.classic.orphanedShare})`
      : 'missing';
    const r6ok =
      r?.critical.value === b.critical.value && groups.includes(b.critical.orphanedBy.join('+'));
    return {
      team: b.team,
      r6: { expected: b.critical.value, got: r?.critical.value ?? null, groups },
      r7: { expected: expected7, got: got7 },
      pass: r6ok && expected7 === got7,
    };
  });

  // Absence scenarios (informational until the Step 4 simulator): live tracked items whose
  // every knower is out.
  const absences = truth.absences.map((a) => {
    const got = all
      .filter(
        (s) =>
          truthByKey.has(keyOf(s.id)) &&
          s.knowers.length &&
          s.knowers.every((k) => a.out.includes(keyOf(k.id))),
      )
      .map((s) => keyOf(s.id))
      .sort();
    return {
      id: a.id,
      expected: [...a.stalls].sort(),
      got,
      pass: got.join() === [...a.stalls].sort().join(),
    };
  });

  // Standalone items are ranked in their team, with a reason that names their knower.
  const standaloneOk = standalone.filter((x) => {
    const s = reports[x.team]?.ranked.find((r) => keyOf(r.id) === x.key);
    return !!s && s.knowers.every((k) => (s.reasons[0] ?? '').includes(k.name)) && !!s.reason;
  });

  const checks = [
    check(
      'Top-1 fragile item per team',
      top1.filter((t) => t.want === t.got).length / top1.length,
      th.top1,
      top1.map((t) => `${t.team}: ${t.got} (expected ${t.want})`).join('; '),
    ),
    check(
      `Precision@${high.size} (high)`,
      ph.precision,
      th.precisionHigh,
      `${high.size} high items in the truth`,
    ),
    check(`Recall@${high.size} (high)`, ph.recall, th.recallHigh, ''),
    check(
      `Precision@${fragile.size} (high + medium)`,
      pf.precision,
      th.precisionFragile,
      `${fragile.size} fragile items`,
    ),
    check(`Recall@${fragile.size} (high + medium)`, pf.recall, th.recallFragile, ''),
    check(
      'Label accuracy (high/medium/low)',
      labelHits / live.length,
      th.labelAccuracy,
      `${labelHits}/${live.length} live items`,
    ),
    check(
      'Knower sets match',
      (live.length - knowerMismatches.length) / live.length,
      th.knowerMatch,
      knowerMismatches
        .map((m) => `${m.key}: truth ${m.truth.join('+')}, engine ${m.engine.join('+')}`)
        .join('; ') || 'all match',
    ),
    check(
      'Reason checks (high + medium items)',
      (reasonTotal - reasonFailedItems) / reasonTotal,
      th.reasonChecks,
      reasonFailures.join('; ') || 'all pass',
    ),
    check(
      'Standalone work items ranked with a reason',
      standalone.length ? standaloneOk.length / standalone.length : 1,
      th.standaloneRanked,
      `${standaloneOk.length}/${standalone.length} live items without an epic`,
    ),
    check(
      'Top-1 under live conditions',
      liveTop1.length ? liveTop1.filter((t) => t.want === t.got).length / liveTop1.length : 0,
      th.liveTop1,
      liveTop1.map((t) => `${t.team}: ${t.got} (expected ${t.want})`).join('; '),
    ),
  ];
  return {
    checks,
    busFactors,
    ranking: all.map((s, i) => ({
      rank: i + 1,
      key: keyOf(s.id),
      title: s.title,
      F: s.F,
      label: s.label,
      truth: truthByKey.get(keyOf(s.id))?.fragility ?? '—',
    })),
    reasonFailures,
    knowerMismatches,
    absences,
    pass: checks.every((c) => c.pass) && busFactors.every((b) => b.pass),
  };
}

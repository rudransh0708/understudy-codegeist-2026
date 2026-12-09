// Understudy vs simple rules a team might use instead, scored on the same ground truth
// (Step 5 Part A.5). If a baseline ties or beats us anywhere, the table says so.
//   PICK (i)  backup = the most recent person to touch the item (assignee / last committer),
//             other than its knowers.
//   PICK (ii) backup = the most active person in the team's spaces, other than the knowers.
//   FIND (iii) fragility = the number of distinct assignees (fewer = more fragile), the usual
//             "who is on it" view; and R7 (the classic truck factor) as the team-wide signal.
import { allScores, type TeamReport } from '../src/engine/analyze';
import { pickUnderstudies } from '../src/engine/pick';
import { buildScope } from '../src/engine/scope';
import type { EngineSettings } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { keyOf, type Truth } from './score';
import type { PickTruth } from './pick';

export interface BaselineRow {
  method: string;
  top1: number;
  top3: number;
  cases: number;
}

export interface FindRow {
  method: string;
  /** Teams whose most fragile item (by the ground truth) is ranked first. */
  top1: string;
  /** High-fragility items found in the top k (k = how many the truth labels high). */
  precisionHigh: number;
}

export interface BaselineEvaluation {
  pick: BaselineRow[];
  find: FindRow[];
  teamSignal: { team: string; r7: number; r6: number; truthR6: number }[];
  /** Where a baseline matched or beat Understudy (empty if none). */
  ties: string[];
}

type Teams = Record<string, { snap: Snapshot; report: TeamReport }>;

const round = (x: number) => Math.round(x * 100) / 100;

function unitItems(snap: Snapshot) {
  const scope = buildScope(snap);
  return {
    scope,
    itemsOf: new Map(scope.allUnits.map((u) => [u.id, new Set([u.id, ...u.itemIds])])),
  };
}

/** People ranked by a score over the unit (or the whole team), knowers and bots excluded. */
function ranked(snap: Snapshot, exclude: Set<string>, score: (id: string) => number) {
  const { scope } = unitItems(snap);
  return [...scope.pool.keys()]
    .filter((id) => !exclude.has(id))
    .map((id) => ({ id, s: score(id) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.id.localeCompare(b.id))
    .map((x) => x.id);
}

export function evaluateBaselines(
  teams: Teams,
  truth: Truth & PickTruth,
  settings: EngineSettings,
  now: string,
): BaselineEvaluation {
  type Item = Truth['items'][number] & PickTruth['items'][number];
  const cases = (truth.items as Item[]).filter((i) => i.understudy);
  const methods: Record<string, (team: string, key: string) => string[]> = {
    'Understudy (personalized PageRank + same team − workload)': (team, key) => {
      const t = teams[team];
      const row = t && allScores(t.report).find((s) => keyOf(s.id) === key);
      if (!t || !row) return [];
      return pickUnderstudies(
        t.snap,
        row.id,
        row.knowers.map((k) => k.id),
        { settings, now },
      )
        .candidates.filter((c) => c.status === 'eligible')
        .map((c) => c.id);
    },
    '(i) Most recent person on the item': (team, key) => {
      const t = teams[team];
      const row = t && allScores(t.report).find((s) => keyOf(s.id) === key);
      if (!t || !row) return [];
      const items = unitItems(t.snap).itemsOf.get(row.id) ?? new Set<string>();
      const latest = new Map<string, number>();
      for (const e of t.snap.edges)
        if (items.has(e.targetId))
          latest.set(e.personId, Math.max(latest.get(e.personId) ?? 0, Date.parse(e.at) || 1));
      return ranked(t.snap, new Set(row.knowers.map((k) => k.id)), (id) => latest.get(id) ?? 0);
    },
    '(ii) Most active person in the team’s spaces': (team, key) => {
      const t = teams[team];
      const row = t && allScores(t.report).find((s) => keyOf(s.id) === key);
      if (!t || !row) return [];
      const count = new Map<string, number>();
      for (const e of t.snap.edges) count.set(e.personId, (count.get(e.personId) ?? 0) + 1);
      return ranked(t.snap, new Set(row.knowers.map((k) => k.id)), (id) => count.get(id) ?? 0);
    },
  };
  const pick: BaselineRow[] = Object.entries(methods).map(([method, f]) => {
    let top1 = 0;
    let top3 = 0;
    for (const c of cases) {
      const got = f(c.team, c.id).map(keyOf);
      if (got[0] === c.understudy) top1++;
      if (got.slice(0, 3).includes(c.understudy as string)) top3++;
    }
    return {
      method,
      top1: round(top1 / cases.length),
      top3: round(top3 / cases.length),
      cases: cases.length,
    };
  });

  // FIND: Understudy's ranking vs "fewest assignees first".
  const find: FindRow[] = [];
  const findBy = (method: string, order: (team: string) => string[]) => {
    const firsts: string[] = [];
    let hits = 0;
    let wanted = 0;
    for (const team of Object.keys(teams)) {
      const high = truth.items.filter((i) => i.team === team && i.live && i.fragility === 'high');
      const top = high[0];
      const got = order(team);
      if (top && got[0] === top.id) firsts.push(team);
      wanted += high.length;
      hits += got.slice(0, high.length).filter((k) => high.some((h) => h.id === k)).length;
    }
    find.push({
      method,
      top1: `${firsts.length}/${Object.keys(teams).length}`,
      precisionHigh: round(hits / (wanted || 1)),
    });
  };
  findBy('Understudy (fragility F = I · min(1, max(0, 2 − K)))', (team) =>
    allScores(teams[team]?.report ?? { ranked: [] })
      .slice()
      .sort((a, b) => b.F - a.F)
      .map((s) => keyOf(s.id)),
  );
  findBy('(iii) Fewest distinct assignees first', (team) => {
    const t = teams[team];
    if (!t) return [];
    const { itemsOf } = unitItems(t.snap);
    const rows = allScores(t.report);
    const assignees = (id: string) =>
      new Set(
        t.snap.edges
          .filter((e) => e.type === 'assigned' && itemsOf.get(id)?.has(e.targetId))
          .map((e) => e.personId),
      ).size;
    // Rows in the report's own order break ties: the baseline has no other signal.
    return rows
      .map((r, i) => ({ k: keyOf(r.id), a: assignees(r.id), i }))
      .sort((x, y) => x.a - y.a || x.i - y.i)
      .map((x) => x.k);
  });

  const teamSignal = Object.entries(teams).map(([team, t]) => ({
    team: t.report.team.name,
    r7: t.report.classic.value,
    r6: t.report.critical.value ?? 0,
    truthR6: truth.busFactors.find((b) => b.team === team)?.critical.value ?? 0,
  }));

  const ours = pick[0];
  const ties = pick
    .slice(1)
    .filter((b) => ours && (b.top1 >= ours.top1 || b.top3 >= ours.top3))
    .map(
      (b) =>
        `${b.method}: top-1 ${b.top1}, top-3 ${b.top3} (Understudy ${ours?.top1}, ${ours?.top3})`,
    );
  const [usFind, ...baseFind] = find;
  for (const b of baseFind)
    if (usFind && b.precisionHigh >= usFind.precisionHigh)
      ties.push(
        `${b.method}: precision@high ${b.precisionHigh} (Understudy ${usFind.precisionHigh})`,
      );
  return { pick, find, teamSignal, ties };
}

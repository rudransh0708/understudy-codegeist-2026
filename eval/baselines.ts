// Understudy vs simple rules a team might use instead, scored on the same ground truth
// (Step 5 Part A.5). Every PICK method chooses from the SAME pool as Understudy (candidatePool:
// no knowers, no broadcasters, doers only, under the overload cap), so only the ranking differs.
// If a baseline ties or beats us anywhere, the table says so; ties at the top are counted.
//   PICK (i)  the most recent person on the item or a related item (issue link, parent/child,
//             a page documenting it): "whoever touched it last".
//   PICK (ii) the most active person in the team's spaces (most edges).
//   FIND (iii) fragility = the number of distinct assignees (fewer = more fragile).
import { allScores, type TeamReport } from '../src/engine/analyze';
import { candidatePool, pickUnderstudies } from '../src/engine/pick';
import type { EngineSettings } from '../src/engine/settings';
import { buildScope } from '../src/engine/scope';
import type { Snapshot } from '../src/engine/types';
import { keyOf } from './score';

export interface BaselineRow {
  method: string;
  top1: number;
  top3: number;
  cases: number;
  /** Cases where two or more people share the top score (the order between them is arbitrary). */
  tiedTop: number;
}

export interface FindRow {
  method: string;
  /** Teams whose most fragile item (by the ground truth) is ranked first. */
  top1: string;
  /** High-fragility items found in the top k (k = how many the truth labels high). */
  precisionHigh: number;
}

export interface BaselineEvaluation {
  org: string;
  pick: BaselineRow[];
  find: FindRow[];
  teamSignal: { team: string; r7: number; r6: number | null; truthR6: number | null }[];
  /** Where a baseline matched or beat Understudy (empty if none). */
  ties: string[];
}

/** What the baselines need to know, for any org: Northwind's ground truth or Orbit's. */
export interface BaselineTruth {
  /** Expected backups: team key, item key (keyOf), expected person key. */
  backups: { team: string; id: string; understudy: string }[];
  /** Per team, the live items the truth labels high fragility, most fragile first. */
  high: Record<string, string[]>;
  /** Per team, the expected critical bus factor (R6). */
  r6: Record<string, number | null>;
}

type Teams = Record<string, { snap: Snapshot; report: TeamReport }>;
type Ranking = { ids: string[]; tied: boolean };

const round = (x: number) => Math.round(x * 100) / 100;

/** Pool members ranked by `score` (higher first, zero dropped); `tied` if the top is shared. */
function rankBy(pool: string[], score: (id: string) => number): Ranking {
  const scored = pool
    .map((id) => ({ id, s: score(id) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.id.localeCompare(b.id));
  return {
    ids: scored.map((x) => x.id),
    tied: scored.length > 1 && scored[0]?.s === scored[1]?.s,
  };
}

export function evaluateBaselines(
  org: string,
  teams: Teams,
  truth: BaselineTruth,
  settings: EngineSettings,
  now: string,
): BaselineEvaluation {
  const opts = { settings, now };
  const context = (team: string, key: string) => {
    const t = teams[team];
    const row = t && allScores(t.report).find((s) => keyOf(s.id) === key);
    if (!t || !row) return null;
    const knowers = row.knowers.map((k) => k.id);
    return { t, row, knowers, pool: candidatePool(t.snap, row.id, knowers, opts) };
  };
  const methods: Record<string, (team: string, key: string) => Ranking> = {
    'Understudy (personalized PageRank + same team − workload)': (team, key) => {
      const c = context(team, key);
      if (!c) return { ids: [], tied: false };
      const cands = pickUnderstudies(c.t.snap, c.row.id, c.knowers, {
        ...opts,
        top: 100,
      }).candidates.filter((x) => x.status === 'eligible');
      return {
        ids: cands.map((x) => x.id),
        tied: cands.length > 1 && cands[0]?.score === cands[1]?.score,
      };
    },
    '(i) Most recent person on the item or a related item': (team, key) => {
      const c = context(team, key);
      if (!c) return { ids: [], tied: false };
      const latest = new Map<string, number>();
      for (const e of c.t.snap.edges)
        if (c.pool.related.has(e.targetId))
          latest.set(e.personId, Math.max(latest.get(e.personId) ?? 0, Date.parse(e.at) || 1));
      return rankBy(c.pool.ids, (id) => latest.get(id) ?? 0);
    },
    '(ii) Most active person in the team’s spaces': (team, key) => {
      const c = context(team, key);
      if (!c) return { ids: [], tied: false };
      const count = new Map<string, number>();
      for (const e of buildScope(c.t.snap).edges)
        count.set(e.personId, (count.get(e.personId) ?? 0) + 1);
      return rankBy(c.pool.ids, (id) => count.get(id) ?? 0);
    },
  };
  const cases = truth.backups;
  const pick: BaselineRow[] = Object.entries(methods).map(([method, f]) => {
    let top1 = 0;
    let top3 = 0;
    let tiedTop = 0;
    for (const c of cases) {
      const got = f(c.team, c.id);
      const keys = got.ids.map(keyOf);
      if (got.tied) tiedTop++;
      if (keys[0] === c.understudy) top1++;
      if (keys.slice(0, 3).includes(c.understudy)) top3++;
    }
    const n = cases.length || 1;
    return { method, top1: round(top1 / n), top3: round(top3 / n), cases: cases.length, tiedTop };
  });

  // FIND: Understudy's ranking vs "fewest assignees first".
  const find: FindRow[] = [];
  const findBy = (method: string, order: (team: string) => string[]) => {
    let firsts = 0;
    let hits = 0;
    let wanted = 0;
    for (const team of Object.keys(teams)) {
      const high = truth.high[team] ?? [];
      const got = order(team);
      if (high[0] && got[0] === high[0]) firsts++;
      wanted += high.length;
      hits += got.slice(0, high.length).filter((k) => high.includes(k)).length;
    }
    find.push({
      method,
      top1: `${firsts}/${Object.keys(teams).length}`,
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
    const scope = buildScope(t.snap);
    const itemsOf = new Map(scope.allUnits.map((u) => [u.id, new Set([u.id, ...u.itemIds])]));
    const assignees = (id: string) =>
      new Set(
        t.snap.edges
          .filter((e) => e.type === 'assigned' && itemsOf.get(id)?.has(e.targetId))
          .map((e) => e.personId),
      ).size;
    // Rows in the report's own order break ties: the baseline has no other signal.
    return allScores(t.report)
      .map((r, i) => ({ k: keyOf(r.id), a: assignees(r.id), i }))
      .sort((x, y) => x.a - y.a || x.i - y.i)
      .map((x) => x.k);
  });

  const teamSignal = Object.entries(teams).map(([team, t]) => ({
    team: t.report.team.name,
    r7: t.report.classic.value,
    r6: t.report.critical.value,
    truthR6: truth.r6[team] ?? null,
  }));

  const ours = pick[0];
  const ties = pick
    .slice(1)
    .filter((b) => ours && (b.top1 >= ours.top1 || b.top3 >= ours.top3))
    .map(
      (b) =>
        `${org}: ${b.method} top-1 ${b.top1}, top-3 ${b.top3} (Understudy ${ours?.top1}, ${ours?.top3})`,
    );
  const [usFind, ...baseFind] = find;
  for (const b of baseFind)
    if (usFind && b.precisionHigh >= usFind.precisionHigh)
      ties.push(
        `${org}: ${b.method} precision@high ${b.precisionHigh} (Understudy ${usFind.precisionHigh})`,
      );
  return { org, pick, find, teamSignal, ties };
}

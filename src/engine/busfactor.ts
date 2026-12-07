// Two bus factors on the same data (docs/northwind.md, "Two bus factors").
//
// R6, critical bus factor (primary): the smallest group of team members whose joint absence
// leaves at least one critical unit with no knower. Found exactly, by trying every group of size
// 1, 2, … (teams are small); every minimal group is reported with the units it would stall.
//
// R7, classic greedy truck factor (secondary, Avelino et al. 2016): repeatedly remove the member
// who knows the most not-yet-orphaned weight of the team's live units, until more than half of
// the total weight has no knower. Weight = base + goalLinked + dueSoon, as northwind.md defines.

export interface BusUnit {
  id: string;
  title: string;
  knowerIds: string[];
  critical: boolean;
  /** Higher I = shown first when naming what an absence stalls. */
  importance: number;
  classicWeight: number;
}

export interface Member {
  id: string;
  name: string;
}

export interface CriticalGroup {
  people: Member[];
  /** Critical units this group's absence stalls, most important first. */
  stalls: { id: string; title: string }[];
}

export interface CriticalBusFactor {
  /** Size of the smallest stalling group; null if no group up to `maxGroupSize` stalls anything. */
  value: number | null;
  /** Every group of that size that stalls something, the most damaging first. */
  groups: CriticalGroup[];
  criticalUnits: number;
  /** Critical units that already have no knower at all (nobody needs to be out). */
  alreadyUncovered: { id: string; title: string }[];
  /** Largest group size searched. */
  searchedUpTo: number;
}

export interface ClassicTruckFactor {
  value: number;
  removed: Member[];
  orphanedShare: number;
  totalWeight: number;
}

const orphaned = (u: BusUnit, out: ReadonlySet<string>) =>
  u.knowerIds.length > 0 && u.knowerIds.every((k) => out.has(k));

function* combinations<T>(xs: readonly T[], k: number, start = 0): Generator<T[]> {
  if (k === 0) {
    yield [];
    return;
  }
  for (let i = start; i <= xs.length - k; i++)
    for (const rest of combinations(xs, k - 1, i + 1)) yield [xs[i] as T, ...rest];
}

const byName = (a: Member, b: Member) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

export function criticalBusFactor(
  members: readonly Member[],
  units: readonly BusUnit[],
  maxGroupSize = 4,
): CriticalBusFactor {
  const critical = units.filter((u) => u.critical);
  const sortedMembers = [...members].sort(byName);
  const limit = Math.min(maxGroupSize, sortedMembers.length);
  const base = {
    criticalUnits: critical.length,
    alreadyUncovered: critical
      .filter((u) => !u.knowerIds.length)
      .map((u) => ({ id: u.id, title: u.title })),
    searchedUpTo: limit,
  };
  for (let k = 1; k <= limit; k++) {
    const groups: (CriticalGroup & { weight: number })[] = [];
    for (const group of combinations(sortedMembers, k)) {
      const out = new Set(group.map((m) => m.id));
      const stalls = critical
        .filter((u) => orphaned(u, out))
        .sort((a, b) => b.importance - a.importance || a.title.localeCompare(b.title));
      if (stalls.length)
        groups.push({
          people: group,
          stalls: stalls.map((u) => ({ id: u.id, title: u.title })),
          weight: stalls.reduce((n, u) => n + u.importance, 0),
        });
    }
    if (groups.length) {
      groups.sort(
        (a, b) =>
          b.weight - a.weight ||
          a.people
            .map((p) => p.name)
            .join()
            .localeCompare(b.people.map((p) => p.name).join()),
      );
      return {
        value: k,
        groups: groups.map(({ people, stalls }) => ({ people, stalls })),
        ...base,
      };
    }
  }
  return { value: null, groups: [], ...base };
}

export function classicTruckFactor(
  members: readonly Member[],
  units: readonly BusUnit[],
): ClassicTruckFactor {
  // As in the original algorithm, a unit with no knower at all counts as orphaned from the start.
  const isOrphan = (u: BusUnit) => u.knowerIds.every((k) => out.has(k));
  const total = units.reduce((n, u) => n + u.classicWeight, 0);
  const out = new Set<string>();
  const removed: Member[] = [];
  const orphanedWeight = () => units.filter(isOrphan).reduce((n, u) => n + u.classicWeight, 0);
  const candidates = [...members].sort(byName);
  while (total > 0 && orphanedWeight() <= total / 2 && removed.length < candidates.length) {
    const open = units.filter((u) => !isOrphan(u));
    const known = (m: Member) =>
      open.filter((u) => u.knowerIds.includes(m.id)).reduce((n, u) => n + u.classicWeight, 0);
    let best: Member | undefined;
    for (const m of candidates) if (!out.has(m.id) && (!best || known(m) > known(best))) best = m;
    if (!best) break;
    out.add(best.id);
    removed.push(best);
  }
  return {
    value: removed.length,
    removed,
    orphanedShare: total > 0 ? Math.round((orphanedWeight() / total) * 1000) / 1000 : 0,
    totalWeight: total,
  };
}

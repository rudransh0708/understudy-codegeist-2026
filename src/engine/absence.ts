// The absence simulator (Step 4, Part B): "if these people are out from → to, what stalls?"
//
// - Read from the last GOOD scan: its rows give each unit's knowers and F; nothing is rescored.
// - A unit stalls when it has knowers and every one of them is out (the R6 rule, for a chosen
//   group instead of the smallest one). Rows and their linked pages both count.
// - Stalled units are ranked by F. Due dates (the unit's own, its open children's, or, for a
//   page, the work it documents) that fall inside the window are listed.
// - Goals at risk: goals linked to a stalled unit, or to the work a stalled page documents.
// - The backup for each stalled unit is PICK with the absent people out (pickUnderstudies), so
//   the simulator, the item panel and Rovo can't disagree about who covers what.
import type { ItemScore, TeamReport } from './analyze';
import { allScores } from './analyze';
import { pickUnderstudies, type Candidate, type Consent } from './pick';
import { list } from './reasons';
import { buildScope } from './scope';
import type { EngineSettings } from './settings';
import type { Snapshot } from './types';

export interface AbsenceInput {
  /** Person ids. Several people can be out at once. */
  out: string[];
  /** YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
}

export interface DueInWindow {
  id: string;
  key: string | null;
  title: string;
  due: string;
}

export interface StalledUnit {
  id: string;
  key: string | null;
  title: string;
  kind: ItemScore['kind'];
  F: number;
  label: ItemScore['label'];
  knowers: string[];
  /** Due dates inside the window, earliest first. */
  dueInWindow: DueInWindow[];
  goals: string[];
  /** The best eligible backup with the absent people out, or null. */
  understudy: Pick<
    Candidate,
    'id' | 'name' | 'score' | 'sameTeam' | 'status' | 'consent' | 'reason' | 'plan' | 'newToWork'
  > | null;
  /** Shown when there is no eligible backup. */
  noSafeBackup: string | null;
  /** True when the backup is outside the absent people's teams. */
  crossTeam: boolean;
  /**
   * A page that documents another stalled row: the id of that row, so surfaces fold it under
   * the item as "+ linked doc", like the ranked list. Null for rows shown on their own.
   */
  foldedInto: string | null;
}

export interface AbsenceResult {
  out: { id: string; name: string }[];
  from: string;
  to: string;
  stalled: StalledUnit[];
  goalsAtRisk: { id: string; name: string; units: string[] }[];
  headline: string;
}

export interface AbsenceOptions {
  settings: EngineSettings;
  now: string;
  consents?: readonly Consent[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const inWindow = (d: string | null, from: string, to: string): d is string =>
  !!d && d >= from && d <= to;

/** "15 Dec" (the window is short; the year is in the inputs). */
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export function simulateAbsence(
  snapshot: Snapshot,
  report: Pick<TeamReport, 'ranked'>,
  input: AbsenceInput,
  opts: AbsenceOptions,
): AbsenceResult {
  const { from, to } = input;
  if (!DATE.test(from) || !DATE.test(to)) throw new Error('Dates must be YYYY-MM-DD');
  if (from > to) throw new Error('The absence must end on or after its first day');
  const scope = buildScope(snapshot);
  const out = [...new Set(input.out)];
  if (!out.length) throw new Error('Choose at least one person who is out');
  const unknown = out.filter((id) => !scope.pool.has(id));
  if (unknown.length) throw new Error(`Not in this team's scan: ${unknown.join(', ')}`);
  const nameOf = (id: string) => {
    const n = scope.pool.get(id)?.name ?? id;
    return n.split(' ')[0] ?? n;
  };
  const outSet = new Set(out);
  const items = new Map(snapshot.workItems.map((w) => [w.id, w]));
  const units = new Map(scope.allUnits.map((u) => [u.id, u]));
  const goalName = new Map(snapshot.goals.map((g) => [g.id, g.name]));
  const outTeams = new Set(out.flatMap((id) => scope.pool.get(id)?.teamIds ?? []));

  // The ranked row each attached doc belongs to (analyze.ts folds docs the same way).
  const hostOf = new Map(report.ranked.flatMap((r) => r.docs.map((d) => [d.id, r.id] as const)));
  const stalled: StalledUnit[] = [];
  for (const row of allScores(report)) {
    const knowers = row.knowers.map((k) => k.id);
    if (!knowers.length || !knowers.every((k) => outSet.has(k))) continue;
    const unit = units.get(row.id);
    // A page is due when the work it documents is due, and serves that work's goals.
    const workUnits = unit?.kind === 'page' ? unit.documents : [row.id];
    const itemIds = workUnits.flatMap((u) => units.get(u)?.itemIds ?? [u]);
    const dueInWindow = itemIds
      .flatMap((id) => {
        const w = items.get(id);
        return w && w.status !== 'done' && inWindow(w.due, from, to)
          ? [{ id: w.id, key: w.key, title: w.title, due: w.due }]
          : [];
      })
      .sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
    const goals = [...new Set(workUnits.flatMap((u) => units.get(u)?.goalIds ?? []))].sort();
    const pick = pickUnderstudies(snapshot, row.id, knowers, {
      settings: opts.settings,
      now: opts.now,
      consents: opts.consents,
      workload: snapshot.workload,
      out,
    });
    const best = pick.candidates.find((c) => c.status === 'eligible');
    stalled.push({
      id: row.id,
      key: row.key,
      title: row.title,
      kind: row.kind,
      F: row.F,
      label: row.label,
      knowers: row.knowers.map((k) => k.name),
      dueInWindow,
      goals,
      understudy: best
        ? {
            id: best.id,
            name: best.name,
            score: best.score,
            sameTeam: best.sameTeam,
            status: best.status,
            consent: best.consent,
            reason: best.reason,
            plan: best.plan,
          }
        : null,
      noSafeBackup: pick.noSafeBackup,
      crossTeam: best
        ? !(scope.pool.get(best.id)?.teamIds ?? []).some((t) => outTeams.has(t))
        : false,
      foldedInto: null,
    });
  }
  const stalledIds = new Set(stalled.map((s) => s.id));
  for (const s of stalled) {
    const host = hostOf.get(s.id);
    if (host && stalledIds.has(host)) s.foldedInto = host;
  }
  stalled.sort((a, b) => b.F - a.F || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

  const goalsAtRisk = [...new Set(stalled.flatMap((s) => s.goals))].sort().map((id) => ({
    id,
    name: goalName.get(id) ?? id,
    units: stalled.filter((s) => s.goals.includes(id)).map((s) => s.title),
  }));
  const people = out.map((id) => ({ id, name: nameOf(id) }));
  return {
    out: people,
    from,
    to,
    stalled,
    goalsAtRisk,
    headline: headline(people, from, to, stalled, goalsAtRisk.length),
  };
}

/** One line: who, when, how much stalls, and the first item's backup. */
function headline(
  people: { name: string }[],
  from: string,
  to: string,
  stalled: StalledUnit[],
  goals: number,
): string {
  const who = list(people.map((p) => p.name));
  const when = `${day(from)}–${day(to)}`;
  const verb = people.length === 1 ? 'is' : 'are';
  if (!stalled.length)
    return `If ${who} ${verb} out ${when}, nothing stalls: everything they know has another knower.`;
  // Count work as the ranked list shows it: a doc folded under its stalled item is not an item.
  const rows = stalled.filter((s) => !s.foldedInto);
  const docs = stalled.length - rows.length;
  const due = rows.filter(
    (r) =>
      r.dueInWindow.length || stalled.some((s) => s.foldedInto === r.id && s.dueInWindow.length),
  ).length;
  const top = rows[0] as StalledUnit;
  const cover = top.understudy
    ? `${top.understudy.name} can cover ${top.title}${top.crossTeam ? ' (from another team)' : ''}`
    : `nobody can cover ${top.title}`;
  const extras = [
    goals ? `${goals} goal${goals === 1 ? '' : 's'} at risk` : '',
    due ? `${due} with a due date inside` : '',
  ].filter(Boolean);
  const count = `${rows.length} ${rows.length === 1 ? 'item stalls' : 'items stall'}${docs ? ` with ${docs} linked doc${docs === 1 ? '' : 's'}` : ''}`;
  return (
    `If ${who} ${verb} out ${when}, ${count}` +
    `${extras.length ? ` (${extras.join(', ')})` : ''}; ${cover}.`
  );
}

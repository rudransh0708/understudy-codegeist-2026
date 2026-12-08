// Scores the absence simulator against seed/ground-truth.json (absences A and B, exact), and
// the broadcaster set (R1) with page comments included, as the live scan now reads them.
import type { TeamReport } from '../src/engine/analyze';
import { simulateAbsence, type AbsenceResult } from '../src/engine/absence';
import type { EngineSettings } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { keyOf, type Check } from './score';

export interface AbsenceTruth {
  people: { key: string; team: string; broadcaster: boolean }[];
  absences: {
    id: string;
    out: string[];
    window: { fromOffsetDays: number; toOffsetDays: number };
    stalls: string[];
    understudies: Record<string, string>;
    noCoverInsideTeam: string[];
    crossTeam: Record<string, string>;
  }[];
}

export interface AbsenceCase {
  id: string;
  out: string[];
  window: string;
  headline: string;
  expectedStalls: string[];
  stalls: string[];
  backups: string;
  pass: boolean;
  problems: string[];
}

export interface AbsenceEvaluation {
  checks: Check[];
  cases: AbsenceCase[];
  broadcasters: { team: string; expected: string[]; got: string[]; pass: boolean }[];
  pass: boolean;
}

const day = (ref: Date, offset: number) =>
  new Date(ref.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

export function evaluateAbsences(
  teams: Record<string, { snap: Snapshot; report: TeamReport }>,
  truth: AbsenceTruth,
  settings: EngineSettings,
  reference: Date,
): AbsenceEvaluation {
  const teamOf = new Map(truth.people.map((p) => [p.key, p.team]));
  const cases = truth.absences.map((a): AbsenceCase => {
    const t = teams[teamOf.get(a.out[0] ?? '') ?? ''];
    if (!t) throw new Error(`absence ${a.id}: no team for ${a.out.join(', ')}`);
    const from = day(reference, a.window.fromOffsetDays);
    const to = day(reference, a.window.toOffsetDays);
    const r: AbsenceResult = simulateAbsence(
      t.snap,
      t.report,
      { out: a.out.map((k) => `nw:person:${k}`), from, to },
      { settings, now: reference.toISOString() },
    );
    const stalls = r.stalled.map((s) => keyOf(s.id));
    const backupOf = new Map(r.stalled.map((s) => [keyOf(s.id), s]));
    const problems: string[] = [];
    if (!same(stalls, a.stalls))
      problems.push(`stalls ${stalls.join(', ')}; expected ${a.stalls.join(', ')}`);
    for (const [unit, want] of Object.entries(a.understudies)) {
      const got = backupOf.get(unit)?.understudy?.id;
      if (keyOf(got ?? '') !== want)
        problems.push(`${unit}: backup ${got ?? 'none'}, expected ${want}`);
    }
    for (const [unit, want] of Object.entries(a.crossTeam)) {
      const s = backupOf.get(unit);
      if (keyOf(s?.understudy?.id ?? '') !== want || !s?.crossTeam)
        problems.push(
          `${unit}: cross-team backup ${s?.understudy?.id ?? 'none'}, expected ${want}`,
        );
    }
    for (const unit of a.noCoverInsideTeam)
      if (!backupOf.get(unit)?.crossTeam)
        problems.push(`${unit}: should have no cover inside the team`);
    return {
      id: a.id,
      out: a.out,
      window: `${from} → ${to}`,
      headline: r.headline,
      expectedStalls: [...a.stalls].sort(),
      stalls: [...stalls].sort(),
      backups: r.stalled
        .map(
          (s) =>
            `${keyOf(s.id)} → ${s.understudy ? keyOf(s.understudy.id) : 'none'}${s.crossTeam ? ' (cross-team)' : ''}`,
        )
        .join('; '),
      pass: problems.length === 0,
      problems,
    };
  });

  const broadcasters = Object.entries(teams).map(([team, t]) => {
    const expected = truth.people.filter((p) => p.team === team && p.broadcaster).map((p) => p.key);
    // Only the team's own members are judged; the report lists everyone in its pool.
    const members = new Set(truth.people.filter((p) => p.team === team).map((p) => p.key));
    const got = t.report.broadcasters.map((b) => keyOf(b.id)).filter((k) => members.has(k));
    return { team, expected, got, pass: same(expected, got) };
  });

  const checks: Check[] = [
    {
      name: 'Absence scenarios (exact)',
      value: cases.filter((c) => c.pass).length / (cases.length || 1),
      threshold: 1,
      pass: cases.every((c) => c.pass),
      detail: `${cases.filter((c) => c.pass).length}/${cases.length}. Stalled items, backups and cross-team cover, as the seed states them.`,
    },
    {
      name: 'Broadcasters (R1), page comments included',
      value: broadcasters.filter((b) => b.pass).length / (broadcasters.length || 1),
      threshold: 1,
      pass: broadcasters.every((b) => b.pass),
      detail: broadcasters.map((b) => `${b.team}: ${b.got.join(', ') || 'none'}`).join('; '),
    },
  ];
  return { checks, cases, broadcasters, pass: checks.every((c) => c.pass) };
}

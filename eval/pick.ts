// Scores PICK against seed/ground-truth.json: the expected understudy per fragile item and per
// absence, plus the consent-loop rules (D10). Pure: no IO.
import { allScores, analyzeTeam, type TeamReport } from '../src/engine/analyze';
import { withConsent } from '../src/engine/consent';
import { fragilityLoad } from '../src/engine/coverage';
import { pickUnderstudies, type Consent, type UnderstudyPick } from '../src/engine/pick';
import type { EngineSettings } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { keyOf, type Check } from './score';

export interface PickTruth {
  people: { key: string; openAssigned: number; overloaded: boolean; doer: boolean }[];
  items: { id: string; team: string; understudy: string | null }[];
  absences: {
    id: string;
    out: string[];
    understudies?: Record<string, string>;
    crossTeam?: Record<string, string>;
  }[];
}

export interface PickThresholds {
  top1: number;
  top3: number;
  reasons: number;
  consent: number;
}

/** Proposed in docs/evaluation.md. */
export const PICK_THRESHOLDS: PickThresholds = { top1: 1, top3: 1, reasons: 1, consent: 1 };

export interface PickCase {
  name: string;
  expected: string;
  top3: { name: string; score: number }[];
  hit1: boolean;
  hit3: boolean;
  reason: string;
}

export interface PickEvaluation {
  checks: Check[];
  cases: PickCase[];
  consent: { name: string; pass: boolean; detail: string }[];
  pass: boolean;
}

const person = (key: string) => `nw:person:${key}`;
const NOW_OFFSET_DAYS = 31;

export function evaluatePick(
  teams: Record<string, { snap: Snapshot; report: TeamReport }>,
  truth: PickTruth,
  settings: EngineSettings,
  now: string,
  th = PICK_THRESHOLDS,
): PickEvaluation {
  const scoreOf = (team: string, key: string) =>
    allScores(teams[team]?.report ?? { ranked: [] }).find((s) => keyOf(s.id) === key);
  const pick = (
    team: string,
    key: string,
    extra: { out?: string[]; consents?: Consent[]; now?: string } = {},
  ) => {
    const t = teams[team];
    const s = scoreOf(team, key);
    if (!t || !s) return null;
    return pickUnderstudies(
      t.snap,
      s.id,
      s.knowers.map((k) => k.id),
      { settings, now, ...extra },
    );
  };
  const teamOf = new Map(truth.items.map((i) => [i.id, i.team]));
  const named = (p: UnderstudyPick | null) =>
    (p?.candidates ?? []).filter((c) => c.status === 'eligible');

  const wanted = [
    ...truth.items
      .filter((i) => i.understudy)
      .map((i) => ({
        name: i.id,
        team: i.team,
        key: i.id,
        want: i.understudy as string,
        out: [] as string[],
      })),
    ...truth.absences.flatMap((a) =>
      Object.entries({ ...a.understudies, ...a.crossTeam }).map(([key, want]) => ({
        name: `absence ${a.id} (${a.out.join(' + ')} out): ${key}`,
        team: teamOf.get(key) ?? '',
        key,
        want,
        out: a.out.map(person),
      })),
    ),
  ];
  const cases: PickCase[] = wanted.map((w) => {
    const top = named(pick(w.team, w.key, { out: w.out })).slice(0, 3);
    const first = top[0];
    return {
      name: w.name,
      expected: w.want,
      top3: top.map((c) => ({ name: keyOf(c.id), score: c.score })),
      hit1: first ? keyOf(first.id) === w.want : false,
      hit3: top.some((c) => keyOf(c.id) === w.want),
      reason: first ? `${first.name}: ${first.reason}` : 'no pick',
    };
  });

  // A good reason names the actual linked or shared work (not just "same team").
  const withEvidence = wanted.filter((w) => {
    const c = named(pick(w.team, w.key, { out: w.out }))[0];
    return c && (c.linkedItems.length > 0 || c.sharedWith !== null);
  }).length;

  // The consent loop, on every expected pick.
  const fragile = truth.items.filter((i) => i.understudy);
  const loop = fragile.map((i) => {
    const t = teams[i.team];
    const s = scoreOf(i.team, i.id);
    const backup = person(i.understudy as string);
    if (!t || !s) return { pledge: false, decline: false };
    const consent = (state: Consent['state']): Consent => ({
      unitId: s.id,
      personId: backup,
      state,
      at: now,
    });
    const rescored = allScores(
      analyzeTeam(withConsent(t.snap, [consent('pledged')]), settings),
    ).find((x) => x.id === s.id);
    const later = new Date(Date.parse(now) + NOW_OFFSET_DAYS * 86_400_000).toISOString();
    const soon = named(pick(i.team, i.id, { consents: [consent('declined')] }))[0];
    const after = named(pick(i.team, i.id, { consents: [consent('declined')], now: later }))[0];
    return {
      pledge: (rescored?.ownF ?? 1) < s.ownF || s.ownF === 0,
      decline: soon?.id !== backup && after?.id === backup,
    };
  });
  // D15: the coverage line's measure, on the whole team, once every expected backup is trained.
  const loads = Object.entries(teams).map(([team, t]) => {
    const trainedAll: Consent[] = fragile
      .filter((i) => i.team === team)
      .flatMap((i) => {
        const s = scoreOf(i.team, i.id);
        return s
          ? [{ unitId: s.id, personId: person(i.understudy as string), state: 'trained', at: now }]
          : [];
      });
    const before = fragilityLoad(analyzeTeam(t.snap, settings).ranked);
    const after = fragilityLoad(analyzeTeam(withConsent(t.snap, trainedAll), settings).ranked);
    return { team, before, after };
  });
  const overloaded = truth.people.filter((p) => p.overloaded).map((p) => person(p.key));
  const commentOnly = truth.people.filter((p) => !p.doer).map((p) => person(p.key));
  const allPicks = wanted.flatMap((w) => named(pick(w.team, w.key, { out: w.out })));
  const consent = [
    {
      name: 'A pledge lowers the item’s F on the next scan',
      pass: loop.every((l) => l.pledge),
      detail: `${loop.filter((l) => l.pledge).length} of ${loop.length} fragile items`,
    },
    {
      name: 'Training every expected backup lowers the team’s fragility load (D15)',
      pass: loads.every((l) => l.after < l.before),
      detail: loads
        .map(
          (l) =>
            `${l.team}: ${l.before.toFixed(2)} → ${l.after.toFixed(2)} (${Math.round(((l.after - l.before) / l.before) * 100)}%)`,
        )
        .join('; '),
    },
    {
      name: 'A decline suppresses the candidate for 30 days, then not',
      pass: loop.every((l) => l.decline),
      detail: `${loop.filter((l) => l.decline).length} of ${loop.length} fragile items`,
    },
    {
      name: 'Over capacity (R3) is never picked',
      pass: !allPicks.some((c) => overloaded.includes(c.id)),
      detail: `${overloaded.length} overloaded person(s); ${allPicks.length} eligible picks checked`,
    },
    {
      name: 'Comment-only (R2) is never picked',
      pass: !allPicks.some((c) => commentOnly.includes(c.id)),
      detail: `${commentOnly.length} comment-only person(s); ${allPicks.length} eligible picks checked`,
    },
  ];
  const n = cases.length;
  const rate = (k: number) => (n ? k / n : 1);
  const mk = (name: string, value: number, threshold: number, detail: string): Check => ({
    name,
    value: Math.round(value * 1000) / 1000,
    threshold,
    pass: value >= threshold,
    detail,
  });
  const checks = [
    mk(
      'Understudy top-1 accuracy',
      rate(cases.filter((c) => c.hit1).length),
      th.top1,
      `${cases.filter((c) => c.hit1).length} of ${n} (10 items, 3 absence cases)`,
    ),
    mk(
      'Understudy top-3 hit rate',
      rate(cases.filter((c) => c.hit3).length),
      th.top3,
      `${cases.filter((c) => c.hit3).length} of ${n}`,
    ),
    mk(
      'Pick reasons name linked or shared work',
      rate(withEvidence),
      th.reasons,
      `${withEvidence} of ${n}`,
    ),
    mk(
      'Consent-loop rules',
      consent.filter((c) => c.pass).length / consent.length,
      th.consent,
      consent
        .filter((c) => !c.pass)
        .map((c) => c.name)
        .join('; ') || 'all 4 hold',
    ),
  ];
  return { checks, cases, consent, pass: checks.every((c) => c.pass) };
}

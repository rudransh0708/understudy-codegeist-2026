// `npm run validation`: the engine's validation beyond the ground-truth scores, written to
// docs/validation.md (`-- --check` fails if the file is out of date). All offline, on the pure
// engine and the committed fixtures; reported as measured, never tuned to look better.
//   Ablation      each component removed in turn → PICK top-1/top-3 and FIND high recall.
//   Sensitivity   τ × PPR restart × overload cap → how often top-1, the high set or R6 move.
//   Repeatability the full engine 5 times per org → one output hash (also a CI test).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import fixture from '../tests/fixtures/northwind.graph.json';
import truthJson from '../seed/ground-truth.json';
import harborTruth from '../tests/fixtures/harbor/ground-truth.json';
import orbitTruthJson from '../tests/fixtures/orbit/ground-truth.json';
import { harborLogistics } from '../tests/fixtures/harbor/org';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { allScores, analyzeTeam, type TeamReport } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import { pickUnderstudies } from '../src/engine/pick';
import { DEFAULT_SETTINGS, type EngineSettings } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { collectSnapshot } from '../src/scan/collect';
import { adversarialMarkdown } from './adversarial';
import { evaluateBaselines, type BaselineTruth } from './baselines';
import { site as orbitSite } from './orbit';
import { northwindBaselineTruth } from './orgs';
import { keyOf } from './score';

/** The seed date, as in eval/run.ts: a fixed date keeps every output byte-stable. */
export const REFERENCE = new Date('2026-12-03T12:00:00Z');
const NOW = REFERENCE.toISOString();
const orbitTruth = orbitTruthJson as unknown as BaselineTruth & {
  teams: { key: string; teamId: string }[];
};
const OUT = 'docs/validation.md';

export interface Org {
  name: string;
  snaps: Record<string, Snapshot>;
  truth: BaselineTruth;
}

async function snapshots(
  graph: GraphSnapshot,
  teams: { key: string; teamId: string }[],
): Promise<Record<string, Snapshot>> {
  const out: Record<string, Snapshot> = {};
  for (const t of teams) {
    const src = new FixtureGraphSource(graph, REFERENCE);
    out[t.key] = await collectSnapshot(
      src,
      { teamId: t.teamId },
      { fetchedAt: NOW, referenceDate: src.referenceDate },
    );
  }
  return out;
}

/** Northwind and Harbor, collected once (collection doesn't depend on the settings). */
export async function loadOrgs(): Promise<Org[]> {
  const hb = harborTruth as unknown as BaselineTruth & { teams: { key: string; teamId: string }[] };
  return [
    {
      name: 'Northwind',
      snaps: await snapshots(
        fixture as GraphSnapshot,
        truthJson.teams.map((t) => ({ key: t.key, teamId: `nw:team:${t.key}` })),
      ),
      truth: northwindBaselineTruth(truthJson),
    },
    { name: 'Harbor', snaps: await snapshots(harborLogistics(), hb.teams), truth: hb },
    // Orbit: Northwind + Orbit as one site (open items site-wide); truth written blind (1f09d8c).
    { name: 'Orbit', snaps: await snapshots(orbitSite(), orbitTruth.teams), truth: orbitTruth },
  ];
}

const analyzeOrg = (org: Org, s: EngineSettings) =>
  Object.fromEntries(
    Object.entries(org.snaps).map(([k, snap]) => [k, { snap, report: analyzeTeam(snap, s) }]),
  );

// ---------------------------------------------------------------- ablation

export interface Variant {
  name: string;
  /** How the component is removed, in settings terms. */
  how: string;
  settings: EngineSettings;
}

const D = DEFAULT_SETTINGS;
export const VARIANTS: Variant[] = [
  { name: 'Full engine', how: 'defaults', settings: D },
  {
    name: 'No recency weighting',
    how: 'τ = ∞ (every edge counts fully)',
    settings: { ...D, tauDays: Infinity },
  },
  {
    name: 'No graph proximity',
    how: 'closeness = units shared with the knowers (no PageRank walk, no links)',
    settings: { ...D, pick: { ...D.pick, proximity: 'coactivity' } },
  },
  {
    name: 'No workload / overload cap',
    how: 'cap = ∞ (no penalty, nobody over capacity)',
    settings: { ...D, overloadCap: Infinity },
  },
  {
    name: 'No broadcaster detection',
    how: 'nobody qualifies as a broadcaster',
    settings: { ...D, broadcaster: { ...D.broadcaster, minItemShare: Infinity } },
  },
  {
    name: 'No goal / due-date importance',
    how: 'goal and due weights = 0',
    settings: { ...D, importance: { ...D.importance, goal: 0, due: 0 } },
  },
];

const UNDERSTUDY_PICK = /^Understudy/;

export interface AblationRow {
  variant: string;
  how: string;
  org: string;
  top1: number;
  top3: number;
  cases: number;
  highRecall: number;
  find1: string;
}

export function ablation(orgs: Org[]): AblationRow[] {
  return VARIANTS.flatMap((v) =>
    orgs.map((org) => {
      const e = evaluateBaselines(
        org.name,
        analyzeOrg(org, v.settings),
        org.truth,
        v.settings,
        NOW,
      );
      const pick = e.pick.find((r) => UNDERSTUDY_PICK.test(r.method));
      const find = e.find.find((r) => UNDERSTUDY_PICK.test(r.method));
      return {
        variant: v.name,
        how: v.how,
        org: org.name,
        top1: pick?.top1 ?? 0,
        top3: pick?.top3 ?? 0,
        cases: pick?.cases ?? 0,
        highRecall: find?.precisionHigh ?? 0,
        find1: find?.top1 ?? '–',
      };
    }),
  );
}

// ---------------------------------------------------------------- sensitivity

export const GRID = { tau: [30, 45, 60], restart: [0.1, 0.15, 0.2], cap: [12, 15, 18] };

interface Outcome {
  top1: string[];
  high: string[];
  r6: string[];
}

function outcome(org: Org, s: EngineSettings): Outcome {
  const teams = analyzeOrg(org, s);
  const top1 = org.truth.backups.map((b) => {
    const t = teams[b.team];
    const row = t && allScores(t.report).find((r) => keyOf(r.id) === b.id);
    if (!t || !row) return `${b.id}:–`;
    const knowers = row.knowers.map((k) => k.id);
    const first = pickUnderstudies(t.snap, row.id, knowers, {
      settings: s,
      now: NOW,
      top: 100,
    }).candidates.find((c) => c.status === 'eligible');
    return `${b.id}:${first ? keyOf(first.id) : '–'}`;
  });
  const high = Object.entries(teams).map(
    ([k, t]) =>
      `${k}:${allScores(t.report)
        .filter((r) => r.label === 'high')
        .map((r) => keyOf(r.id))
        .sort()
        .join(',')}`,
  );
  const r6 = Object.entries(teams).map(([k, t]) => `${k}:${t.report.critical.value ?? '–'}`);
  return { top1, high, r6 };
}

export interface SensitivityResult {
  combos: number;
  /** Share of (combo × case) that match the defaults, per measure. */
  top1: number;
  high: number;
  r6: number;
  /** The combos that changed something, with what changed. */
  changes: string[];
}

export function sensitivity(orgs: Org[]): SensitivityResult {
  const base = orgs.map((o) => outcome(o, D));
  const same: Record<'top1' | 'high' | 'r6', [number, number]> = {
    top1: [0, 0],
    high: [0, 0],
    r6: [0, 0],
  };
  const changes: string[] = [];
  let combos = 0;
  for (const tau of GRID.tau)
    for (const restart of GRID.restart)
      for (const cap of GRID.cap) {
        if (tau === D.tauDays && restart === D.pick.restart && cap === D.overloadCap) continue;
        combos++;
        const s: EngineSettings = {
          ...D,
          tauDays: tau,
          overloadCap: cap,
          pick: { ...D.pick, restart },
        };
        const moved: string[] = [];
        orgs.forEach((o, i) => {
          const got = outcome(o, s);
          for (const m of ['top1', 'high', 'r6'] as const)
            got[m].forEach((x, j) => {
              const was = base[i]?.[m][j];
              same[m][1]++;
              if (x === was) same[m][0]++;
              else moved.push(`${o.name} ${m} ${was} → ${x}`);
            });
        });
        if (moved.length)
          changes.push(`τ ${tau}, restart ${restart}, cap ${cap}: ${moved.join('; ')}`);
      }
  const pct = ([a, n]: [number, number]) => Math.round((a / (n || 1)) * 1000) / 10;
  return { combos, top1: pct(same.top1), high: pct(same.high), r6: pct(same.r6), changes };
}

// ---------------------------------------------------------------- repeatability

/** Every engine output for an org (reports + PICK for each fragile row) as one sha256. */
export function engineHash(org: Org, s: EngineSettings = D): string {
  const teams = analyzeOrg(org, s);
  const out = Object.entries(teams).map(
    ([k, t]: [string, { snap: Snapshot; report: TeamReport }]) => ({
      team: k,
      report: t.report,
      picks: allScores(t.report)
        .filter((r) => r.label !== 'low')
        .map((r) =>
          pickUnderstudies(
            t.snap,
            r.id,
            r.knowers.map((x) => x.id),
            { settings: s, now: NOW, top: 100 },
          ),
        ),
    }),
  );
  return createHash('sha256').update(JSON.stringify(out)).digest('hex');
}

// ---------------------------------------------------------------- report

const pctOf = (x: number) => `${Math.round(x * 100)}%`;

export async function validationMarkdown(): Promise<string> {
  const orgs = await loadOrgs();
  const rows = ablation(orgs);
  const sens = sensitivity(orgs);
  const hashes = orgs.map((o) => {
    const runs = Array.from({ length: 5 }, () => engineHash(o));
    return { org: o.name, hash: runs[0] ?? '', identical: runs.every((h) => h === runs[0]) };
  });
  const full = (org: string) => rows.find((r) => r.org === org && r.variant === 'Full engine');
  const verdict = (r: AblationRow) => {
    const f = full(r.org);
    if (!f || r.variant === 'Full engine') return '';
    const d = [r.top1 - f.top1, r.top3 - f.top3, r.highRecall - f.highRecall];
    if (d.every((x) => x === 0)) return 'no change: adds nothing here';
    return d.some((x) => x < 0) ? 'worse without it' : 'better without it';
  };
  return [
    '# Validation',
    '',
    'Generated by `npm run validation` ([eval/validation.ts](../eval/validation.ts)); CI runs',
    '`npm run validation -- --check`. Offline, on the pure engine and the committed fixtures',
    '(Northwind, Harbor, and Orbit on `engine-v2`, the same numbers as `engine-v1`). Reported as measured: no',
    'setting was changed because of these numbers.',
    '',
    '## Ablation',
    '',
    'Each component removed in turn. PICK: the expected backup ranked first / in the top 3 among',
    "eligible candidates. FIND: the share of the truth's high items in the top k (k = how many",
    'there are), and teams whose most fragile item ranks first.',
    '',
    '| Variant | How | Org | PICK top-1 | PICK top-3 | FIND high recall | FIND first | Verdict |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.variant} | ${r.how} | ${r.org} | ${pctOf(r.top1)} (${r.cases}) | ${pctOf(r.top3)} | ${pctOf(r.highRecall)} | ${r.find1} | ${verdict(r)} |`,
    ),
    '',
    '## Sensitivity',
    '',
    `τ ∈ {${GRID.tau.join(', ')}} days × PPR restart ∈ {${GRID.restart.join(', ')}} × overload cap ∈`,
    `{${GRID.cap.join(', ')}}: ${sens.combos} combinations besides the defaults (45, 0.15, 15), on all three orgs.`,
    'Stability = the share of (combination × case) that give the same answer as the defaults.',
    '',
    '| Measure | Stable |',
    '| --- | --- |',
    `| PICK top-1 (each expected backup case) | ${sens.top1}% |`,
    `| The set of high items (each team) | ${sens.high}% |`,
    `| R6, one absence stalls work (each team) | ${sens.r6}% |`,
    '',
    sens.changes.length ? 'What moved:' : 'Nothing moved.',
    '',
    ...sens.changes.map((c) => `- ${c}`),
    '',
    '## Repeatability',
    '',
    'The full engine (every report, and PICK for every fragile row) run 5 times per org; the',
    'output is hashed (sha256). `tests/validation.test.ts` checks the same in CI.',
    '',
    '| Org | 5 runs identical | Output hash |',
    '| --- | --- | --- |',
    ...hashes.map(
      (h) => `| ${h.org} | ${h.identical ? 'yes' : '**no**'} | \`${h.hash.slice(0, 16)}…\` |`,
    ),
    '',
    ...adversarialMarkdown(),
  ].join('\n');
}

async function main() {
  const md = await validationMarkdown();
  if (process.argv.includes('--check')) {
    const current = readFileSync(OUT, 'utf8');
    if (current !== md) {
      console.error(`${OUT} is out of date: run npm run validation`);
      process.exit(1);
    }
    console.log(`${OUT} is up to date`);
    return;
  }
  writeFileSync(OUT, md);
  console.log(`wrote ${OUT}`);
}

if (process.argv[1]?.endsWith('validation.ts')) void main();

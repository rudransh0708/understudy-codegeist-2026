// `npm run eval`: runs the engine on the Northwind fixture, scores it against
// seed/ground-truth.json and writes docs/evaluation.md. Exits 1 if any threshold fails.
// `npm run eval -- --check` (CI) also fails if docs/evaluation.md is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import fixture from '../tests/fixtures/northwind.graph.json';
import truthJson from '../seed/ground-truth.json';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { analyzeTeam, type TeamReport } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { collectSnapshot } from '../src/scan/collect';
import { evaluate, keyOf, type StandaloneItem, type Truth } from './score';
import { liveConditions } from './live';
import { evaluateAbsences, type AbsenceTruth } from './absence';
import { evaluateDraft } from './draft';
import { evaluatePick, type PickTruth } from './pick';
import type { Snapshot } from '../src/engine/types';
import { toMarkdown } from './report';
import harborTruth from '../tests/fixtures/harbor/ground-truth.json';
import { harborLogistics } from '../tests/fixtures/harbor/org';
import { baselines, checkHarbor, orgsMarkdown, scoreOrg, type HarborTruth } from './orgs';

/** The seed date: offsets make any date work; a fixed one keeps the report byte-stable. */
const REFERENCE = new Date('2026-12-03T12:00:00Z');
const OUT = 'docs/evaluation.md';

async function main(): Promise<boolean> {
  const truth = truthJson as unknown as Truth & { teams: { key: string }[] };
  const reports: Record<string, TeamReport> = {};
  const liveLike: Record<string, TeamReport> = {};
  const standalone: StandaloneItem[] = [];
  const teams: Record<string, { snap: Snapshot; report: TeamReport }> = {};
  for (const t of truth.teams) {
    const src = new FixtureGraphSource(fixture as GraphSnapshot, REFERENCE);
    const snap = await collectSnapshot(
      src,
      { teamId: `nw:team:${t.key}` },
      { fetchedAt: REFERENCE.toISOString(), referenceDate: src.referenceDate },
    );
    const report = analyzeTeam(snap, DEFAULT_SETTINGS);
    reports[t.key] = report;
    teams[t.key] = { snap, report };
    liveLike[t.key] = analyzeTeam(liveConditions(snap), DEFAULT_SETTINGS);
    const teamSpaces = new Set(snap.teams.find((x) => x.id === snap.scope.teamId)?.spaceIds);
    for (const w of snap.workItems)
      if (w.kind === 'workItem' && !w.parentId && w.status !== 'done' && teamSpaces.has(w.spaceId))
        standalone.push({ key: keyOf(w.id), team: t.key });
  }
  const result = evaluate(reports, truth, standalone, liveLike);
  const picks = evaluatePick(
    teams,
    truthJson as unknown as PickTruth,
    DEFAULT_SETTINGS,
    REFERENCE.toISOString(),
  );
  const absences = evaluateAbsences(
    teams,
    truthJson as unknown as AbsenceTruth,
    DEFAULT_SETTINGS,
    REFERENCE,
  );
  const draft = await evaluateDraft(teams, DEFAULT_SETTINGS, REFERENCE.toISOString());
  const now = REFERENCE.toISOString();
  const nwItems = truthJson.items as unknown as {
    id: string;
    team: string;
    live: boolean;
    fragility: string;
    understudy?: string | null;
  }[];
  const nwBaselines = baselines(
    'Northwind',
    teams,
    {
      backups: nwItems
        .filter((i) => i.understudy)
        .map((i) => ({ team: i.team, id: i.id, understudy: i.understudy as string })),
      high: Object.fromEntries(
        truth.teams.map((t) => [
          t.key,
          nwItems
            .filter((i) => i.team === t.key && i.live && i.fragility === 'high')
            .map((i) => i.id),
        ]),
      ),
      r6: Object.fromEntries(
        truthJson.busFactors.map((b) => [b.team, b.critical.value as number | null]),
      ),
    },
    DEFAULT_SETTINGS,
    now,
  );
  const hTruth = harborTruth as unknown as HarborTruth & {
    teams: { key: string; teamId: string }[];
  };
  const harbor = await scoreOrg(harborLogistics(), hTruth.teams, DEFAULT_SETTINGS, REFERENCE);
  const harborChecks = checkHarbor(harbor, hTruth, DEFAULT_SETTINGS, now);
  const hbBaselines = baselines('Harbor Logistics', harbor, hTruth, DEFAULT_SETTINGS, now);
  const markdown = [
    toMarkdown(result, reports, DEFAULT_SETTINGS, picks, draft, absences).trimEnd(),
    ...orgsMarkdown(harborChecks, [nwBaselines, hbBaselines]),
  ].join('\n');
  for (const c of harborChecks)
    console.log(
      `${c.pass ? 'MATCH' : 'MISS '}  Harbor ${c.name}: expected ${c.expected}, got ${c.got}`,
    );
  for (const e of [nwBaselines, hbBaselines])
    for (const r of e.pick)
      console.log(
        `BASE   ${e.org} ${r.method}: top-1 ${r.top1}, top-3 ${r.top3}, tied ${r.tiedTop}`,
      );

  for (const c of [...result.checks, ...picks.checks, ...absences.checks, ...draft.checks])
    console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}: ${c.value} (≥ ${c.threshold})`);
  for (const b of result.busFactors)
    console.log(
      `${b.pass ? 'PASS' : 'FAIL'}  ${b.team}: R6 ${b.r6.got} (expected ${b.r6.expected}); R7 ${b.r7.got} (expected ${b.r7.expected})`,
    );

  let stale = false;
  if (process.argv.includes('--check')) {
    const current = (() => {
      try {
        return readFileSync(OUT, 'utf8');
      } catch {
        return '';
      }
    })();
    stale = current !== markdown;
    if (stale) console.log(`FAIL  ${OUT} is out of date: run \`npm run eval\` and commit it`);
  } else {
    writeFileSync(OUT, markdown);
    console.log(`wrote ${OUT}`);
  }
  return result.pass && picks.pass && absences.pass && draft.pass && !stale;
}

main().then(
  (ok) => process.exit(ok ? 0 : 1),
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  },
);

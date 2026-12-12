// `npm run orbit`: the frozen engine (engine-v2; engine-v1 gave the same results) on Orbit, offline, against the expected
// results committed before it ran (tests/fixtures/orbit/ground-truth.json, docs/fresh-site.md).
// The site is Northwind + Orbit merged (the same 6 people; open items counted site-wide), built
// from seed/northwind.yaml and seed/orbit.yaml. Writes docs/orbit-offline.md; `-- --check`
// fails if it is out of date. Misses are reported with their cause, never fixed by tuning.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import truthJson from '../tests/fixtures/orbit/ground-truth.json';
import { buildFixture, mergeFixtures } from '../seed/lib/fixture';
import { loadSpec, SPEC_PATH } from '../seed/lib/spec';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { allScores, analyzeTeam, type TeamReport } from '../src/engine/analyze';
import { withConsent } from '../src/engine/consent';
import { fragilityLoad } from '../src/engine/coverage';
import type { GraphSnapshot } from '../src/engine/graph';
import { pickUnderstudies } from '../src/engine/pick';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { collectSnapshot } from '../src/scan/collect';
import { engineHash } from './engine-hash';
import { keyOf } from './score';

const REFERENCE = new Date('2026-12-03T12:00:00Z');
const NOW = REFERENCE.toISOString();
const OUT = 'docs/orbit-offline.md';
const S = DEFAULT_SETTINGS;
const truth = truthJson as typeof truthJson & { medium: Record<string, string[]> };

export function site(): GraphSnapshot {
  const orbit = loadSpec(fileURLToPath(new URL('../seed/orbit.yaml', import.meta.url)));
  return mergeFixtures(buildFixture(loadSpec(SPEC_PATH)), buildFixture(orbit, 'orb'));
}

async function team(g: GraphSnapshot, teamId: string) {
  const src = new FixtureGraphSource(g, REFERENCE);
  const snap = await collectSnapshot(
    src,
    { teamId },
    { fetchedAt: NOW, referenceDate: src.referenceDate },
  );
  return { snap, report: analyzeTeam(snap, S) };
}

interface Check {
  situation: string;
  expected: string;
  got: string;
  pass: boolean;
}

const fmt = (x: number) => (Math.round(x * 1000) / 1000).toString();
const P = (k: string) => `nw:person:${k}`;

export async function checkOrbit(): Promise<Check[]> {
  const g = site();
  const orb = await team(g, 'orb:team:orbit');
  const rows = allScores(orb.report);
  const row = (k: string) => rows.find((r) => keyOf(r.id) === k);
  const label = (k: string) => row(k)?.label ?? 'not ranked';
  const checks: Check[] = [];
  const add = (situation: string, expected: unknown, got: unknown) =>
    checks.push({
      situation,
      expected: String(expected),
      got: String(got),
      pass: String(expected) === String(got),
    });

  // Layer 1, situation 1 and the ranked list.
  for (const k of truth.high.orbit) add(`${k} is high`, 'high', label(k));
  for (const k of truth.medium.orbit) add(`${k} is medium`, 'medium', label(k));
  for (const k of truth.low) add(`${k} is low`, 'low', label(k));
  for (const k of truth.notRanked) add(`${k} not ranked`, 'not ranked', label(k));
  add('Offline sync F', 0.85, fmt(row('offline-sync')?.F ?? 0));
  add(
    'Offline sync knowers',
    'mei',
    row('offline-sync')
      ?.knowers.map((k) => keyOf(k.id))
      .join(', '),
  );
  add('R6: one absence stalls work', truth.r6.orbit, orb.report.critical.value);
  add(
    'R6 group',
    'mei stalls offline-sync',
    orb.report.critical.groups
      .map(
        (x) =>
          `${x.people.map((p) => keyOf(p.id)).join('+')} stalls ${x.stalls.map((u) => keyOf(u.id)).join(', ')}`,
      )
      .join('; '),
  );
  add('R7: classic truck factor', truth.r7.orbit, orb.report.classic.value);
  add(
    'R7 removal order',
    'sam, lena, mei',
    orb.report.classic.removed.map((m) => keyOf(m.id)).join(', '),
  );

  // 2. Broadcaster.
  add('Broadcasters in Orbit', 'omar', orb.report.broadcasters.map((b) => keyOf(b.id)).join(', '));
  add(
    'Reason line names the broadcaster',
    true,
    (row('offline-sync')?.reason ?? '').includes(
      'Omar only commented, as on most of the team’s work',
    ),
  );

  // 4–5. Overload, newcomer: PICK for Offline sync.
  const os = row('offline-sync');
  const knowers = os?.knowers.map((k) => k.id) ?? [];
  const pick = (consents = [] as Parameters<typeof pickUnderstudies>[3]['consents']) =>
    os
      ? pickUnderstudies(orb.snap, os.id, knowers, { settings: S, now: NOW, top: 100, consents })
      : null;
  const base = pick();
  const cands = base?.candidates ?? [];
  const status = (k: string) => cands.find((c) => keyOf(c.id) === k);
  add('Ali over capacity', 'over capacity', status('ali')?.status ?? 'absent');
  add('Ali open items (site-wide)', 24, status('ali')?.open ?? '–');
  add(
    'Ali is the closest (best-placed)',
    'ali',
    [...cands].sort((a, b) => b.closeness - a.closeness)[0]
      ? keyOf([...cands].sort((a, b) => b.closeness - a.closeness)[0]?.id ?? '')
      : '–',
  );
  add('Suggested backup', 'sam', keyOf(cands.find((c) => c.status === 'eligible')?.id ?? '–'));
  add('Candidate order', 'ali, sam, lena, priya', cands.map((c) => keyOf(c.id)).join(', '));
  add('Priya new to this work', true, status('priya')?.newToWork ?? 'absent');
  add(
    'Omar and Mei never candidates',
    'none',
    cands
      .filter((c) => ['omar', 'mei'].includes(keyOf(c.id)))
      .map((c) => keyOf(c.id))
      .join(', ') || 'none',
  );

  // 6. Consent: Sam declines → Lena; Lena pledges → F falls.
  const declined = pick([{ unitId: os?.id ?? '', personId: P('sam'), state: 'declined', at: NOW }]);
  add(
    'After Sam declines: suggested',
    truth.afterDecline.understudy,
    keyOf(declined?.candidates.find((c) => c.status === 'eligible')?.id ?? '–'),
  );
  const pledged = analyzeTeam(
    withConsent(orb.snap, [
      { unitId: os?.id ?? '', personId: P('lena'), state: 'pledged', at: NOW },
    ]),
    S,
  );
  const after = (k: string) => allScores(pledged).find((r) => keyOf(r.id) === k);
  add(
    'After Lena pledges: Offline sync F lower, still high',
    'lower, high',
    `${(after('offline-sync')?.ownF ?? 1) < (os?.ownF ?? 0) ? 'lower' : 'not lower'}, ${after('offline-sync')?.label}`,
  );
  add(
    'After Lena pledges: design page F lower',
    'lower',
    (after('offline-sync-design')?.ownF ?? 1) < (row('offline-sync-design')?.ownF ?? 0)
      ? 'lower'
      : 'not lower',
  );
  const load0 = fragilityLoad(orb.report.ranked);
  const load1 = fragilityLoad(pledged.ranked);
  add('Day-1 load (Σ F, high + medium)', truth.loadDay1, load0);
  add(
    'Fragile items counted by the coverage line',
    truth.fragileCount,
    orb.report.ranked.filter((r) => r.label !== 'low').length,
  );
  add(
    'Fragility down at least 10% after the pledge',
    true,
    load0 > 0 && (load0 - load1) / load0 >= 0.1,
  );

  // Layer 2: same people, different roles.
  const pay = await team(g, 'nw:team:payments');
  const nwOnly = await team(buildFixture(loadSpec(SPEC_PATH)), 'nw:team:payments');
  const plat = await team(g, 'nw:team:platform');
  add(
    'Lena is Payments’ broadcaster, not Orbit’s',
    'lena / omar',
    `${pay.report.broadcasters.map((b) => keyOf(b.id)).join(', ')} / ${orb.report.broadcasters.map((b) => keyOf(b.id)).join(', ')}`,
  );
  add(
    'Omar is not Platform’s broadcaster (he builds there)',
    false,
    plat.report.broadcasters.some((b) => keyOf(b.id) === 'omar'),
  );
  add(
    'No Northwind item in Orbit’s results',
    'none',
    rows
      .filter((r) => !r.id.startsWith('orb:'))
      .map((r) => keyOf(r.id))
      .join(', ') || 'none',
  );
  const fragile = rows.filter((r) => r.label !== 'low');
  const priyaFirst = fragile.filter((r) => {
    const p = pickUnderstudies(
      orb.snap,
      r.id,
      r.knowers.map((k) => k.id),
      { settings: S, now: NOW },
    );
    return keyOf(p.candidates.find((c) => c.status === 'eligible')?.id ?? '') === 'priya';
  });
  add(
    'Priya never suggested for an Orbit item',
    'none',
    priyaFirst.map((r) => keyOf(r.id)).join(', ') || 'none',
  );
  const sig = (r: TeamReport) =>
    allScores(r)
      .map((x) => `${keyOf(x.id)}:${x.label}:${x.knowers.map((k) => keyOf(k.id)).join('+')}`)
      .join(' ');
  add(
    'Northwind Payments unchanged by Orbit (labels, knowers)',
    'same',
    sig(pay.report) === sig(nwOnly.report) ? 'same' : 'changed',
  );
  add('Northwind Payments R6 unchanged', nwOnly.report.critical.value, pay.report.critical.value);
  return checks;
}

export async function orbitMarkdown(): Promise<string> {
  const checks = await checkOrbit();
  const passed = checks.filter((c) => c.pass).length;
  return [
    '# Orbit, offline (frozen engine)',
    '',
    'Generated by `npm run orbit` ([eval/orbit.ts](../eval/orbit.ts)). The frozen engine',
    `(\`engine-v2\`; the same results as \`engine-v1\`; src/engine sha256 \`${engineHash()}\`) on Northwind + Orbit merged into one`,
    'site, scored against the expected results committed before it ran',
    '([ground truth](../tests/fixtures/orbit/ground-truth.json), [fresh-site.md](fresh-site.md)).',
    'Offline only: consent, plans, the brief, privacy, Rovo and the surfaces are checked on the',
    'live site. Every miss is explained in fresh-site.md; nothing was tuned.',
    '',
    `**${passed}/${checks.length}, ${checks.length - passed} misses.** Each miss is traced to our expectations in fresh-site.md; the truth file is unchanged.`,
    '',
    '| Situation | Expected | Got | |',
    '| --- | --- | --- | --- |',
    ...checks.map((c) => `| ${c.situation} | ${c.expected} | ${c.got} | ${c.pass ? '✅' : '❌'} |`),
    '',
  ].join('\n');
}

async function main() {
  const md = await orbitMarkdown();
  if (process.argv.includes('--check')) {
    if (readFileSync(OUT, 'utf8') !== md) {
      console.error(`${OUT} is out of date: run npm run orbit`);
      process.exit(1);
    }
    console.log(`${OUT} is up to date`);
    return;
  }
  writeFileSync(OUT, md);
  console.log(md);
}

if (process.argv[1]?.endsWith('orbit.ts')) void main();

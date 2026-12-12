// `npm run orbit:predict`: blind predictions for the live Orbit run, from the frozen engine on
// the Orbit site (eval/orbit.ts), written before the live step happens (docs/fresh-site.md).
// Day 2 = every offset one day older (due dates one day closer, edges one day older).
// Scenarios:
//   check     day 2, Lena pledged, ORB-37 (our handover task, a child of ORB-1) assigned to
//             Lena counted as her work: what 2.2.0 did live (0.66, "down 19%")
//   fixed     day 2, Lena pledged, ORB-37 excluded: the corrected rescan
//   step 4    fixed + Lena takes ORB-8 (assigned to her, Mei unassigned) and comments on it
//   pairing   fixed + Lena comments on ORB-9 only
import { fileURLToPath } from 'node:url';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { allScores, analyzeTeam } from '../src/engine/analyze';
import { withConsent } from '../src/engine/consent';
import { withBackupNotes } from '../src/scan/backup-notes';
import { fragilityLoad } from '../src/engine/coverage';
import type { GraphSnapshot } from '../src/engine/graph';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { collectSnapshot } from '../src/scan/collect';
import { site } from './orbit';
import { keyOf } from './score';

const REFERENCE = new Date('2026-12-03T12:00:00Z');
const P = (k: string) => `nw:person:${k}`;
export const OS = 'orb:item:offline-sync';

/** One day later: everything already there is a day older, every due date a day closer. */
export function dayLater(g: GraphSnapshot): GraphSnapshot {
  return {
    ...g,
    items: g.items.map((i) => ({
      ...i,
      dueOffsetDays: i.dueOffsetDays === null ? null : i.dueOffsetDays - 1,
    })),
    edges: g.edges.map((e) => ({ ...e, atOffsetDays: e.atOffsetDays - 1 })),
    comments: g.comments.map((c) => ({ ...c, atOffsetDays: c.atOffsetDays - 1 })),
  };
}

export const id = (g: GraphSnapshot, k: string) => {
  const found = g.items.find((i) => keyOf(i.id) === k);
  if (!found) throw new Error(`no item ${k}`);
  return found.id;
};

export function withHandoverTask(g: GraphSnapshot): GraphSnapshot {
  return {
    ...g,
    items: [
      ...g.items,
      {
        id: 'orb:item:handover-task',
        kind: 'workItem',
        title: 'Handover: Offline sync → Lena',
        spaceId: g.items.find((i) => i.id === OS)?.spaceId ?? null,
        parentId: OS,
        status: 'todo',
        dueOffsetDays: null,
      },
    ],
    edges: [
      ...g.edges,
      { type: 'assigned', personId: P('lena'), itemId: 'orb:item:handover-task', atOffsetDays: 0 },
    ],
  };
}

export function lenaComments(g: GraphSnapshot, item: string, text: string): GraphSnapshot {
  return {
    ...g,
    edges: [...g.edges, { type: 'commented', personId: P('lena'), itemId: item, atOffsetDays: 0 }],
    comments: [
      ...g.comments,
      { id: `predict:${item}`, itemId: item, authorId: P('lena'), text, atOffsetDays: 0 },
    ],
  };
}

export function lenaTakes(g: GraphSnapshot, item: string): GraphSnapshot {
  return {
    ...g,
    edges: [
      ...g.edges.filter((e) => !(e.type === 'assigned' && e.itemId === item)),
      { type: 'assigned', personId: P('lena'), itemId: item, atOffsetDays: 0 },
    ],
  };
}

export async function scenario(g: GraphSnapshot, pledged: boolean) {
  const src = new FixtureGraphSource(g, REFERENCE);
  const snap = await collectSnapshot(
    src,
    { teamId: 'orb:team:orbit' },
    { fetchedAt: REFERENCE.toISOString(), referenceDate: src.referenceDate },
  );
  const consents = pledged
    ? [{ unitId: OS, personId: P('lena'), state: 'pledged' as const, at: '2026-12-03' }]
    : [];
  const scored = withConsent(snap, consents);
  const report = withBackupNotes(
    analyzeTeam(scored, DEFAULT_SETTINGS),
    scored,
    consents,
    DEFAULT_SETTINGS,
  );
  const os = allScores(report).find((r) => r.id === OS);
  return {
    F: os?.F ?? 0,
    K: os?.K ?? 0,
    label: os?.label ?? 'not ranked',
    load: fragilityLoad(report.ranked),
    knowers: os?.knowers.map((k) => keyOf(k.id)).join(', ') ?? '',
    why: os?.reasons ?? [],
  };
}

const pct = (from: number, to: number) => Math.round(((to - from) / from) * 100);

async function main() {
  const day1 = site();
  const day2 = dayLater(day1);
  const base = await scenario(day1, false);
  const rows: [string, Awaited<ReturnType<typeof scenario>>][] = [
    ['day 1 (baseline)', base],
    ['day 2, ORB-37 counted (2.2.0 live)', await scenario(withHandoverTask(day2), true)],
    ['day 2, ORB-37 excluded (fixed)', await scenario(day2, true)],
    [
      'step 4: Lena takes ORB-8 + comments on it',
      await scenario(
        lenaComments(
          lenaTakes(day2, id(day2, 'os-1')),
          id(day2, 'os-1'),
          'Took this over from Mei: the queue replays offline edits in order, flag offline-sync-v1.',
        ),
        true,
      ),
    ],
    [
      'pairing: Lena comments on ORB-9 only',
      await scenario(
        lenaComments(
          day2,
          id(day2, 'os-2'),
          'Paired with Mei on the scheduler: 5-minute interval, backs off on low battery.',
        ),
        true,
      ),
    ],
  ];
  console.log('| Scenario | ORB-1 F | K | Label | Knowers | ORB load | vs day 1 |');
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const [name, r] of rows)
    console.log(
      `| ${name} | ${r.F.toFixed(2)} | ${r.K.toFixed(2)} | ${r.label} | ${r.knowers} | ${r.load.toFixed(3)} | ${pct(base.load, r.load)}% |`,
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();

// Plan steps read current docs first; a superseded doc comes last, "(history only)" (13 Dec).
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildFixture } from '../seed/lib/fixture';
import { loadSpec } from '../seed/lib/spec';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { historyLast } from '../src/app/plan-order';
import { scrubSteps } from '../src/app/visibility';
import { analyzeTeam } from '../src/engine/analyze';
import { pickUnderstudies } from '../src/engine/pick';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { collectSnapshot } from '../src/scan/collect';

const V1 = "'Retry policy v1 (superseded)'";
const V2 = "'Retry policy v2'";

describe('plan steps: superseded docs last', () => {
  it('a step about the old doc moves last, labelled', () => {
    expect(
      historyLast([`Pair with Lena on NREL-7`, `Read ${V1}`, `Read ${V2}`, 'Take NREL-8 yourself']),
    ).toEqual([
      'Pair with Lena on NREL-7',
      `Read ${V2}`,
      'Take NREL-8 yourself',
      `Read ${V1} (history only)`,
    ]);
  });

  it('in a reading list the old doc is cut and read last on its own', () => {
    expect(
      historyLast([
        `Orientation: read the brief for NREL-4 Webhook retries and ${V1} and ${V2}`,
        'Shadow Lena',
      ]),
    ).toEqual([
      `Orientation: read the brief for NREL-4 Webhook retries and ${V2}`,
      'Shadow Lena',
      `Read ${V1} (history only)`,
    ]);
  });

  it('plans without superseded docs are unchanged, and it is idempotent', () => {
    const plain = ["Read 'Offline sync design'", 'Take ORB-14 yourself'];
    expect(historyLast(plain)).toEqual(plain);
    const once = historyLast([`Read ${V1}`, `Read ${V2}`]);
    expect(historyLast(once)).toEqual(once);
    // Through the display path, with nothing hidden.
    expect(scrubSteps([`Read ${V1}`, `Read ${V2}`], (s) => s)).toEqual(once);
  });

  it('NREL Webhook retries: the engine’s plan, as shown, reads v2 before v1', async () => {
    const REF = new Date('2026-12-03T12:00:00Z');
    const g = buildFixture(
      loadSpec(fileURLToPath(new URL('../seed/nrel.yaml', import.meta.url))),
      'nrel',
    );
    const src = new FixtureGraphSource(g, REF);
    const snap = await collectSnapshot(
      src,
      { teamId: g.teams[0]?.id ?? '' },
      {
        fetchedAt: REF.toISOString(),
        referenceDate: src.referenceDate,
      },
    );
    const row = analyzeTeam(snap, DEFAULT_SETTINGS).ranked.find(
      (r) => r.title === 'Webhook retries',
    );
    const pick = pickUnderstudies(
      snap,
      row?.id ?? '',
      (row?.knowers ?? []).map((k) => k.id),
      { settings: DEFAULT_SETTINGS, now: REF.toISOString(), workload: snap.workload },
    );
    const steps = pick.candidates.find((c) => c.status === 'eligible')?.plan ?? [];
    expect(steps.join('|')).toContain('Retry policy v1');
    const shown = scrubSteps(steps, (s) => s);
    const at = (t: string) => shown.findIndex((s) => s.includes(t));
    expect(at('Retry policy v2')).toBeGreaterThanOrEqual(0);
    expect(at('Retry policy v1')).toBe(shown.length - 1);
    expect(shown.at(-1)).toMatch(/\(history only\)$/);
    expect(shown.filter((s) => s.includes('history only'))).toHaveLength(1);
  });
});

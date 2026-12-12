// Two limits of today's engine, pinned so a change to either is deliberate (NREL Step 2):
// 1. "No good backup": what PICK does when nobody fits.
// 2. Dependencies: each item is scored alone; risk is not carried along "blocks" links.
import { describe, expect, it } from 'vitest';
import { allScores, analyzeTeam } from '../src/engine/analyze';
import { pickUnderstudies } from '../src/engine/pick';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import type { WorkItem } from '../src/engine/types';
import { edge, item, person, snapshot } from './helpers/build';

const opts = { settings: DEFAULT_SETTINGS, now: '2026-12-03T12:00:00Z' };
const own = (who: string, id: string) => [
  edge('created', who, id),
  edge('assigned', who, id),
  edge('reported', who, id),
];

/** Kay alone knows E; Ann and Bo each own unrelated work, so both are doers but share nothing. */
const team = (links: WorkItem['links'] = []) =>
  snapshot({
    people: [person('kay', 'Kay'), person('ann', 'Ann'), person('bo', 'Bo')],
    workItems: [item('E', { links }), item('X'), item('Y')],
    edges: [...own('kay', 'E'), ...own('ann', 'X'), ...own('bo', 'Y')],
  });

describe('no suitable backup', () => {
  it('everyone over capacity: "No safe backup", nobody is suggested', () => {
    const pick = pickUnderstudies(team(), 'E', ['kay'], {
      ...opts,
      workload: { ann: 20, bo: 15 },
    });
    expect(pick.candidates.every((c) => c.status === 'over capacity')).toBe(true);
    expect(pick.plan).toEqual([]);
    expect(pick.noSafeBackup).toBe('No safe backup: Ann and Bo are over capacity.');
  });

  it('today, everyone "new to this work": the closest newcomer is still suggested (a forced pick)', () => {
    // Documents current behaviour (12 Dec): PICK suggests the best eligible candidate even when
    // no candidate has linked or shared work, with an orientation-first plan. A proposed change
    // (not made; engine-v2 is frozen) is in docs/nrel-expected.md, "Step 2".
    const pick = pickUnderstudies(team(), 'E', ['kay'], { ...opts, workload: { ann: 2, bo: 2 } });
    expect(pick.candidates.map((c) => [c.name, c.status, c.newToWork])).toEqual([
      ['Ann', 'eligible', true],
      ['Bo', 'eligible', true],
    ]);
    expect(pick.noSafeBackup).toBeNull();
    expect(pick.plan.length).toBeGreaterThanOrEqual(4); // orientation first
  });
});

describe('dependencies across items ("blocks")', () => {
  it('today each item is scored alone: a fragile blocker does not raise the item it blocks', () => {
    const score = (links: WorkItem['links']) =>
      Object.fromEntries(
        allScores(analyzeTeam(team(links), DEFAULT_SETTINGS)).map((r) => [r.id, r]),
      );
    const alone = score([]);
    const linked = score([{ type: 'blocks', targetId: 'X' }]);
    // The blocker gains only its own "blocks a live item" importance (+0.10)…
    expect(linked.E?.I).toBeCloseTo((alone.E?.I ?? 0) + 0.1, 5);
    expect(linked.E?.F).toBeGreaterThan(alone.E?.F ?? 0);
    // …and the blocked item's fragility is unchanged, though it now waits on single-knower work.
    expect(linked.X?.F).toBe(alone.X?.F);
    expect(linked.X?.I).toBe(alone.X?.I);
  });
});

// Two limits of today's engine, pinned so a change to either is deliberate (NREL Step 2):
// 1. "No good backup": what PICK does when nobody fits.
// 2. Dependencies: each item is scored alone; risk is not carried along "blocks" links.
import { describe, expect, it } from 'vitest';
import { allScores, analyzeTeam } from '../src/engine/analyze';
import { NEWCOMER_ONLY, newcomerOnly } from '../src/app/newcomer';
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
    // no candidate has linked or shared work, with an orientation-first plan. Kept on purpose
    // (D24): the surfaces say so instead, below.
    const pick = pickUnderstudies(team(), 'E', ['kay'], { ...opts, workload: { ann: 2, bo: 2 } });
    expect(pick.candidates.map((c) => [c.name, c.status, c.newToWork])).toEqual([
      ['Ann', 'eligible', true],
      ['Bo', 'eligible', true],
    ]);
    expect(pick.noSafeBackup).toBeNull();
    expect(pick.plan.length).toBeGreaterThanOrEqual(4); // orientation first
  });

  it('every suggestion new to this work: the surfaces say so above them (outside the engine)', () => {
    const pick = pickUnderstudies(team(), 'E', ['kay'], { ...opts, workload: { ann: 2, bo: 2 } });
    expect(newcomerOnly(pick.candidates)).toBe(
      'No one with experience is free. The closest option is a newcomer to train; plan extra time.',
    );
    // Ann over capacity, Bo the only (newcomer) suggestion: still said.
    const busy = pickUnderstudies(team(), 'E', ['kay'], { ...opts, workload: { ann: 20, bo: 2 } });
    expect(newcomerOnly(busy.candidates)).toBe(NEWCOMER_ONLY);
  });

  it('the newcomer line is not shown when anyone suggested has experience, or nobody is', () => {
    // Bo shares work with Kay: no longer new to this work.
    const shared = snapshot({
      people: [person('kay', 'Kay'), person('ann', 'Ann'), person('bo', 'Bo')],
      workItems: [item('E'), item('X'), item('Y'), item('Z')],
      edges: [...own('kay', 'E'), ...own('ann', 'X'), ...own('bo', 'Y')].concat(
        edge('edited', 'kay', 'Z'),
        edge('assigned', 'bo', 'Z'),
      ),
    });
    const pick = pickUnderstudies(shared, 'E', ['kay'], { ...opts, workload: { ann: 2, bo: 2 } });
    expect(pick.candidates.find((c) => c.name === 'Bo')?.newToWork).toBeFalsy();
    expect(newcomerOnly(pick.candidates)).toBeNull();
    // Everyone over capacity: "No safe backup" covers it; no newcomer line.
    const full = pickUnderstudies(team(), 'E', ['kay'], { ...opts, workload: { ann: 20, bo: 15 } });
    expect(newcomerOnly(full.candidates)).toBeNull();
    // A newcomer asked by hand doesn't count: only PICK's own suggestions do.
    expect(
      newcomerOnly([
        { status: 'eligible', newToWork: false },
        { status: 'eligible', newToWork: true, manual: true },
      ]),
    ).toBeNull();
    expect(newcomerOnly([{ status: 'eligible', newToWork: true, manual: true }])).toBeNull();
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

// "Ask someone else" (Step 4 Part G): a lead picks any team member PICK didn't suggest. The
// new hire below exists only in this test's in-memory copy of the fixture, never in the seed.
import { beforeAll, describe, expect, it } from 'vitest';
import { allScores, analyzeTeam } from '../src/engine/analyze';
import { evaluateBackup, manualOptions, pickUnderstudies } from '../src/engine/pick';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { northwind } from './helpers/build';

const NOW = '2026-12-03T12:00:00Z';
const opts = { settings: DEFAULT_SETTINGS, now: NOW };
const p = (k: string) => `nw:person:${k}`;
const BILLING = 'nw:item:billing-retries';
const NEW = p('newhire');

let snap: Snapshot;
let knowers: string[];

beforeAll(async () => {
  const pay = await northwind('nw:team:payments');
  // A new hire: in the team, no edges anywhere.
  snap = {
    ...pay,
    people: [
      ...pay.people,
      { id: NEW, name: 'Noor Haddad', accountType: 'atlassian', teamIds: ['nw:team:payments'] },
    ],
    teams: pay.teams.map((t) =>
      t.id === 'nw:team:payments' ? { ...t, memberIds: [...t.memberIds, NEW] } : t,
    ),
  };
  const row = allScores(analyzeTeam(snap)).find((s) => s.id === BILLING);
  knowers = row?.knowers.map((k) => k.id) ?? [];
});

describe('manual backup ("Ask someone else")', () => {
  it('lists every human in the team and its linked teams except knowers and the people covered', () => {
    expect(knowers).toEqual([p('priya')]);
    const names = manualOptions(snap, knowers).map((o) => o.name);
    expect(names).toEqual(['Ali', 'Lena', 'Mei', 'Noor', 'Omar', 'Sam']);
    expect(names).not.toContain('Priya');
    // With Sam out too, Sam is covered and not offered either.
    expect(manualOptions(snap, knowers, [p('sam')]).map((o) => o.name)).toEqual([
      'Ali',
      'Lena',
      'Mei',
      'Noor',
      'Omar',
    ]);
    // Bots are never offered.
    expect(
      snap.people
        .filter((x) => x.accountType !== 'atlassian')
        .every((b) => !manualOptions(snap, knowers).some((o) => o.id === b.id)),
    ).toBe(true);
  });

  it('never evaluates a current knower or someone out as a backup', () => {
    expect(() => evaluateBackup(snap, BILLING, knowers, p('priya'), opts)).toThrow(
      /already knows this work or is out/,
    );
    expect(() =>
      evaluateBackup(snap, BILLING, knowers, p('sam'), { ...opts, out: [p('sam')] }),
    ).toThrow(/already knows this work or is out/);
    expect(() => evaluateBackup(snap, BILLING, knowers, 'nw:person:nobody', opts)).toThrow(
      /Only people in the team or a team sharing its spaces/,
    );
    // Mei is in a linked team: she can be evaluated ("Could Mei cover PAY-1?").
    expect(evaluateBackup(snap, BILLING, knowers, p('mei'), opts).name).toBe('Mei');
  });

  it('labels a new hire "new to this work" with a longer plan that starts with orientation', () => {
    // PICK can't suggest them: no graph history.
    const suggested = pickUnderstudies(snap, BILLING, knowers, { ...opts, top: 10 });
    expect(suggested.candidates.map((c) => c.id)).not.toContain(NEW);
    const c = evaluateBackup(snap, BILLING, knowers, NEW, opts);
    expect(c).toMatchObject({
      name: 'Noor',
      manual: true,
      newToWork: true,
      status: 'eligible',
      closeness: 0,
    });
    expect(c.reasons[0]).toBe('new to this work: no linked or shared work in the graph yet');
    expect(c.plan.length).toBeGreaterThanOrEqual(4);
    expect(c.plan[0]).toMatch(
      /^Orientation: read the brief for (PAY-\d+ )?Billing retries and 'Retry backoff design'$/,
    );
    expect(c.plan.findIndex((s) => s.startsWith('Shadow Priya on '))).toBeGreaterThan(0);
    expect(c.plan.some((s) => / yourself, with Priya reviewing$/.test(s))).toBe(true);
    expect(c.plan.at(-1)).toMatch(/^Own /);
    // Every item in the plan is a real item of the unit (built from the graph, not invented).
    const keys = new Set(snap.workItems.map((w) => w.key).filter(Boolean));
    for (const k of c.plan.join(' ').match(/PAY-\d+/g) ?? []) expect(keys.has(k)).toBe(true);
  });

  it('keeps someone with linked work as a normal backup, with the usual plan', () => {
    const sam = evaluateBackup(snap, BILLING, knowers, p('sam'), opts);
    expect(sam.newToWork).toBeUndefined();
    expect(sam.plan[0]).not.toMatch(/^Orientation/);
    expect(sam.manual).toBe(true);
  });

  it('evaluates an over-capacity pick honestly, with the cap in its reasons', () => {
    const ali = evaluateBackup(snap, BILLING, knowers, p('ali'), opts);
    expect(ali.status).toBe('over capacity');
    expect(ali.open).toBeGreaterThanOrEqual(DEFAULT_SETTINGS.overloadCap);
    expect(ali.reason).toMatch(/over capacity: at or above the cap of \d+ open items/);
  });

  it('a commenter-only person (a broadcaster) can be picked by hand, and is new to this work', () => {
    const lena = evaluateBackup(snap, BILLING, knowers, p('lena'), opts);
    expect(lena.newToWork).toBe(true);
  });
});

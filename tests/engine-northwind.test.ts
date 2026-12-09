// Step 2 end check 2: on the fixture, PAY-1 "Billing retries" is the top fragile item, Priya its
// sole knower, and R6/R7 match docs/northwind.md and seed/ground-truth.json.
import { describe, expect, it } from 'vitest';
import truth from '../seed/ground-truth.json';
import { allScores, analyzeTeam, classicLine } from '../src/engine/analyze';
import { liveConditions } from '../eval/live';
import { northwind } from './helpers/build';

const nw = (k: string) => `nw:item:${k}`;
const reports = async () => ({
  payments: analyzeTeam(await northwind('nw:team:payments')),
  platform: analyzeTeam(await northwind('nw:team:platform')),
});

describe('Northwind, against the ground truth', async () => {
  const { payments, platform } = await reports();

  it('ranks Billing retries first, with Priya its sole knower', () => {
    const top = payments.ranked[0];
    expect(top?.id).toBe(nw('billing-retries'));
    expect(top?.knowers.map((k) => k.name)).toEqual(['Priya']);
    expect(top?.reason).toMatch(/^Only Priya has worked on this in the last 45 days/);
    expect(top?.reason).toContain("linked to goal 'Q1 2027: cut failed payments 30%'");
    expect(top?.reason).toContain('due in 9 days');
  });

  it('labels every live tracked item as the ground truth does', () => {
    const scored = new Map([...allScores(payments), ...allScores(platform)].map((s) => [s.id, s]));
    for (const t of truth.items.filter((i) => i.live))
      expect({ id: t.id, label: scored.get(nw(t.id))?.label }).toEqual({
        id: t.id,
        label: t.fragility,
      });
    // R4: done work is never ranked.
    expect(scored.has(nw('old-dashboard'))).toBe(false);
  });

  it('puts every high item above every medium one, and mediums above lows', () => {
    const order = { high: 0, medium: 1, low: 2 } as const;
    for (const r of [payments, platform]) {
      const labels = r.ranked.map((s) => order[s.label]);
      expect(labels).toEqual([...labels].sort((a, b) => a - b));
    }
  });

  it('finds exactly the knowers of the ground truth (both follow R2)', () => {
    const scored = new Map([...allScores(payments), ...allScores(platform)].map((s) => [s.id, s]));
    const mismatches = truth.items
      .filter((t) => t.live)
      .filter((t) => {
        const mine = (scored.get(nw(t.id))?.knowers ?? []).map((k) => k.id.split(':').pop());
        return [...mine].sort().join() !== [...t.knowers].sort().join();
      })
      .map((t) => t.id);
    expect(mismatches).toEqual([]);
  });

  it('computes R6 = 1 for both teams, naming the people and the items', () => {
    const p = truth.busFactors.find((b) => b.team === 'payments');
    expect(payments.critical.value).toBe(p?.critical.value);
    expect(
      payments.critical.groups.map((g) => [g.people.map((m) => m.name), g.stalls[0]?.title]),
    ).toEqual([
      [['Priya'], 'Billing retries'],
      [['Ali'], 'Ledger reconciliation'],
    ]);
    expect(platform.critical.value).toBe(1);
    expect(platform.critical.groups[0]?.people.map((m) => m.name)).toEqual(['Mei']);
  });

  it('computes R7 exactly as the ground truth: removal order, share and weight', () => {
    for (const [r, team] of [
      [payments, 'payments'],
      [platform, 'platform'],
    ] as const) {
      const t = truth.busFactors.find((b) => b.team === team)?.classic;
      expect(r.classic.value).toBe(t?.value);
      expect(r.classic.removed.map((m) => m.id.split(':').pop())).toEqual(t?.removed);
      expect(r.classic.orphanedShare).toBe(t?.orphanedShare);
      expect(r.classic.totalWeight).toBe(t?.totalWeight);
    }
  });

  it('contrasts the two bus factors in one sentence, as northwind.md does', () => {
    expect(payments.contrast).toBe(
      'The classic truck factor says Northwind Payments survives any 2 people being out. But ' +
        'just one absence (Priya) stalls a goal-linked epic due in 9 days.',
    );
    expect(classicLine(payments.classic.value)).toBe(
      'Classic truck factor: 3 (the team only stalls if 3 people are out)',
    );
  });

  it('dampens Lena as a broadcaster and never counts her as a knower (R1, R2)', () => {
    expect(payments.broadcasters.map((b) => b.name)).toEqual(['Lena']);
    for (const s of allScores(payments)) expect(s.knowers.map((k) => k.name)).not.toContain('Lena');
    const design = allScores(payments).find((s) => s.id === nw('retry-backoff-design'));
    expect(design?.knowers.map((k) => k.name)).toEqual(['Priya']);
    expect(design?.reason).toContain("documents 'Billing retries'");
  });

  it('is deterministic: the same snapshot gives byte-identical reports', async () => {
    const again = await reports();
    expect(JSON.stringify(again.payments)).toBe(JSON.stringify(payments));
  });

  it('still reads "due in 9 days" when the fixture loads on another day', async () => {
    const later = analyzeTeam(
      await northwind('nw:team:payments', new Date('2027-01-12T09:00:00Z')),
    );
    expect(later.ranked[0]?.id).toBe(nw('billing-retries'));
    expect(later.ranked[0]?.reason).toContain('due in 9 days');
  });
});

describe('under live conditions (first live scan, 7 Dec)', () => {
  it('keeps PAY-1 first with its design doc attached, 4 days later and without page comments', async () => {
    const snap = liveConditions(await northwind('nw:team:payments'));
    const r = analyzeTeam(snap);
    const [top] = r.ranked;
    expect(top?.id).toBe(nw('billing-retries'));
    expect(top?.reason).toContain('due in 5 days');
    expect(top?.docs.map((d) => d.title)).toEqual(['Retry backoff design']);
    // K counts knowledge edges only, so Lena's comments no longer lift PAY-1's K (it is 1).
    expect(top?.K).toBe(1);
    expect(top?.F).toBe(top?.ownF);
    expect(top?.reason).toContain("linked doc 'Retry backoff design': known only by Priya");
    expect(r.ranked.some((s) => s.kind === 'page' && s.title === 'Retry backoff design')).toBe(
      false,
    );
  });

  it('keeps a page that documents nothing ranked as its own row', async () => {
    const r = analyzeTeam(await northwind('nw:team:payments'));
    expect(r.ranked.find((s) => s.title === 'Payments team onboarding')?.kind).toBe('page');
  });
});

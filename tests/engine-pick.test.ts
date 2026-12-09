import { describe, expect, it } from 'vitest';
import truth from '../seed/ground-truth.json';
import { allScores, analyzeTeam, type TeamReport } from '../src/engine/analyze';
import { canMove, consentEdges, effectiveState, withConsent } from '../src/engine/consent';
import {
  buildGraph,
  personalizedPageRank,
  pickUnderstudies,
  presentPick,
  type Consent,
} from '../src/engine/pick';
import { buildScope } from '../src/engine/scope';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { edge, item, northwind, person, snapshot } from './helpers/build';

const NOW = '2026-12-03T12:00:00Z';
const id = (key: string) => `nw:person:${key}`;
const unit = (key: string) => `nw:item:${key}`;
const opts = { settings: DEFAULT_SETTINGS, now: NOW };

function pickFor(snap: Snapshot, report: TeamReport, key: string, extra = {}) {
  const s = allScores(report).find((x) => x.id === unit(key));
  if (!s) throw new Error(`${key} is not scored`);
  return pickUnderstudies(
    snap,
    s.id,
    s.knowers.map((k) => k.id),
    { ...opts, ...extra },
  );
}

describe('PICK on Northwind', async () => {
  const pay = await northwind('nw:team:payments');
  const plat = await northwind('nw:team:platform');
  const payReport = analyzeTeam(pay);
  const platReport = analyzeTeam(plat);

  it('picks the ground truth understudy first for every fragile item', () => {
    for (const t of truth.items.filter((i) => i.understudy)) {
      const [snap, r] = t.team === 'payments' ? [pay, payReport] : [plat, platReport];
      expect(pickFor(snap, r, t.id).candidates[0]?.id, t.id).toBe(id(t.understudy as string));
    }
  });

  it('explains PAY-1 with the real linked items, the team and the workload', () => {
    const top = pickFor(pay, payReport, 'billing-retries').candidates[0];
    expect(top?.linkedItems).toEqual(['Refund webhooks', 'Rule simulator']);
    expect(top?.reason).toBe(
      'works on 2 items linked to Billing retries (Refund webhooks and Rule simulator) · ' +
        'co-worked with Priya on 4 items · same team · 7 open items',
    );
  });

  it('follows the absences: Sam in A, Mei across teams in B', () => {
    for (const a of truth.absences) {
      const want = { ...a.understudies, ...('crossTeam' in a ? a.crossTeam : {}) };
      for (const [key, who] of Object.entries(want)) {
        const p = pickFor(pay, payReport, key, { out: a.out.map(id) });
        expect(p.candidates[0]?.id, `${a.id} ${key}`).toBe(id(who as string));
      }
    }
  });

  it('never picks the overloaded (R3), shows them as over capacity instead', () => {
    const p = pickFor(pay, payReport, 'billing-retries', { out: [id('sam')] });
    const ali = p.candidates.find((c) => c.id === id('ali'));
    expect(ali?.status).toBe('over capacity');
    expect(ali?.reason).toMatch(/over capacity: at or above the cap of 15 open items \(R3\)/);
    expect(p.candidates[0]?.status).toBe('eligible');
  });

  it('shows an over-capacity person flagged, never as a pick, wherever the list is cut', () => {
    // Live, 8 Dec: Sam, Omar and Mei filled the top 3, and Ali (16 open) vanished from Rovo.
    const p = pickFor(pay, payReport, 'billing-retries', {
      workload: { [id('sam')]: 7, [id('omar')]: 6, [id('mei')]: 6, [id('ali')]: 16 },
    });
    const shown = presentPick(p, [], NOW);
    const eligible = shown.candidates.filter((c) => c.status === 'eligible');
    expect(eligible.map((c) => c.name).slice(0, 1)).toEqual(['Sam']);
    expect(eligible.length).toBeLessThanOrEqual(3);
    expect(shown.candidates.find((c) => c.id === id('ali'))).toMatchObject({
      status: 'over capacity',
      open: 16,
    });
    expect(shown.plan).toEqual(eligible[0]?.plan);
  });

  it('never picks comment-only people (R2) or current knowers (R9)', () => {
    for (const key of ['billing-retries', 'chargebacks', 'ledger-reconciliation']) {
      const p = pickFor(pay, payReport, key);
      const ids = p.candidates.map((c) => c.id);
      expect(ids).not.toContain(id('lena'));
      for (const k of p.covering) expect(ids).not.toContain(k.id);
    }
    expect(pickFor(pay, payReport, 'chargebacks').covering.map((c) => c.name)).toEqual([
      'Ali',
      'Priya',
    ]);
  });

  it('suppresses a decline for 30 days, then lets the candidate back', () => {
    const declined: Consent = {
      unitId: unit('billing-retries'),
      personId: id('sam'),
      state: 'declined',
      at: NOW,
    };
    const soon = pickFor(pay, payReport, 'billing-retries', { consents: [declined] });
    expect(soon.candidates[0]?.id).not.toBe(id('sam'));
    expect(soon.candidates.find((c) => c.id === id('sam'))?.status).toBe('declined');
    const later = pickFor(pay, payReport, 'billing-retries', {
      consents: [declined],
      now: '2027-01-02T12:00:00Z',
    });
    expect(later.candidates[0]).toMatchObject({ id: id('sam'), status: 'eligible' });
  });

  it('builds a 3–5 step learn-by-doing plan from real items and pages', () => {
    const plan = pickFor(pay, payReport, 'billing-retries').plan;
    expect(plan.length).toBeGreaterThanOrEqual(3);
    expect(plan.length).toBeLessThanOrEqual(5);
    expect(plan[0]).toBe(
      'Pair with Priya on Decline-code classifier (soft vs hard) (child of Billing retries)',
    );
    expect(plan).toContain("Read 'Retry backoff design'");
    const pagePlan = pickFor(pay, payReport, 'retry-backoff-design').plan;
    expect(pagePlan[0]).toBe("Read 'Retry backoff design' with Priya");
  });

  it('is deterministic', () => {
    const a = pickFor(pay, payReport, 'ledger-reconciliation');
    const b = pickFor(pay, payReport, 'ledger-reconciliation');
    expect(a).toEqual(b);
  });

  describe('consent changes the next scan', () => {
    const before = payReport.ranked.find((s) => s.id === unit('billing-retries'));
    const rescan = (state: Consent['state']) =>
      analyzeTeam(
        withConsent(pay, [
          { unitId: unit('billing-retries'), personId: id('sam'), state, at: NOW },
        ]),
      ).ranked.find((s) => s.id === unit('billing-retries'));

    it('a pledge lowers F but does not make a knower', () => {
      const after = rescan('pledged');
      expect(after?.K).toBeGreaterThan(before?.K ?? 0);
      expect(after?.ownF).toBeLessThan(before?.ownF ?? 0);
      expect(after?.knowers.map((k) => k.name)).toEqual(['Priya']);
    });

    it('training lowers it further', () => {
      expect(rescan('trained')?.ownF).toBeLessThan(rescan('pledged')?.ownF ?? 0);
    });

    it('a request or a decline changes nothing', () => {
      expect(rescan('requested')?.ownF).toBe(before?.ownF);
      expect(rescan('declined')?.ownF).toBe(before?.ownF);
    });

    it('counts consent edges as their own source', () => {
      const snap = withConsent(pay, [
        { unitId: unit('billing-retries'), personId: id('sam'), state: 'pledged', at: NOW },
      ]);
      // The item and the design doc the plan has Sam read.
      expect(snap.meta.sourceCounts.consent).toBe(2);
      expect(snap.meta.sourceCounts.fixture).toBe(pay.meta.sourceCounts.fixture);
    });

    it('a trained backup knows the docs the plan had them read: the row F drops (D10)', () => {
      const rowOf = (r: TeamReport) => allScores(r).find((x) => x.id === unit('billing-retries'));
      const before = rowOf(analyzeTeam(pay));
      const added = consentEdges(
        [{ unitId: unit('billing-retries'), personId: id('sam'), state: 'trained', at: NOW }],
        pay,
      );
      expect(added.map((e) => [e.type, e.targetId])).toEqual([
        ['trained', unit('billing-retries')],
        ['trained', unit('retry-backoff-design')],
      ]);
      const after = rowOf(
        analyzeTeam(
          withConsent(pay, [
            { unitId: unit('billing-retries'), personId: id('sam'), state: 'trained', at: NOW },
          ]),
        ),
      );
      // The folded Priya-only design doc no longer holds the row up: its F drops, and the row
      // is the larger of the item's and its docs' F (live on 9 Dec the doc set the row's F).
      const docF = (r: typeof before) => r?.docs.find((d) => d.title === 'Retry backoff design')?.F;
      expect(docF(after)).toBeLessThan((docF(before) ?? 0) / 2);
      expect(after?.F).toBe(Math.max(after?.ownF ?? 0, ...(after?.docs ?? []).map((d) => d.F)));
      expect(after?.F).toBeLessThan(before?.F ?? 0);
      expect(after?.docs[0]?.knowers.map((k) => k.name).sort()).toContain('Sam');
      // A pledge (0.5) covers the doc too, with less weight than training.
      const pledged = rowOf(
        analyzeTeam(
          withConsent(pay, [
            { unitId: unit('billing-retries'), personId: id('sam'), state: 'pledged', at: NOW },
          ]),
        ),
      );
      expect(pledged?.F).toBeGreaterThanOrEqual(after?.F ?? 0);
      process.stderr.write(
        `ROWF ${before?.F} ${before?.ownF} -> pledged ${pledged?.F} trained ${after?.F} own ${after?.ownF}\n`,
      );
    });
  });
});

describe('consent states', () => {
  const c = (state: Consent['state'], at = NOW): Consent => ({
    unitId: 'u',
    personId: 'p',
    state,
    at,
  });

  it('expires an unanswered request after 14 days', () => {
    expect(effectiveState(c('requested'), '2026-12-16T12:00:00Z')).toBe('requested');
    expect(effectiveState(c('requested'), '2026-12-17T12:00:00Z')).toBe('expired');
    expect(effectiveState(c('pledged'), '2027-06-01T00:00:00Z')).toBe('pledged');
    expect(effectiveState(undefined, NOW)).toBeNull();
  });

  it('allows only the loop’s moves', () => {
    expect(canMove(null, 'requested')).toBe(true);
    expect(canMove(null, 'pledged')).toBe(false);
    expect(canMove('requested', 'pledged')).toBe(true);
    expect(canMove('pledged', 'trained')).toBe(true);
    expect(canMove('trained', 'declined')).toBe(false);
    expect(canMove('expired', 'requested')).toBe(true);
  });

  it('turns only pledges and training into edges', () => {
    const edges = consentEdges([c('requested'), c('pledged'), c('trained'), c('declined')]);
    expect(edges.map((e) => [e.type, e.source, e.at])).toEqual([
      ['pledged', 'consent', '2026-12-03'],
      ['trained', 'consent', '2026-12-03'],
    ]);
  });
});

describe('PICK on small graphs', () => {
  it('keeps PageRank mass at 1 and closest first', () => {
    const snap = snapshot({
      people: [person('a'), person('b'), person('c')],
      workItems: [item('x'), item('y', { links: [{ type: 'relates', targetId: 'x' }] }), item('z')],
      edges: [edge('created', 'a', 'x'), edge('created', 'b', 'y'), edge('created', 'c', 'z')],
    });
    const r = personalizedPageRank(buildGraph(snap, buildScope(snap), DEFAULT_SETTINGS), 'i:x');
    const total = [...r.values()].reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1, 6);
    expect(r.get('p:b') ?? 0).toBeGreaterThan(r.get('p:c') ?? 0);
  });

  it('says why there is no safe backup', () => {
    const snap = snapshot({
      people: [person('a'), person('b'), person('c')],
      workItems: [item('x'), ...Array.from({ length: 15 }, (_, i) => item(`t${i}`))],
      edges: [
        edge('created', 'a', 'x'),
        ...Array.from({ length: 15 }, (_, i) => edge('assigned', 'b', `t${i}`)),
        edge('commented', 'c', 'x'),
      ],
    });
    const p = pickUnderstudies(snap, 'x', ['a'], opts);
    expect(p.noSafeBackup).toBe(
      'No safe backup: b is over capacity (R3); c only commented or did no work here (R2).',
    );
    expect(p.plan).toEqual([]);
  });

  it('uses the site-wide workload when the scan provides it', () => {
    const snap = snapshot({
      people: [person('a'), person('b'), person('c')],
      workItems: [item('x'), item('y', { links: [{ type: 'relates', targetId: 'x' }] })],
      edges: [edge('created', 'a', 'x'), edge('created', 'b', 'y'), edge('created', 'c', 'y')],
    });
    const p = pickUnderstudies(snap, 'x', ['a'], { ...opts, workload: { b: 20, c: 2 } });
    expect(p.candidates.map((c) => [c.name, c.status, c.open])).toEqual([
      ['c', 'eligible', 2],
      ['b', 'over capacity', 20],
    ]);
  });
});

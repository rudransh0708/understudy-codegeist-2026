// Part C: sample mode tells the same story as the evaluation (seed/ground-truth.json), with no
// graph calls, no AI call and no writes. A judge who never scans still sees FIND → PICK → DRAFT.
import { describe, expect, it } from 'vitest';
import truth from '../seed/ground-truth.json';
import { plainError } from '../src/app/errors';
import { HandoverService, SAMPLE_ABSENCE } from '../src/app/handover';
import { SAMPLE_BRIEF_MODEL } from '../src/app/sample-brief-model';
import { Service } from '../src/app/service';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryJira } from './helpers/memory-jira';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';

const PROJECT = { id: '77777', key: 'JUDGE' };
const NOW = new Date('2026-12-03T12:00:00Z');
const id = (k: string) => `nw:item:${k}`;

function setup(now = NOW) {
  const store = new MemoryStore();
  const kv = new MemoryKv();
  const jira = new MemoryJira();
  const service = new Service({
    store,
    kv,
    source: () => {
      throw new Error('the sample makes no graph calls');
    },
    now: () => now,
    newId: () => 'x',
  });
  const handover = new HandoverService({
    scans: store,
    consents: new MemoryConsents(),
    plans: new MemoryPlans(),
    briefs: new MemoryBriefs(),
    model: async () => {
      throw new Error('the sample makes no AI call');
    },
    description: async () => '',
    page: async () => ({ title: '', adf: null }),
    pageComments: async () => [],
    jira,
    now: () => now,
    kv,
  });
  return { service, handover, jira };
}

describe('sample mode matches the evaluation story', () => {
  it('FIND: the ranked list leads with the truth’s high items', async () => {
    const { service } = setup();
    const r = await service.results('judge', PROJECT);
    expect(r).toMatchObject({ source: 'sample', sample: true, hasScan: false });
    const high = truth.items
      .filter((i) => i.team === 'payments' && i.live && i.fragility === 'high')
      .map((i) => id(i.id));
    const ranked = r.report?.ranked ?? [];
    expect(ranked[0]?.id).toBe(id('billing-retries'));
    expect(ranked[0]?.label).toBe('high');
    for (const h of high)
      expect(ranked.some((x) => x.id === h || x.docs.some((d) => d.id === h))).toBe(true);
    expect(r.report?.critical.value).toBe(1);
  });

  it('the coverage line tells the sample’s story: one plan in progress, one done, fragility down', async () => {
    const { service, handover } = setup();
    const r = await service.results('judge', PROJECT);
    const billing = r.report?.ranked.find((x) => x.id === id('billing-retries'));
    // The pledge lowers it (0.85 → 0.77) but never makes Sam a knower: Priya alone knows it.
    expect(billing?.before?.F).toBe(0.85);
    expect(billing?.F).toBeCloseTo(0.774, 3);
    expect(billing?.knowers.map((k) => k.name)).toEqual(['Priya']);
    expect(billing?.pick?.candidates[0]?.name).toBe('Sam');
    // The later stage: Sam trained on Ledger reconciliation (0.47 → 0.37); Ali still knows it.
    const ledger = r.report?.ranked.find((x) => x.id === id('ledger-reconciliation'));
    expect(ledger?.before?.F).toBe(0.47);
    expect(ledger?.F).toBeCloseTo(0.368, 3);
    const c = await handover.coverage('judge', PROJECT, { sample: true });
    expect(c.sentence).toBe(
      '2 of 5 fragile items have a backup who said yes · 1 handover plan in progress, 1 done · fragility down 11% since 26 Nov',
    );
  });

  it('PICK: the simulator opens on absence A (Priya out 15–31 Dec): Billing retries stalls, Sam covers', async () => {
    const { handover } = setup();
    const a = truth.absences.find((x) => x.id === 'A');
    const sim = await handover.simulate('judge', PROJECT, {});
    expect(sim.sample).toBe(true);
    expect(sim.out.map((p) => p.name)).toEqual(['Priya']);
    expect({ from: sim.from, to: sim.to }).toEqual({ from: '2026-12-15', to: '2026-12-31' });
    const stalled = sim.stalled.map((s) => s.id).sort();
    expect(stalled).toEqual((a?.stalls ?? []).map(id).sort());
    const billing = sim.stalled.find((s) => s.id === id('billing-retries'));
    expect(billing?.understudy?.name).toMatch(/^Sam/);
  });

  it('DRAFT: the item panel shows the recorded brief, cited and verified, with no AI call', async () => {
    const { handover } = setup();
    const view = await handover.view('judge', PROJECT, id('billing-retries'));
    expect(view.sample).toBe(true);
    expect(view.pick?.candidates[0]?.name).toMatch(/^Sam/);
    expect(view.pick?.plan.length).toBeGreaterThan(0);
    expect(view.brief?.model).toBe(SAMPLE_BRIEF_MODEL);
    expect(view.brief?.costUsd).toBe(0);
    const decisions = view.brief?.brief?.decisions ?? [];
    expect(decisions.length).toBeGreaterThan(0);
    for (const d of decisions) expect(view.brief?.citations[d.commentId]).toBeTruthy();
    // The recording's unsupported decision was dropped by the verifier, as in the eval.
    expect(view.brief?.dropped.length).toBeGreaterThan(0);
  });

  it('writes are off: asking and creating plans say to scan your own team', async () => {
    const { handover, jira } = setup();
    const asked = await handover
      .ask('judge', PROJECT, id('billing-retries'), 'nw:person:sam')
      .catch((e: unknown) => e);
    expect(plainError(asked).summary).toMatch(/Scan JUDGE first/);
    // The one write reports its refusal as a result, as Rovo's CREATE action shows it.
    const plan = await handover
      .createPlan('judge', PROJECT, id('billing-retries'), 'nw:person:sam')
      .catch((e: unknown) => ({ status: 'error' as const, error: plainError(e).summary }));
    expect(plan).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/Scan JUDGE first/),
    });
    expect(jira.created).toEqual([]);
  });

  it('never looks stale: in January 2027 every sample date is shifted to that day', async () => {
    const jan = new Date('2027-01-20T09:00:00Z');
    const { service, handover } = setup(jan);
    const a = truth.absences.find((x) => x.id === 'A');
    expect(SAMPLE_ABSENCE).toEqual(a?.window);
    const r = await service.results('judge', PROJECT);
    // Scan date, due dates and "due in N days" all count from the viewer's today.
    expect(r.report?.referenceDate).toBe('2027-01-20');
    const billing = r.report?.ranked.find((x) => x.id === id('billing-retries'));
    const due = billing?.factors.find((f) => f.kind === 'due');
    expect(due?.text).toMatch(/due in 9 days/);
    const sim = await handover.simulate('judge', PROJECT, {});
    expect({ from: sim.from, to: sim.to }).toEqual({ from: '2027-02-01', to: '2027-02-17' });
    expect(sim.stalled.map((s) => s.id).sort()).toEqual((a?.stalls ?? []).map(id).sort());
    for (const s of sim.stalled)
      for (const d of s.dueInWindow) expect(d.due >= '2027-01-20').toBe(true);
    const view = await handover.view('judge', PROJECT, id('billing-retries'));
    expect(view.scan.scoredOn).toBe('2027-01-20');
    expect(JSON.stringify(view)).not.toMatch(/2026-1[12]-/);
  });

  it('a project someone has scanned opens on that scan; "View sample" still works', async () => {
    const { service } = setup();
    // Covered with a real scan in tests/visibility.test.ts; here: the sample switch alone.
    expect(await service.results('judge', PROJECT, { sample: true })).toMatchObject({
      source: 'sample',
      hasScan: false,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { HandoverService, planStatus } from '../src/app/handover';
import { Service, type KeyValue } from '../src/app/service';
import type { BriefModel } from '../src/llm/brief';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './helpers/fake-site';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryStore } from './helpers/memory-store';

const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
const LEAD = 'acc-omar';
const SAM = 'acc-sam';

class MemoryKv implements KeyValue {
  m = new Map<string, unknown>();
  async get<T>(k: string) {
    return this.m.get(k) as T | undefined;
  }
  async set(k: string, v: unknown) {
    this.m.set(k, v);
  }
}

/** A model that cites the first comment in the input, word for word. */
function echoModel(): BriefModel & { calls: number } {
  const m = {
    model: 'claude-sonnet-5-5',
    calls: 0,
    async call(messages: { content: string }[]) {
      m.calls += 1;
      const line = (messages[1]?.content ?? '').split('\n').find((l) => l.startsWith('[comment '));
      const [, id, text] =
        /^\[comment ([^\]]+)\] on \S+(?: \S+)* by [^:]+: (.*)$/.exec(line ?? '') ?? [];
      return {
        arguments: {
          summary: 'A summary in neutral third person.',
          decisions: id ? [{ text: text ?? '', commentId: id }] : [],
          openQuestions: [],
          risks: [],
        },
        usage: { input_tokens: 1000, output_tokens: 400 },
        costUsd: 0.006,
      };
    },
  };
  return m as never;
}

async function setup() {
  let now = new Date('2026-12-03T12:00:00Z');
  let n = 0;
  const scans = new MemoryStore();
  const consents = new MemoryConsents();
  const plans = new MemoryPlans();
  const briefs = new MemoryBriefs();
  const model = echoModel();
  const clock = () => now;
  const service = new Service({
    store: scans,
    kv: new MemoryKv(),
    source: () =>
      new TwgGraphSource({
        call: fakeGraph(),
        rest: new RestGraphSource(fakeRest()),
        cloudId: CLOUD,
        policy: instantPolicy,
      }),
    now: clock,
    newId: () => `s${++n}`,
    consents: (projectId) => consents.forProject(projectId),
  });
  const handover = new HandoverService({
    scans,
    consents,
    plans,
    briefs,
    model: async () => model,
    description: async (key) => `Description of ${key}.`,
    now: clock,
  });
  const scan = async () => {
    let p = await service.start(LEAD, PAY, false);
    while (p.status === 'details') p = await service.batch(LEAD, PAY);
    return (await service.results(LEAD, PAY)).report;
  };
  return {
    service,
    handover,
    scan,
    consents,
    plans,
    briefs,
    model,
    advance: (days: number) => (now = new Date(now.getTime() + days * 86_400_000)),
  };
}

const unitOf = async (h: HandoverService, key: string) => h.unitFor(LEAD, PAY, key);

describe('PICK, consent and the one write (service)', () => {
  it('shows sample picks read-only before a scan, then the lead’s own', async () => {
    const { handover, scan, service } = await setup();
    await service.results(LEAD, PAY); // sets up the sample report
    const sample = await handover.view(LEAD, PAY, 'nw:item:billing-retries');
    expect(sample.sample).toBe(true);
    expect(sample.pick?.candidates[0]?.name).toBe('Sam');
    await expect(
      handover.ask(LEAD, PAY, 'nw:item:billing-retries', 'nw:person:sam'),
    ).rejects.toThrow(/read-only/);
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const view = await handover.view(LEAD, PAY, unit);
    expect(view.sample).toBe(false);
    expect(view.pick?.candidates[0]).toMatchObject({ id: SAM, name: 'Sam', status: 'eligible' });
    expect(view.pick?.candidates[0]?.reason).toMatch(/works on 2 items linked to Billing retries/);
    expect(view.pick?.plan.length).toBeGreaterThanOrEqual(3);
  });

  it('maps a child item to its epic', async () => {
    const { handover, scan } = await setup();
    await scan();
    const report = await handover.view(LEAD, PAY, await unitOf(handover, 'PAY-1'));
    expect(report.item.key).toBe('PAY-1');
    await expect(unitOf(handover, 'PAY-999')).rejects.toThrow(/not in your last scan/);
  });

  it('runs the consent loop as the candidate, and a pledge lowers F on the next scan', async () => {
    const { handover, scan, consents, advance } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const before = (await handover.view(LEAD, PAY, unit)).item;
    await handover.ask(LEAD, PAY, unit, SAM);
    await expect(handover.ask(LEAD, PAY, unit, SAM)).rejects.toThrow(/already requested/);
    expect((await handover.mine(SAM)).map((r) => [r.itemKey, r.state])).toEqual([
      ['PAY-1', 'requested'],
    ]);
    // Only Sam can answer Sam's request.
    await expect(handover.answer(LEAD, PAY.id, unit, 'pledged')).rejects.toThrow(
      /no backup request for you/,
    );
    await expect(handover.answer(SAM, PAY.id, unit, 'trained')).rejects.toThrow(
      /can’t become trained/,
    );
    await handover.answer(SAM, PAY.id, unit, 'pledged');
    expect((await handover.view(LEAD, PAY, unit)).pick?.candidates[0]?.consent).toBe('pledged');
    advance(1);
    await scan();
    const after = (await handover.view(LEAD, PAY, unit)).item;
    expect(after.F).toBeLessThan(before.F);
    expect(after.before).toMatchObject({ F: before.F, K: before.K });
    expect(after.knowers).toEqual(['Priya']);
    await handover.answer(SAM, PAY.id, unit, 'trained');
    expect(consents.events.map((e) => e.state)).toEqual(['requested', 'pledged', 'trained']);
  });

  it('hides a decline for 30 days and expires unanswered requests after 14', async () => {
    const { handover, scan, advance } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    await handover.ask(LEAD, PAY, unit, SAM);
    await handover.answer(SAM, PAY.id, unit, 'declined');
    const view = await handover.view(LEAD, PAY, unit);
    expect(view.pick?.candidates[0]?.id).not.toBe(SAM);
    expect(view.pick?.candidates.find((c) => c.id === SAM)?.status).toBe('declined');
    advance(31);
    expect((await handover.view(LEAD, PAY, unit)).pick?.candidates[0]?.id).toBe(SAM);

    const ledger = await unitOf(handover, 'PAY-3');
    await handover.ask(LEAD, PAY, ledger, SAM);
    advance(14);
    expect((await handover.mine(SAM)).find((r) => r.unitId === ledger)?.state).toBe('expired');
    await handover.view(LEAD, PAY, ledger); // stores the expiry
    await handover.ask(LEAD, PAY, ledger, SAM); // and a new request is allowed
  });

  it('never lets anyone ask an over-capacity or non-suggested person', async () => {
    const { handover, scan } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    await expect(handover.ask(LEAD, PAY, unit, 'acc-lena')).rejects.toThrow(
      /not a suggested backup/,
    );
    await expect(handover.ask(LEAD, PAY, unit, 'acc-priya')).rejects.toThrow(
      /not a suggested backup/,
    );
  });

  it('drafts a cited brief once per set of sources, with its cost', async () => {
    const { handover, scan, model } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const first = await handover.brief(LEAD, PAY, unit);
    expect(first.cached).toBe(false);
    expect(first.brief?.decisions).toHaveLength(1);
    const cited = first.brief?.decisions[0]?.commentId ?? '';
    expect(first.citations[cited]).toMatch(/^PAY-\d+$/);
    expect(first).toMatchObject({ costUsd: 0.006, inputTokens: 1000, attempts: 1 });
    const again = await handover.brief(LEAD, PAY, unit);
    expect(again.cached).toBe(true);
    expect(model.calls).toBe(1);
    expect((await handover.view(LEAD, PAY, unit)).brief?.id).toBe(first.id);
  });

  it('creates the handover plan once a day; the duplicate says "already done"', async () => {
    const { handover, scan, plans } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const made = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(made).toMatchObject({
      status: 'created',
      plan: { issueKey: 'PAY-1', backupName: 'Sam' },
    });
    if (made.status !== 'created') throw new Error('not created');
    expect(made.plan.id).toBe(`PAY-1|${SAM}|2026-12-03`);
    expect(made.plan.steps.length).toBeGreaterThanOrEqual(3);
    expect(await handover.createPlan(LEAD, PAY, unit, SAM)).toMatchObject({
      status: 'already done',
      note: expect.stringMatching(/Nothing new was written/),
    });
    expect(plans.rows.size).toBe(1);
    expect(await handover.createPlan(LEAD, PAY, unit, 'acc-lena')).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/not a suggested backup/),
    });
  });

  it('treats a lost insert race as done only if the row exists (D5)', async () => {
    const { handover, scan, plans } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-3');
    plans.raceOnce = true;
    expect(await handover.createPlan(LEAD, PAY, unit, SAM)).toMatchObject({
      status: 'already done',
    });
    expect([planStatus(true), planStatus(false), planStatus(false, { ok: true })]).toEqual([
      'already done',
      'error',
      'created',
    ]);
    expect(planStatus(false, { ok: false, rowAfter: false })).toBe('error');
  });
});

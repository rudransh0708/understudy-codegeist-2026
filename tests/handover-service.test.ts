import { describe, expect, it } from 'vitest';
import { MemoryJira } from './helpers/memory-jira';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { HandoverService, planStatus } from '../src/app/handover';
import { scanCost } from '../src/app/sources';
import { Service } from '../src/app/service';
import type { BriefModel } from '../src/llm/brief';
import { AI_UNAVAILABLE, plainError } from '../src/app/errors';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './helpers/fake-site';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';
import { northwindPage } from './helpers/northwind-pages';

/** The fake site's page id → the fixture's, for the seeded page bodies. */
const fixturePage = new Map([...fakeIds.pageIds].map(([fixture, fake]) => [fake, fixture]));

const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
const LEAD = 'acc-omar';
const SAM = 'acc-sam';

/** A model that cites the first comment in the input, word for word. */
function echoModel(): BriefModel & { calls: number } {
  const m = {
    model: 'claude-sonnet-5-5',
    calls: 0,
    async call(messages: { content: string }[]) {
      m.calls += 1;
      const line = (messages[1]?.content ?? '').split('\n').find((l) => l.startsWith('[comment '));
      const [, id, text] = /^\[comment ([^\]]+)\] on .+? by [^:]+: (.*)$/.exec(line ?? '') ?? [];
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

async function setup(opts: { briefCap?: number } = {}) {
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
  const jira = new MemoryJira();
  const handover = new HandoverService({
    scans,
    consents,
    plans,
    briefs,
    model: async () => model,
    description: async (key) => `Description of ${key}.`,
    page: async (id) => northwindPage(fixturePage.get(id) ?? id),
    pageComments: async () => [],
    jira,
    kv: new MemoryKv(),
    now: clock,
    ...opts,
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
    jira,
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
    // "Mark plan done": a trained edge (1.0) drops F further on the next rescan than the pledge.
    advance(1);
    await scan();
    const trained = (await handover.view(LEAD, PAY, unit)).item;
    expect(trained.F).toBeLessThan(after.F);
    expect(before.F - trained.F).toBeGreaterThan(before.F - after.F);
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

  it('without AI (Forge LLM off or failing) the brief says so in plain words', async () => {
    const { handover, scan } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const noAi = new HandoverService({
      ...(handover as unknown as { d: object }).d,
      model: async () => {
        throw new Error('Model claude-sonnet-5-5 is not active here');
      },
    } as never);
    const err = await noAi.brief(LEAD, PAY, unit).catch((e: unknown) => e);
    expect(plainError(err)).toEqual({
      summary: AI_UNAVAILABLE,
      details: 'Model claude-sonnet-5-5 is not active here',
    });
    // Everything else still works: the view, the ask and the plan don't need the model.
    expect((await handover.view(LEAD, PAY, unit)).pick?.candidates.length).toBeGreaterThan(0);
  });

  it('caps new AI briefs per site per day (D16); cached and sample briefs still show', async () => {
    const { handover, scan, model, advance } = await setup({ briefCap: 1 });
    await scan();
    const pay1 = await unitOf(handover, 'PAY-1');
    const first = await handover.brief(LEAD, PAY, pay1);
    expect(first.cached).toBe(false);
    // The same sources again: the stored brief, no model call, never blocked.
    expect((await handover.brief(LEAD, PAY, pay1)).cached).toBe(true);
    const other = await unitOf(handover, 'PAY-3');
    expect(other).not.toBe(pay1);
    await expect(handover.brief(LEAD, PAY, other)).rejects.toThrow(
      /today's limit of 1 new AI briefs.*Briefs already drafted still show/,
    );
    expect(model.calls).toBe(1);
    // The sample's recorded brief needs no AI call, so the cap never hides it.
    expect((await handover.view(LEAD, PAY, 'nw:item:billing-retries')).brief).toBeTruthy();
    // A new UTC day: drafting works again.
    advance(1);
    expect((await handover.brief(LEAD, PAY, other)).cached).toBe(false);
  });

  it('drafts a cited brief once per set of sources, with its cost', async () => {
    const { handover, scan, model } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const first = await handover.brief(LEAD, PAY, unit);
    expect(first.cached).toBe(false);
    expect(first.brief?.decisions).toHaveLength(1);
    const cited = first.brief?.decisions[0]?.commentId ?? '';
    // A Jira comment links to its item; a page comment to its page.
    expect(first.citations[cited]).toMatch(/^(PAY-\d+|page:\d+)$/);
    // The linked page was read as the viewer, so nothing is listed as not included.
    expect(first.brief?.notIncluded).toEqual([]);
    expect(first).toMatchObject({ costUsd: 0.006, inputTokens: 1000, attempts: 1 });
    const again = await handover.brief(LEAD, PAY, unit);
    expect(again.cached).toBe(true);
    expect(model.calls).toBe(1);
    expect((await handover.view(LEAD, PAY, unit)).brief?.id).toBe(first.id);
  });

  it('cites the linked page’s decision: the retry cap, verified like a comment', async () => {
    const { handover, scan } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    // A model that cites the page section stating the cap, the way the prompt asks.
    const pageModel: BriefModel = {
      model: 'claude-sonnet-5-5',
      async call(messages) {
        const line =
          (messages[1]?.content ?? '').split('\n').find((l) => /^\[page \S+\].*Cap card/.test(l)) ??
          '';
        const id = /^\[page (\S+)\]/.exec(line)?.[1] ?? '';
        return {
          arguments: {
            summary: 'Billing retries retries soft declines on a backoff schedule.',
            decisions: [
              {
                text: 'Cap card retries at 4 attempts over 72 hours with exponential backoff, because issuers soft-block merchants who retry too often.',
                commentId: `page ${id}`,
              },
            ],
            openQuestions: [`Is the 72-hour window final? [page ${id}]`],
            risks: [],
          },
          usage: { input_tokens: 1200, output_tokens: 300 },
          costUsd: 0.006,
        };
      },
    };
    const svc = new HandoverService({
      ...(handover as unknown as { d: object }).d,
      model: async () => pageModel,
    } as never);
    const b = await svc.brief(LEAD, PAY, unit);
    const d = b.brief?.decisions[0];
    expect(d?.text).toMatch(/Cap card retries at 4 attempts/);
    expect(d?.commentId).toMatch(/^\d+#\d+$/);
    expect(b.citations[d?.commentId ?? '']).toMatch(/^page:\d+$/);
    expect(b.dropped).toEqual([]);
  });

  it('writes the plan into Jira once: a child task of the epic, then "already done" with its key', async () => {
    const { handover, scan, plans, jira } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const made = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(made).toMatchObject({ status: 'created', jira: { state: 'created', kind: 'task' } });
    expect(jira.created).toHaveLength(1);
    const fields = jira.created[0]?.fields ?? {};
    expect(fields).toMatchObject({
      summary: 'Handover: Billing retries → Sam',
      parent: { key: 'PAY-1' },
      issuetype: { id: '10002' },
      labels: [
        'understudy',
        expect.stringMatching(/^understudy-handover-pay-1-[0-9a-f]{8}$/),
        expect.stringMatching(/^understudy-plan-[0-9a-f]{12}$/),
      ],
    });
    // Sam has not said yes yet: not assigned (D10).
    expect(fields.assignee).toBeUndefined();
    const again = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(again).toMatchObject({
      status: 'already done',
      jira: { state: 'created', issueKey: made.status === 'created' ? made.jira.issueKey : '' },
    });
    expect(jira.created).toHaveLength(1);
    // Recorded on the plan row.
    expect([...plans.rows.values()][0]?.jira).toMatchObject({ state: 'created', kind: 'task' });
  });

  it('records a failed Jira write on the row; Retry writes it once, never twice', async () => {
    const { handover, scan, plans, jira } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    jira.down = 'Jira GET issue PAY-1: HTTP 503';
    const made = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(made).toMatchObject({
      status: 'created',
      jira: { state: 'failed', error: 'Jira GET issue PAY-1: HTTP 503' },
    });
    expect([...plans.rows.values()][0]?.jira?.state).toBe('failed');
    expect((await handover.plans(LEAD, PAY))[0]?.jira?.state).toBe('failed');
    // Retry while Jira creates the issue but the response is lost: recorded as failed again.
    jira.down = null;
    jira.loseResponseOnce = true;
    expect(await handover.createPlan(LEAD, PAY, unit, SAM)).toMatchObject({
      status: 'already done',
      jira: { state: 'failed' },
    });
    expect(jira.created).toHaveLength(1);
    // The next Retry finds that issue by its label instead of creating a second one.
    const retry = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(retry).toMatchObject({
      status: 'already done',
      jira: { state: 'created', issueKey: jira.created[0]?.key },
    });
    expect(jira.created).toHaveLength(1);
    expect(plans.rows.size).toBe(1);
    // Retry from Plans, by id: already written, so nothing new.
    const id = [...plans.rows.keys()][0] ?? '';
    expect(await handover.retryJira(LEAD, PAY, id)).toMatchObject({
      status: 'already done',
      note: expect.stringMatching(/Nothing new was written/),
    });
    expect(await handover.retryJira(LEAD, { id: 'other', key: 'X' }, id)).toMatchObject({
      status: 'error',
    });
    expect(jira.created).toHaveLength(1);
  });

  it('gives a plan saved before the Jira write its Jira item once, on "already done" or from Plans', async () => {
    const { handover, scan, plans, jira } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    // A Step 3 row: same key, no `jira` field at all.
    const made = await handover.createPlan(LEAD, PAY, unit, SAM);
    if (made.status !== 'created') throw new Error('not created');
    const legacy = { ...made.plan };
    delete legacy.jira;
    plans.rows.set(legacy.id, legacy);
    jira.created.length = 0;
    expect((await handover.plans(LEAD, PAY))[0]?.jira).toBeUndefined();

    const r = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(r).toMatchObject({
      status: 'already done',
      jira: { state: 'created', kind: 'task', issueKey: jira.created[0]?.key },
      note: `Already done · Jira task ${jira.created[0]?.key} (added to Jira now for this existing plan).`,
    });
    expect(jira.created).toHaveLength(1);
    expect(plans.rows.get(legacy.id)?.jira?.issueKey).toBe(jira.created[0]?.key);
    // From now on, plain "already done" with the key, and nothing new in Jira.
    expect(await handover.createPlan(LEAD, PAY, unit, SAM)).toMatchObject({
      status: 'already done',
      note: `Already done · Jira task ${jira.created[0]?.key}. Nothing new was written.`,
    });

    // "Create in Jira" from Plans on another legacy row: the same once-only write, by plan id.
    plans.rows.set(legacy.id, legacy);
    jira.created.length = 0;
    expect(await handover.retryJira(LEAD, PAY, legacy.id)).toMatchObject({
      status: 'already done',
      jira: { state: 'created' },
    });
    expect(await handover.retryJira(LEAD, PAY, legacy.id)).toMatchObject({
      note: expect.stringMatching(/Nothing new was written/),
    });
    expect(jira.created).toHaveLength(1);
  });

  it('a legacy plan whose Jira write fails says so, and the next try writes it once', async () => {
    const { handover, scan, plans, jira } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const made = await handover.createPlan(LEAD, PAY, unit, SAM);
    if (made.status !== 'created') throw new Error('not created');
    const legacy = { ...made.plan };
    delete legacy.jira;
    plans.rows.set(legacy.id, legacy);
    jira.created.length = 0;
    jira.down = 'Jira create issue: HTTP 403 no permission';
    expect(await handover.createPlan(LEAD, PAY, unit, SAM)).toMatchObject({
      status: 'already done',
      jira: { state: 'failed' },
      note: expect.stringMatching(/^Already done · the Jira write failed: .*HTTP 403/),
    });
    jira.down = null;
    await handover.createPlan(LEAD, PAY, unit, SAM);
    await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(jira.created).toHaveLength(1);
  });

  it('a new day’s plan for the same item and backup links the open Jira handover, never a second one', async () => {
    const { handover, scan, plans, jira, advance } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const day1 = await handover.createPlan(LEAD, PAY, unit, SAM);
    if (day1.status !== 'created') throw new Error('not created');
    advance(1);
    const day2 = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(day2).toMatchObject({
      status: 'created',
      jira: { state: 'created', issueKey: day1.jira.issueKey, reused: true },
    });
    expect(plans.rows.size).toBe(2); // the SQL history keeps both days
    expect(jira.created).toHaveLength(1);
    // Once that handover is done in Jira, a later plan starts a new one.
    const first = jira.created[0];
    if (first) first.done = true;
    advance(1);
    const day3 = await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(day3).toMatchObject({ status: 'created', jira: { state: 'created' } });
    expect(jira.created).toHaveLength(2);
    expect(day3.status === 'created' && day3.jira.reused).toBeFalsy();
  });

  it('links the Jira item an earlier plan recorded, even without the handover label (PAY-41)', async () => {
    const { handover, scan, plans, jira, advance } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const made = await handover.createPlan(LEAD, PAY, unit, SAM);
    if (made.status !== 'created') throw new Error('not created');
    // As live on 9 Dec: the 8 Dec plan's Jira task carries only its plan label.
    plans.rows.set(made.plan.id, {
      ...made.plan,
      jira: { ...made.jira, issueKey: 'PAY-41' },
    });
    jira.created.length = 0;
    advance(1);
    expect(await handover.createPlan(LEAD, PAY, unit, SAM)).toMatchObject({
      status: 'created',
      jira: { issueKey: 'PAY-41', reused: true },
    });
    expect(jira.created).toHaveLength(0);
    // Deleted or done: a new handover is created.
    jira.doneKeys.add('PAY-41');
    advance(1);
    await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(jira.created).toHaveLength(1);
  });

  it('"Ask someone else": anyone in the team but the knowers, consent and the plan as usual', async () => {
    const { handover, scan, jira } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const options = await handover.backupOptions(LEAD, PAY, unit);
    expect(options.map((o) => o.name)).toEqual(['Ali', 'Lena', 'Mei', 'Omar', 'Sam']);
    // Never a current knower, by any route.
    await expect(handover.ask(LEAD, PAY, unit, 'acc-priya', undefined, {})).rejects.toThrow(
      /already knows this work/,
    );
    // Lena only commented: PICK never suggests her; by hand she is "new to this work".
    const lena = await handover.evaluate(LEAD, PAY, unit, 'acc-lena');
    expect(lena).toMatchObject({ manual: true, newToWork: true, status: 'eligible' });
    expect(lena.plan[0]).toMatch(/^Orientation: read the brief/);
    const rec = await handover.ask(LEAD, PAY, unit, 'acc-lena', undefined, {});
    expect(rec).toMatchObject({ state: 'requested', manual: true, newToWork: true });
    // Only Lena answers, as herself; she stays in the panel after the suggestions.
    await expect(handover.answer(LEAD, PAY.id, unit, 'pledged')).rejects.toThrow();
    expect((await handover.mine('acc-lena'))[0]).toMatchObject({ newToWork: true });
    await handover.answer('acc-lena', PAY.id, unit, 'pledged');
    const view = await handover.view(LEAD, PAY, unit);
    // Lena is a newcomer asked by hand; PICK's own suggestions have experience: no newcomer line.
    expect(view.newcomerOnly).toBeNull();
    expect(view.pick?.candidates.at(-1)).toMatchObject({
      id: 'acc-lena',
      manual: true,
      newToWork: true,
      consent: 'pledged',
    });
    // The plan: the orientation steps, marked new to this work, in Jira too; idempotent as ever.
    const made = await handover.createPlan(LEAD, PAY, unit, 'acc-lena');
    expect(made).toMatchObject({ status: 'created', plan: { newToWork: true } });
    if (made.status !== 'created') throw new Error('not created');
    expect(made.plan.steps[0]).toMatch(/^Orientation/);
    expect(JSON.stringify(jira.created[0]?.fields.description)).toContain('new to this work');
    expect(jira.created[0]?.fields.assignee).toEqual({ accountId: 'acc-lena' });
    expect(await handover.createPlan(LEAD, PAY, unit, 'acc-lena')).toMatchObject({
      status: 'already done',
    });
    expect(jira.created).toHaveLength(1);
  });

  it('asks an over-capacity person only after the extra confirm, and says how loaded they are', async () => {
    const { handover, scan } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const ali = await handover.evaluate(LEAD, PAY, unit, 'acc-ali');
    expect(ali.status).toBe('over capacity');
    await expect(handover.ask(LEAD, PAY, unit, 'acc-ali', undefined, {})).rejects.toThrow(
      new RegExp(`Ali is over capacity: ${ali.open} open items`),
    );
    // The suggested-pick route still refuses them outright.
    await expect(handover.ask(LEAD, PAY, unit, 'acc-ali')).rejects.toThrow(/over capacity/);
    await handover.ask(LEAD, PAY, unit, 'acc-ali', undefined, { acceptOverCapacity: true });
    await handover.answer('acc-ali', PAY.id, unit, 'pledged');
    expect(await handover.createPlan(LEAD, PAY, unit, 'acc-ali')).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/over capacity: \d+ open items\. Confirm/),
    });
    expect(
      await handover.createPlan(LEAD, PAY, unit, 'acc-ali', { acceptOverCapacity: true }),
    ).toMatchObject({ status: 'created' });
  });

  it('a hand-picked decline holds for 30 days for that item, like any other', async () => {
    const { handover, scan, advance } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    await handover.ask(LEAD, PAY, unit, 'acc-lena', undefined, {});
    await handover.answer('acc-lena', PAY.id, unit, 'declined');
    await expect(handover.ask(LEAD, PAY, unit, 'acc-lena', undefined, {})).rejects.toThrow(
      /declined/,
    );
    advance(31);
    await handover.ask(LEAD, PAY, unit, 'acc-lena', undefined, {});
  });

  it('from the simulator, "Ask someone else" never offers the people who are out', async () => {
    const { handover, scan } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const absence = { people: ['Priya', 'Sam'], from: '2026-12-15', to: '2026-12-31' };
    expect((await handover.backupOptions(LEAD, PAY, unit, absence)).map((o) => o.name)).toEqual([
      'Ali',
      'Lena',
      'Mei',
      'Omar',
    ]);
    await expect(handover.ask(LEAD, PAY, unit, SAM, absence, {})).rejects.toThrow(/is out/);
  });

  it('assigns the backup in Jira only once they have pledged', async () => {
    const { handover, scan, jira } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    await handover.ask(LEAD, PAY, unit, SAM);
    await handover.answer(SAM, PAY.id, unit, 'pledged');
    await handover.createPlan(LEAD, PAY, unit, SAM);
    expect(jira.created[0]?.fields.assignee).toEqual({ accountId: SAM });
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
    // Listed with the backup's progress: no answer yet.
    expect((await handover.plans(LEAD, PAY)).map((p) => [p.issueKey, p.status])).toEqual([
      ['PAY-1', 'waiting for the backup'],
    ]);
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

describe('team coverage (D15)', () => {
  it('the prevention loop shows in one line: a yes, a plan in progress, fragility down since the first scan', async () => {
    const { handover, scan, advance } = await setup();
    // Before any scan: the sample tells its story (Sam said yes a week after the first scan),
    // with the engine's own numbers: 1.57 → 1.50.
    const sample = await handover.coverage(LEAD, PAY);
    expect(sample.sentence).toMatch(
      /^2 of 5 fragile items have a backup who said yes · 1 handover plan in progress, 1 done · fragility down 11% since \d+ \w+$/,
    );
    // First scan: nothing to compare with yet, so no percentage.
    await scan();
    const first = await handover.coverage(LEAD, PAY);
    expect(first.change).toBeNull();
    expect(first.covered).toBe(0);
    const unit = await unitOf(handover, 'PAY-1');
    await handover.ask(LEAD, PAY, unit, SAM);
    await handover.answer(SAM, PAY.id, unit, 'pledged');
    await handover.createPlan(LEAD, PAY, unit, SAM);
    advance(1);
    await scan();
    const after = await handover.coverage(LEAD, PAY);
    expect(after).toMatchObject({ covered: 1, plansInProgress: 1, plansDone: 0 });
    expect(after.change?.since).toBe('2026-12-03');
    expect(after.change?.percent).toBeLessThan(0);
    expect(after.sentence).toMatch(
      /^1 of \d+ fragile items have a backup who said yes · 1 handover plan in progress · fragility down \d+% since 3 Dec$/,
    );
    // Training done: the plan is done, and the baseline stays the first scan's.
    await handover.answer(SAM, PAY.id, unit, 'trained');
    advance(1);
    await scan();
    const trained = await handover.coverage(LEAD, PAY);
    expect(trained.plansDone).toBe(1);
    expect(trained.sentence).toMatch(/1 handover plan done · fragility down \d+% since 3 Dec$/);
    expect(-(trained.change?.percent ?? 0)).toBeGreaterThan(-(after.change?.percent ?? 0));
    // The simulator (and so Rovo and MCP) carries the same sentence.
    expect((await handover.simulate(LEAD, PAY)).coverage.sentence).toBe(trained.sentence);
  });
});

describe('scan cost on screen (P1)', () => {
  it('a scan records its seconds and its graph and REST requests; the details line says them', async () => {
    const { scan, advance } = await setup();
    const report = await scan();
    if (!report) throw new Error('no report');
    const { requests, graphRequests, scanMs } = report.meta;
    expect(graphRequests).toBeGreaterThan(0);
    expect(requests).toBeGreaterThanOrEqual(graphRequests ?? 0);
    expect(scanMs).toBe(0); // the test clock doesn't move during a scan
    expect(scanCost(report.meta)).toBe(
      `took 1 s · ${requests} requests (${graphRequests} graph, ${requests - (graphRequests ?? 0)} REST)`,
    );
    advance(1);
    // Scans stored before P1 say only what they know.
    const old = { ...report.meta, scanMs: undefined, graphRequests: undefined };
    expect(scanCost(old)).toBe(`${requests} requests`);
  });
});

describe('the absence simulator (service)', () => {
  it('works on the sample, then on the lead’s scan: Priya by default, 15–31 Dec', async () => {
    const { handover, scan, service } = await setup();
    await service.results(LEAD, PAY);
    const sample = await handover.simulate(LEAD, PAY);
    expect(sample.sample).toBe(true);
    expect(sample.stalled[0]?.title).toBe('Billing retries');
    await scan();
    const r = await handover.simulate(LEAD, PAY);
    expect(r.sample).toBe(false);
    expect([r.from, r.to]).toEqual(['2026-12-15', '2026-12-31']);
    expect(r.out.map((p) => p.name)).toEqual(['Priya']);
    expect(r.stalled.map((s) => [s.key, s.understudy?.name])).toEqual([
      ['PAY-1', 'Sam'],
      [null, 'Sam'],
    ]);
    expect(r.members.map((m) => m.name)).toContain('Lena Novak');
    expect(r.scan.degraded).toBe(false);
  });

  it('takes names, several people and a window; the item panel and simulator agree', async () => {
    const { handover, scan } = await setup();
    await scan();
    const r = await handover.simulate(LEAD, PAY, {
      people: ['priya', 'Sam Okafor'],
      from: '2026-12-15',
      to: '2026-12-31',
    });
    expect(r.out.map((p) => p.name)).toEqual(['Priya', 'Sam']);
    expect(r.stalled).toHaveLength(6);
    expect(r.stalled[0]).toMatchObject({ key: 'PAY-1', crossTeam: true });
    expect(r.stalled[0]?.understudy?.name).toBe('Mei');
    // With nobody else out, the panel's top backup is the simulator's for a Priya-only absence.
    const unit = await unitOf(handover, 'PAY-1');
    const panel = await handover.view(LEAD, PAY, unit);
    const one = await handover.simulate(LEAD, PAY, { people: ['Priya'] });
    expect(one.stalled[0]?.understudy?.id).toBe(panel.pick?.candidates[0]?.id);
    await expect(handover.simulate(LEAD, PAY, { people: ['Zed'] })).rejects.toThrow(
      /Zed is not in this team's scan/,
    );
  });

  it('shows a pledge on the stalled item’s backup', async () => {
    const { handover, scan } = await setup();
    await scan();
    const unit = await unitOf(handover, 'PAY-1');
    await handover.ask(LEAD, PAY, unit, SAM);
    await handover.answer(SAM, PAY.id, unit, 'pledged');
    const r = await handover.simulate(LEAD, PAY, { people: ['Priya'] });
    expect(r.stalled[0]?.understudy).toMatchObject({ name: 'Sam', consent: 'pledged' });
  });

  it('asks the absence’s backup, checked against that absence, not the no-one-out pick', async () => {
    const { handover, scan } = await setup();
    await scan();
    const absence = { people: ['Priya', 'Sam'], from: '2026-12-15', to: '2026-12-31' };
    const r = await handover.simulate(LEAD, PAY, absence);
    const billing = r.stalled[0];
    const mei = billing?.understudy?.id ?? '';
    const rec = await handover.ask(LEAD, PAY, billing?.id ?? '', mei, absence);
    expect(rec).toMatchObject({ personId: mei, state: 'requested', itemKey: 'PAY-1' });
    // Omar is not this absence's backup for the item.
    await expect(handover.ask(LEAD, PAY, billing?.id ?? '', 'acc-omar', absence)).rejects.toThrow(
      /not the suggested backup for this item in this absence/,
    );
  });
});

describe('where people already work: the issue panel and the Confluence byline', () => {
  it('the issue panel shows exactly the project page’s item view', async () => {
    const { handover, scan, service } = await setup();
    await service.results(LEAD, PAY);
    expect(await handover.issueItem(LEAD, PAY, 'PAY-1')).toMatchObject({
      status: 'not scanned',
      message: expect.stringMatching(/Scan PAY first/),
    });
    const report = await scan();
    const unit = await unitOf(handover, 'PAY-1');
    const page = await handover.view(LEAD, PAY, unit);
    const panel = await handover.issueItem(LEAD, PAY, 'PAY-1');
    expect(panel).toEqual({ status: 'scanned', view: page });
    // A child item opens its epic's view; the fragility matches the ranked row.
    const child = await handover.issueItem(LEAD, PAY, 'PAY-10');
    expect(child.status === 'scanned' && child.view.item.key).toBe('PAY-1');
    const row = report?.ranked.find((r) => r.key === 'PAY-1');
    expect(page.item).toMatchObject({ F: row?.F, label: row?.label });
    expect(await handover.issueItem(LEAD, PAY, 'PAY-999')).toMatchObject({
      status: 'not scanned',
    });
  });

  it('the byline names the page’s only knower and the work it documents, read-only', async () => {
    const { handover, scan } = await setup();
    const report = await scan();
    const doc = report?.ranked
      .flatMap((r) => r.docs)
      .find((d) => d.title === 'Retry backoff design');
    const b = await handover.pageBadge(LEAD, doc?.id ?? '');
    expect(b).toMatchObject({
      known: true,
      line: 'Known only by Priya · documents Billing retries',
      item: { key: 'PAY-1', title: 'Billing retries' },
      backup: { name: 'Sam', consent: null },
    });
    expect(b.tooltip).toMatch(/^Understudy: high fragility \(F 0\.\d\d\), linked to PAY-1$/);
    expect((await handover.pageBadge(LEAD, 'no-such-page')).known).toBe(false);
    // Another person's scans are never read for you.
    expect((await handover.pageBadge(SAM, doc?.id ?? '')).known).toBe(false);
  });
});

describe('briefs across a deploy (D22)', () => {
  /** The live 12 Dec case: a brief stored before D22, keyed by its sources alone. */
  async function legacy(raw?: unknown, sources?: string) {
    const s = await setup();
    await s.scan();
    const unit = await unitOf(s.handover, 'PAY-1');
    const fresh = await s.handover.brief(LEAD, PAY, unit);
    const old = {
      ...fresh,
      id: `${unit}|old`,
      hash: sources ?? fresh.sources ?? '',
      brief: null, // what the old check made of it ("No brief")
      raw: raw ?? fresh.raw,
    };
    delete (old as Partial<typeof old>).sources;
    delete (old as Partial<typeof old>).promptVersion;
    delete (old as Partial<typeof old>).checkVersion;
    delete (old as Partial<typeof old>).cached;
    s.briefs.rows = [old];
    return { ...s, unit, callsBefore: s.model.calls };
  }

  it('an old brief is never "reused": its output is re-checked by today\'s check, $0', async () => {
    const { handover, unit, model, callsBefore } = await legacy();
    const b = await handover.brief(LEAD, PAY, unit);
    expect(b.cached).toBe(false);
    expect(b.recheckedFrom).toBe(`${unit}|old`);
    expect(b.brief?.decisions).toHaveLength(1);
    expect(b).toMatchObject({ costUsd: 0, attempts: 0 });
    expect(model.calls).toBe(callsBefore);
    // Then it is the cached one, under the versioned key.
    expect((await handover.brief(LEAD, PAY, unit)).cached).toBe(true);
    expect(model.calls).toBe(callsBefore);
  });

  it("an old output that fails today's check is drafted again, never served", async () => {
    const { handover, unit, model, callsBefore } = await legacy({ summary: 'only' });
    const b = await handover.brief(LEAD, PAY, unit);
    expect(b.recheckedFrom).toBeUndefined();
    expect(model.calls).toBe(callsBefore + 1);
  });

  it("another viewer's sources are never re-checked for you (D13 stays per viewer)", async () => {
    const { handover, unit, model, callsBefore } = await legacy(
      undefined,
      'sources-you-cannot-open',
    );
    const b = await handover.brief(LEAD, PAY, unit);
    expect(b.recheckedFrom).toBeUndefined();
    expect(model.calls).toBe(callsBefore + 1);
  });
});

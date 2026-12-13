// Privacy, the whole path (D13): Viewer B can't open three things from Lead A's scan. On every
// surface B can reach (the page, the issue panel, the Confluence byline, the plans list, the
// coverage line, stored briefs, and the Rovo / MCP actions, which share one handler), nothing
// hidden surfaces: no title, key, reason, citation, brief, or count. Where something is left
// out, B is told so in one sentence, never how much.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEFT_OUT } from '../src/app/contract';
import { HIDDEN_TEXT, scrubSteps } from '../src/app/visibility';
import type { HandoverService, Plan } from '../src/app/handover';
import { A, B, fake, leaks, PAY, setup, titleOf } from './helpers/visibility-site';
import { fakeIds } from './helpers/fake-site';

// The Rovo actions (and the rovo:mcp tools, the same functions) reach the service through the
// resolver's singleton and Jira REST lookups as the user: both replaced by the test site.
let current: HandoverService;
vi.mock('../src/app/resolver', () => ({ handover: () => current }));
vi.mock('@forge/kvs', () => ({ kvs: { get: async () => undefined, set: async () => undefined } }));
vi.mock('../src/adapters/forge', () => ({
  issueBasics: async (key: string) => ({
    id: [...fakeIds.keys].find(([, k]) => k === key)?.[0] ?? key,
    key,
    summary: '',
    description: '',
    project: PAY,
  }),
  projectBasics: async () => PAY,
}));
const { getBackupForItem, simulateAbsence } = await import('../src/actions/rovo');

const COUNT = /\b\d+ (items?|things?) you can’t open/;
const keyOf = (id: string) => fakeIds.keys.get(id) ?? '';

describe('privacy, the whole path (D13)', () => {
  let site: ReturnType<typeof setup>;
  beforeEach(async () => {
    site = setup();
    current = site.handover;
    await site.scanAs(A);
  });

  it('the page: told that some items are left out, never how many', async () => {
    const b = await site.service.results(B, PAY);
    expect(b.someHidden).toBe(true);
    expect(leaks(b)).toEqual([]);
    expect(JSON.stringify(b)).not.toMatch(COUNT);
    expect(LEFT_OUT).toBe('Some items you can’t open are left out.');
  });

  it('the issue panel: a visible item without hidden titles; a hidden item is refused', async () => {
    const pay1 = await site.handover.issueItem(B, PAY, 'PAY-1');
    expect(pay1.status).toBe('scanned');
    expect(leaks(pay1)).toEqual([]);
    expect(JSON.stringify(pay1)).not.toMatch(COUNT);
    if (pay1.status === 'scanned') expect(pay1.view.leftOut).toBe(LEFT_OUT);
    const hidden = await site.handover.issueItem(B, PAY, keyOf('nw:item:ledger-reconciliation'));
    expect(leaks(hidden)).toEqual([]);
    expect(JSON.stringify(hidden)).toMatch(/don’t have access|not scanned/);
  });

  it('the Confluence byline: nothing about a page B can’t open, no hidden title on one B can', async () => {
    const hiddenPage = await site.handover.pageBadge(B, fake('nw:item:retry-backoff-design'));
    expect(hiddenPage.known).toBe(false);
    expect(leaks(hiddenPage)).toEqual([]);
    const runbook = await site.handover.pageBadge(B, fake('nw:item:ledger-runbook'));
    expect(leaks(runbook)).toEqual([]);
  });

  it('the plans list and the coverage line: plans on hidden work are not listed or counted', async () => {
    const unit = (id: string) => fake(id);
    const plan = (id: string, unitId: string, steps: string[]): Plan => ({
      id,
      projectId: PAY.id,
      unitId,
      issueKey: keyOf(
        unitId === unit('nw:item:billing-retries')
          ? 'nw:item:billing-retries'
          : 'nw:item:ledger-reconciliation',
      ),
      backupAccountId: 'acc-sam',
      backupName: 'Sam',
      steps,
      briefId: null,
      requestedBy: A,
      createdAt: '2026-12-03T12:00:00Z',
    });
    const pay1 = await site.handover.unitFor(A, PAY, 'PAY-1');
    await site.plans.insert(plan('p1', pay1, [`Read ${titleOf('nw:item:retry-backoff-design')}`]));
    await site.plans.insert(
      plan('p2', unit('nw:item:ledger-reconciliation'), [
        `Shadow ${titleOf('nw:item:ledger-reconciliation')}`,
      ]),
    );
    expect((await site.handover.plans(A, PAY)).map((p) => p.id).sort()).toEqual(['p1', 'p2']);
    const asB = await site.handover.plans(B, PAY);
    expect(asB.map((p) => p.id)).toEqual(['p1']);
    expect(leaks(asB)).toEqual([]);
    const cov = await site.handover.coverage(B, PAY);
    expect(leaks(cov)).toEqual([]);
    expect(cov.sentence).not.toMatch(/%/); // no "down X%": it would compare the whole team
    expect(cov.sentence).toMatch(/1 handover plan in progress/); // only the plan B can see
  });

  it('plan steps: a page B can’t open is no step and no placeholder (panel, brief, Jira task)', async () => {
    const page = titleOf('nw:item:retry-backoff-design');
    // As A, PAY-1's plans read the hidden page: the step B must not get, even as a placeholder.
    const asA = await site.handover.issueItem(A, PAY, 'PAY-1');
    expect(JSON.stringify(asA)).toContain(`Read '${page}'`);
    const pay1 = await site.handover.issueItem(B, PAY, 'PAY-1');
    if (pay1.status !== 'scanned') throw new Error('PAY-1 not scanned');
    const candidates = pay1.view.pick?.candidates ?? [];
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.plan.length).toBeGreaterThan(0);
      expect(c.plan.join('\n')).not.toMatch(/Read an item|can’t open/);
    }
    expect(JSON.stringify(pay1)).not.toContain(HIDDEN_TEXT);
    expect(leaks(pay1)).toEqual([]);
    expect(pay1.view.brief).toBeNull(); // drafted by nobody yet; B's own would read only B's input
    // B creates the plan: the Jira task carries the same steps, no placeholder.
    const backup = candidates.find((c) => c.status === 'eligible');
    if (!backup) throw new Error('no eligible backup');
    const made = await site.handover.createPlan(B, PAY, pay1.view.item.id, backup.id);
    expect(made.status).toBe('created');
    if (made.status === 'created') expect(made.plan.steps).toEqual(backup.plan);
    const task = JSON.stringify(site.jira.created) + JSON.stringify(site.jira.comments);
    expect(task).not.toContain(HIDDEN_TEXT);
    expect(task).not.toContain(page);
    expect(leaks(await site.handover.plans(B, PAY))).toEqual([]);
  });

  it('plan steps: a hidden doc in a list is cut from it; a step only about it is dropped', () => {
    const scrub = (s: string) => s.replaceAll("'Partner push terms'", HIDDEN_TEXT);
    expect(
      scrubSteps(
        [
          "Orientation: read the brief for ORB-2 and 'Partner push terms'",
          "Orientation: read the brief for ORB-2 and 'Partner push terms' and 'Push design'",
          "Read 'Partner push terms'",
          "Read Ali's comments on 'Partner push terms'",
          'Take ORB-14 yourself, with Ali reviewing',
        ],
        scrub,
      ),
    ).toEqual([
      'Orientation: read the brief for ORB-2',
      "Orientation: read the brief for ORB-2 and 'Push design'",
      'Take ORB-14 yourself, with Ali reviewing',
    ]);
  });

  it('Rovo / MCP get_backup_for_item: no hidden titles, keys or counts; the one sentence', async () => {
    const ctx = { context: { accountId: B } };
    const answer = await getBackupForItem({ issueKey: 'PAY-1', ...ctx }, {});
    expect(answer).not.toHaveProperty('error');
    expect(leaks(answer)).toEqual([]);
    expect(JSON.stringify(answer)).not.toMatch(COUNT);
    expect(answer).toMatchObject({ leftOut: LEFT_OUT, newcomerOnly: null });
    const refused = await getBackupForItem(
      { issueKey: keyOf('nw:item:ledger-reconciliation'), ...ctx },
      {},
    );
    // Refused, echoing only the key the user typed: no title, reason or anything else about it.
    expect(refused).toEqual({
      issueKey: keyOf('nw:item:ledger-reconciliation'),
      error: 'You don’t have access to this item, so Understudy can’t show it.',
    });
  });

  it('Rovo / MCP simulate_absence: no hidden titles, keys or counts; the one sentence', async () => {
    const answer = await simulateAbsence(
      { people: 'Priya, Ali', projectKey: 'PAY', context: { accountId: B } },
      {},
    );
    expect(answer).not.toHaveProperty('error');
    expect(leaks(answer)).toEqual([]);
    expect(JSON.stringify(answer)).not.toMatch(COUNT);
    expect(answer).toMatchObject({ leftOut: LEFT_OUT });
  });
});

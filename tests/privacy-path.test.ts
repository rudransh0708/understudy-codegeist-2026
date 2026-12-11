// Privacy, the whole path (D13): Viewer B can't open three things from Lead A's scan. On every
// surface B can reach (the page, the issue panel, the Confluence byline, the plans list, the
// coverage line, stored briefs, and the Rovo / MCP actions, which share one handler), nothing
// hidden surfaces: no title, key, reason, citation, brief, or count. Where something is left
// out, B is told so in one sentence, never how much.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEFT_OUT } from '../src/app/contract';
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

  it('Rovo / MCP get_backup_for_item: no hidden titles, keys or counts; the one sentence', async () => {
    const ctx = { context: { accountId: B } };
    const answer = await getBackupForItem({ issueKey: 'PAY-1', ...ctx }, {});
    expect(answer).not.toHaveProperty('error');
    expect(leaks(answer)).toEqual([]);
    expect(JSON.stringify(answer)).not.toMatch(COUNT);
    expect(answer).toMatchObject({ leftOut: LEFT_OUT });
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

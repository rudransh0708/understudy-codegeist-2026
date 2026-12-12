// Access removed after a scan (NREL Step 2). Lead A scans PAY while Viewer B can open
// everything; then B loses access to the "Retry backoff design" page. From B's next access check
// on (D13: cached 10 minutes per viewer), the page is gone from every surface B can reach:
// reasons, plan steps, the stored brief, and the Rovo / MCP actions. Nothing is rescanned.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandoverService, StoredBrief } from '../src/app/handover';
import { LEFT_OUT } from '../src/app/contract';
import { VISIBILITY_TTL_MS } from '../src/app/visibility';
import { fakeIds } from './helpers/fake-site';
import { A, B, fake, PAY, setup, titleOf } from './helpers/visibility-site';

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

const PAGE = 'nw:item:retry-backoff-design';
const TITLE = titleOf(PAGE);
const mentions = (v: unknown) => JSON.stringify(v).includes(TITLE);

describe('access removed after a scan', () => {
  let site: ReturnType<typeof setup>;
  let pay1: string;
  beforeEach(async () => {
    site = setup([]); // B can open everything when A scans
    current = site.handover;
    await site.scanAs(A);
    pay1 = await site.handover.unitFor(A, PAY, 'PAY-1');
    // A brief that cites the page, stored before B loses access.
    const brief: StoredBrief = {
      id: 'b1',
      projectId: PAY.id,
      unitId: pay1,
      hash: 'h',
      model: 'claude-sonnet-5-5',
      brief: {
        decisions: [{ text: 'Back off exponentially.', commentId: `${fake(PAGE)}#1` }],
        openQuestions: [],
        risks: [],
      } as never,
      dropped: [],
      citations: { [`${fake(PAGE)}#1`]: `page:${fake(PAGE)}` },
      attempts: 1,
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 0,
      raw: null,
      createdAt: '2026-12-03T12:00:00Z',
    };
    await site.briefs.put(brief);
  });

  it('before: B sees the page (the test is not vacuous)', async () => {
    expect(mentions(await site.service.results(B, PAY))).toBe(true);
    expect((await site.handover.view(B, PAY, pay1)).brief?.id).toBe('b1');
  });

  it('after B’s access check refreshes: the page is on no surface B can reach', async () => {
    await site.service.results(B, PAY); // B's check is cached with the page visible
    site.revoke([PAGE]);
    site.advance(VISIBILITY_TTL_MS + 1);

    const page = await site.service.results(B, PAY);
    expect(mentions(page)).toBe(false);
    expect(page.someHidden).toBe(true);

    const panel = await site.handover.issueItem(B, PAY, 'PAY-1');
    expect(panel.status).toBe('scanned');
    expect(mentions(panel)).toBe(false); // reasons, docs, plan steps
    if (panel.status === 'scanned') {
      expect(panel.view.brief).toBeNull();
      expect(panel.view.leftOut).toBe(LEFT_OUT);
    }
    expect(mentions(await site.handover.pageBadge(B, fake(PAGE)))).toBe(false);

    const ctx = { context: { accountId: B } };
    const backup = await getBackupForItem({ issueKey: 'PAY-1', ...ctx }, {});
    expect(backup).not.toHaveProperty('error');
    expect(mentions(backup)).toBe(false);
    const absence = await simulateAbsence({ people: 'Priya', projectKey: 'PAY', ...ctx }, {});
    expect(absence).not.toHaveProperty('error');
    expect(mentions(absence)).toBe(false);

    // A, who can still open it, still sees it: the scan itself is unchanged.
    expect(mentions(await site.service.results(A, PAY))).toBe(true);
  });

  it('known window: until B’s cached check expires (10 minutes), B can still see it', async () => {
    await site.service.results(B, PAY);
    site.revoke([PAGE]);
    site.advance(VISIBILITY_TTL_MS - 1);
    expect(mentions(await site.service.results(B, PAY))).toBe(true);
  });
});

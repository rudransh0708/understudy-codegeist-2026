// D13: once anyone has scanned a project, everyone sees that scan, filtered to what they can
// open. Viewer B can't open three things from Lead A's scan: a ranked epic (Ledger
// reconciliation), a child of PAY-1 (Exponential backoff scheduler) and a page (Retry backoff
// design). B sees counts, never their titles, keys, reasons, citations or briefs.
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/northwind.graph.json';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { HandoverService, type StoredBrief } from '../src/app/handover';
import { plainError } from '../src/app/errors';
import { Service } from '../src/app/service';
import { VISIBILITY_TTL_MS, type VisibilityPort } from '../src/app/visibility';
import { allScores } from '../src/engine/analyze';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './helpers/fake-site';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryJira } from './helpers/memory-jira';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';

const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
const A = 'acc-lead-a';
const B = 'acc-viewer-b';
const HIDDEN = ['nw:item:ledger-reconciliation', 'nw:item:br-1', 'nw:item:retry-backoff-design'];
const titleOf = (id: string) => fixture.items.find((i) => i.id === id)?.title ?? id;
const HIDDEN_TITLES = HIDDEN.map(titleOf);
const fake = (id: string) => fakeIds.issueIds.get(id) ?? fakeIds.pageIds.get(id) ?? id;
const HIDDEN_KEYS = HIDDEN.map((id) => fakeIds.keys.get(id)).filter((k): k is string => !!k);

/** B can open everything except HIDDEN; counts the checks it answers. */
function visibilityFor(hidden: string[]) {
  const gone = new Set(hidden.map(fake));
  const port: VisibilityPort & { calls: number } = {
    calls: 0,
    async issueIdsInProject(projectId) {
      port.calls++;
      const inSpace = [...fakeIds.issueIds].filter(
        ([fixtureId]) =>
          fakeIds.SPACE_IDS[fixture.items.find((i) => i.id === fixtureId)?.spaceId ?? ''] ===
          projectId,
      );
      return new Set(inSpace.map(([, id]) => id).filter((id) => !gone.has(id)));
    },
    async visiblePages(ids) {
      port.calls++;
      return new Set(ids.filter((id) => !gone.has(id)));
    },
  };
  return port;
}

function setup(hidden = HIDDEN) {
  let now = new Date('2026-12-03T12:00:00Z');
  let n = 0;
  const store = new MemoryStore();
  const kv = new MemoryKv();
  const briefs = new MemoryBriefs();
  const visibility = visibilityFor(hidden);
  const service = new Service({
    store,
    kv,
    visibility,
    source: () =>
      new TwgGraphSource({
        call: fakeGraph(),
        rest: new RestGraphSource(fakeRest()),
        cloudId: CLOUD,
        policy: instantPolicy,
      }),
    now: () => now,
    newId: () => `s${++n}`,
  });
  const handover = new HandoverService({
    scans: store,
    consents: new MemoryConsents(),
    plans: new MemoryPlans(),
    briefs,
    model: async () => {
      throw new Error('no model in this test');
    },
    description: async (key) => `Description of ${key}.`,
    page: async () => ({ title: '', adf: null }),
    pageComments: async () => [],
    jira: new MemoryJira(),
    now: () => now,
    kv,
    visibility,
  });
  const scanAs = async (viewer: string) => {
    let p = await service.start(viewer, PAY, false);
    while (p.status === 'details') p = await service.batch(viewer, PAY);
    expect(p.status).toBe('done');
  };
  return {
    store,
    service,
    handover,
    briefs,
    visibility,
    scanAs,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
  };
}

const leaks = (value: unknown) => {
  // A page B can open keeps its own title, even when it names a hidden epic.
  const text = JSON.stringify(value).replaceAll(titleOf('nw:item:ledger-runbook'), '');
  // Keys as whole words: PAY-3 must not match PAY-30.
  return [
    ...HIDDEN_TITLES.filter((t) => text.includes(t)),
    ...HIDDEN_KEYS.filter((k) => new RegExp(`\\b${k}\\b`).test(text)),
  ];
};

describe('D13: the project scan, filtered per viewer', () => {
  it('shows the sample by default only while nobody has scanned the project', async () => {
    const { service, scanAs } = setup();
    expect(await service.results(B, PAY)).toMatchObject({
      source: 'sample',
      sample: true,
      hasScan: false,
    });
    await scanAs(A);
    const b = await service.results(B, PAY);
    expect(b).toMatchObject({ source: 'shared', sample: false, hasScan: true, hasOwnScan: false });
    // "View sample": the sample, and the page knows a real scan exists to switch back to.
    expect(await service.results(B, PAY, { sample: true })).toMatchObject({
      source: 'sample',
      sample: true,
      hasScan: true,
    });
    // The author sees their own scan as it is.
    expect(await service.results(A, PAY)).toMatchObject({ source: 'own', hiddenItems: 0 });
  });

  it('a viewer without access to 3 items sees the counts, never their titles, keys or reasons', async () => {
    const { service, scanAs } = setup();
    await scanAs(A);
    const own = (await service.results(A, PAY)).report;
    const b = await service.results(B, PAY);
    const report = b.report;
    expect(report).not.toBeNull();
    expect(leaks(own)).not.toEqual([]); // the author's scan does hold them
    expect(leaks(report)).toEqual([]);
    expect(b.hiddenItems).toBeGreaterThanOrEqual(2); // the epic row and the page
    const rows = allScores(report ?? { ranked: [] });
    expect(rows.some((r) => r.id === fake('nw:item:ledger-reconciliation'))).toBe(false);
    // The runbook documents the hidden epic, but B can open it: it stays, as its own row.
    expect(rows.some((r) => r.title === titleOf('nw:item:ledger-runbook'))).toBe(true);
    expect(titleOf('nw:item:ledger-runbook')).toBe('Ledger reconciliation runbook');
    // PAY-1 leans on a child and a page B can't open: its numbers stay, and it says so.
    const pay1 = report?.ranked.find((r) => r.key === 'PAY-1');
    expect(pay1?.F).toBe(own?.ranked.find((r) => r.key === 'PAY-1')?.F);
    expect(pay1?.reason).toMatch(/based on 2 items you can’t open/);
    // Team numbers for visible work stay as computed.
    expect(report?.critical.value).toBe(own?.critical.value);
    expect(report?.classic.value).toBe(own?.classic.value);
  });

  it('the issue panel, the simulator and PICK never show hidden titles; a hidden item is refused', async () => {
    const { handover, scanAs } = setup();
    await scanAs(A);
    const pay1 = await handover.unitFor(B, PAY, 'PAY-1');
    const view = await handover.view(B, PAY, pay1);
    expect(leaks(view)).toEqual([]);
    expect(view.pick?.candidates.length).toBeGreaterThan(0);
    const sim = await handover.simulate(B, PAY, { people: ['Priya'] });
    expect(leaks(sim)).toEqual([]);
    const err = await handover
      .view(B, PAY, fake('nw:item:ledger-reconciliation'))
      .catch((e: unknown) => e);
    expect(plainError(err).summary).toMatch(/don’t have access/);
  });

  it('a stored brief is shown only to viewers who can open all of its sources', async () => {
    const { handover, briefs, scanAs } = setup();
    await scanAs(A);
    const pay1 = await handover.unitFor(A, PAY, 'PAY-1');
    const brief: StoredBrief = {
      id: 'b1',
      projectId: PAY.id,
      unitId: pay1,
      hash: 'h',
      model: 'claude-sonnet-5-5',
      brief: {
        decisions: [{ text: 'Use exponential backoff.', commentId: 'c1' }],
        openQuestions: [],
        risks: [],
      } as never,
      dropped: [],
      citations: { c1: 'PAY-1' },
      attempts: 1,
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 0,
      raw: null,
      createdAt: '2026-12-03T12:00:00Z',
    };
    await briefs.put(brief);
    expect((await handover.view(A, PAY, pay1)).brief?.id).toBe('b1');
    const asB = await handover.view(B, PAY, pay1);
    expect(asB.brief).toBeNull();
    expect(asB.briefNote).toMatch(/only shown to people who can open all of its sources/);
  });

  it('a brief drafted from a colleague’s scan reads only what the viewer can open', async () => {
    const { handover, scanAs } = setup();
    await scanAs(A);
    const pay1 = await handover.unitFor(B, PAY, 'PAY-1');
    let seen = '';
    const recording = new HandoverService({
      ...(handover as unknown as { d: object }).d,
      model: async () => ({
        model: 'rec',
        call: async (msgs: unknown) => {
          seen = JSON.stringify(msgs);
          throw new Error('stop after reading the input');
        },
      }),
    } as never);
    await recording.brief(B, PAY, pay1).catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(leaks(seen)).toEqual([]);
  });

  it('caches each viewer’s check for 10 minutes', async () => {
    const { service, visibility, scanAs, advance } = setup();
    await scanAs(A);
    await service.results(B, PAY);
    const first = visibility.calls;
    expect(first).toBeGreaterThan(0);
    await service.results(B, PAY);
    expect(visibility.calls).toBe(first);
    advance(VISIBILITY_TTL_MS + 1);
    await service.results(B, PAY);
    expect(visibility.calls).toBeGreaterThan(first);
  });

  it('without a way to check access, a colleague’s scan is never shown', async () => {
    const { store, scanAs } = setup();
    await scanAs(A);
    const unchecked = new Service({
      store,
      kv: new MemoryKv(),
      source: () => {
        throw new Error('unused');
      },
      now: () => new Date('2026-12-03T12:00:00Z'),
      newId: () => 'x',
    });
    expect(await unchecked.results(B, PAY)).toMatchObject({ source: 'sample', sample: true });
  });
});

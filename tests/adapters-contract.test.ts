// One contract for every GraphSource adapter (Fixture, Teamwork Graph, REST), plus offline parity:
// the graph adapter on a simulated Northwind site must give the fixture's answers.
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/northwind.graph.json';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { analyzeTeam } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import type { GraphSource, ScanTarget } from '../src/engine/ports';
import { EDGE_TYPES, type Snapshot } from '../src/engine/types';
import { collectSnapshot } from '../src/scan/collect';
import {
  CLOUD,
  fakeGraph,
  fakeIds,
  fakeRest,
  type FakeOptions,
  instantPolicy,
} from './helpers/fake-site';

const REF = new Date('2026-12-03T12:00:00Z');
const at = { fetchedAt: REF.toISOString(), referenceDate: '2026-12-03' };
const PAY: ScanTarget = {
  jiraSpaceId: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '',
  jiraSpaceKey: 'PAY',
};

const twg = (opts: FakeOptions = {}) => {
  const rest = fakeRest(opts);
  const graph = fakeGraph(opts);
  return {
    source: new TwgGraphSource({
      call: graph,
      rest: new RestGraphSource(rest),
      cloudId: CLOUD,
      policy: instantPolicy,
    }),
    graph,
    rest,
  };
};

interface Case {
  name: string;
  make: () => GraphSource;
  target: ScanTarget;
  sources: string[];
}
const cases: Case[] = [
  {
    name: 'FixtureGraphSource',
    make: () => new FixtureGraphSource(fixture as GraphSnapshot, REF),
    target: { jiraSpaceId: 'nw:space:PAY', jiraSpaceKey: 'PAY' },
    sources: ['fixture'],
  },
  { name: 'TwgGraphSource', make: () => twg().source, target: PAY, sources: ['twg', 'rest'] },
  {
    name: 'RestGraphSource',
    make: () => new RestGraphSource(fakeRest()),
    target: PAY,
    sources: ['rest'],
  },
];

function checkInvariants(s: Snapshot, sources: string[]) {
  const people = new Set(s.people.map((p) => p.id));
  const targets = new Set([
    ...s.workItems.map((w) => w.id),
    ...s.pages.map((p) => p.id),
    ...s.goals.map((g) => g.id),
  ]);
  expect(s.teams.map((t) => t.id)).toContain(s.scope.teamId);
  for (const e of s.edges) {
    expect(EDGE_TYPES).toContain(e.type);
    expect(sources).toContain(e.source);
    expect(people.has(e.personId)).toBe(true);
    if (!s.goals.length || !e.targetId.includes('goal')) expect(targets.has(e.targetId)).toBe(true);
    expect(e.at).toMatch(/^\d{4}-\d{2}-\d{2}/);
  }
  for (const t of s.teams) for (const m of t.memberIds) expect(people.has(m)).toBe(true);
  for (const w of s.workItems)
    if (w.parentId) expect(s.workItems.some((x) => x.id === w.parentId)).toBe(true);
  for (const f of s.meta.fallbacks) {
    expect(f.reason.length).toBeGreaterThan(10);
    expect(f.count).toBeGreaterThanOrEqual(0);
  }
  const counted = Object.values(s.meta.sourceCounts).reduce((a, b) => a + b, 0);
  expect(counted).toBe(s.edges.length);
}

describe.each(cases)('GraphSource contract: $name', ({ make, target, sources }) => {
  it('returns a consistent snapshot: known people and targets, R8 edge types, sources', async () => {
    const snap = await collectSnapshot(make(), target, at);
    expect(snap.workItems.length).toBeGreaterThan(0);
    checkInvariants(snap, sources);
  });

  it('resumes across small batches and ends with the same snapshot as one big batch', async () => {
    const one = await collectSnapshot(make(), target, at, { maxRequests: 1000, maxMs: 60_000 });
    const many = await collectSnapshot(make(), target, at, { maxRequests: 9, maxMs: 60_000 });
    const sig = (s: Snapshot) => s.edges.map((e) => `${e.type}${e.personId}${e.targetId}`).sort();
    expect(sig(many)).toEqual(sig(one));
  });

  it('never returns a done id it did not fetch, and stops inside the request budget', async () => {
    const src = make();
    const d = await src.discover(target);
    const ids = [...d.workItems.map((w) => w.id), ...d.pages.map((p) => p.id)];
    const batch = await src.details(d, ids, { maxRequests: 10, maxMs: 60_000 });
    expect(batch.done.every((id) => ids.includes(id))).toBe(true);
    expect(batch.done.length).toBeLessThan(ids.length);
    expect(batch.log.requests).toBeLessThanOrEqual(10);
  });
});

describe('Teamwork Graph adapter on a simulated Northwind site', () => {
  const report = async (opts: FakeOptions = {}) => {
    const t = twg(opts);
    const snap = await collectSnapshot(t.source, PAY, at);
    return { snap, report: analyzeTeam(snap), ...t };
  };
  const fixtureReport = async () =>
    analyzeTeam(
      await collectSnapshot(
        new FixtureGraphSource(fixture as GraphSnapshot, REF),
        { teamId: 'nw:team:payments' },
        at,
      ),
    );

  it('gives the fixture’s top 5, R6 and R7 (offline parity)', async () => {
    const [{ report: live }, fx] = await Promise.all([report(), fixtureReport()]);
    expect(live.ranked.slice(0, 5).map((s) => s.title)).toEqual(
      fx.ranked.slice(0, 5).map((s) => s.title),
    );
    expect(live.ranked.map((s) => [s.title, s.F])).toEqual(fx.ranked.map((s) => [s.title, s.F]));
    expect(live.critical.value).toBe(fx.critical.value);
    expect(live.classic.value).toBe(fx.classic.value);
    expect(live.classic.removed.map((m) => m.name)).toEqual(fx.classic.removed.map((m) => m.name));
    expect(live.ranked[0]?.key).toBe('PAY-1');
  });

  it('takes people, items, comments and goals from the graph; only missing fields from REST', async () => {
    const { snap, graph, rest } = await report();
    expect(snap.meta.sourceCounts.twg).toBeGreaterThan(snap.meta.sourceCounts.rest);
    // REST only for the creator, which JiraWorkItem lacks, page comments (no curated query), and
    // the items the team's work links to in other spaces (no query fetches one item by id).
    const linked = new Set(
      snap.workItems.filter((w) => !snap.teams[0]?.spaceIds.includes(w.spaceId)).map((w) => w.id),
    );
    const restTypes = new Set(
      snap.edges.filter((e) => e.source === 'rest' && !linked.has(e.targetId)).map((e) => e.type),
    );
    expect([...restTypes].sort()).toEqual(['commented', 'created']);
    expect(snap.workItems.find((w) => w.title === 'Retry metrics dashboard')).toMatchObject({
      key: expect.stringMatching(/^NWPLAT-/),
      parentId: null,
    });
    expect(rest.calls).not.toContain('issueComments');
    expect(graph.calls).toContain('atlassianUserWorkQuery');
    // A healthy scan: REST only for what the graph lacks, and no fallback at all.
    expect(snap.meta.fallbacks.map((f) => [f.kind, f.signal]).sort()).toEqual([
      ['supplement', 'linked work items in other spaces'],
      ['supplement', 'page comments'],
      ['supplement', 'work item parent, priority, links, updated, creator'],
    ]);
    expect(snap.goals.map((g) => g.name)).toEqual(['Q1 2027: cut failed payments 30%']);
  });

  it('falls back to REST for comments when the graph call fails, logging the reason and ids', async () => {
    const { snap, report: r } = await report({ failFields: ['jiraWorkItemComments'] });
    const f = snap.meta.fallbacks.find((x) => x.signal === 'comments');
    expect(f?.kind).toBe('fallback');
    expect(f?.reason).toMatch(/jiraWorkItemComments failed: User is not permitted/);
    expect(f?.count).toBe(snap.workItems.length);
    expect(snap.meta.failedRequestIds.length).toBe(snap.workItems.length);
    expect(r.ranked[0]?.title).toBe('Billing retries');
  });

  it('runs REST-only when the team lookup fails, and says the team is approximated', async () => {
    const { snap, report: r } = await report({ failFields: ['atlassianTeamsBySpace'] });
    expect(snap.meta.fallbacks.map((f) => f.signal)).toContain('team');
    expect(snap.meta.fallbacks.find((f) => f.signal === 'scan')?.reason).toMatch(
      /atlassianTeamsBySpace failed/,
    );
    expect(snap.edges.every((e) => e.source === 'rest')).toBe(true);
    expect(r.team.name).toBe('PAY (approximated team)');
    expect(r.ranked[0]?.title).toBe('Billing retries');
  });

  it('logs page comments as unavailable without the Confluence scopes, and still scores pages', async () => {
    const { snap, report: r } = await report({ confluence: false });
    expect(snap.meta.fallbacks.find((f) => f.signal === 'page comments')?.reason).toMatch(
      /unavailable: Confluence comments: HTTP 403/,
    );
    const pay1 = r.ranked.find((s) => s.key === 'PAY-1');
    expect(r.ranked[0]).toBe(pay1);
    expect(pay1?.docs.map((d) => d.title)).toEqual(['Retry backoff design']);
  });

  it('survives the intermittent failure seen live (70% of graph calls failing)', async () => {
    const { snap } = await report({ failRate: 0.7 });
    checkInvariants(snap, ['twg', 'rest']);
    expect(snap.meta.failedRequestIds.length).toBeGreaterThan(0);
  });
});

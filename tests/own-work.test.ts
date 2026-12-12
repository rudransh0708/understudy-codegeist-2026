// Understudy's own writes are never knowledge (live 12 Dec, ORB): the handover task it created
// under ORB-1 and assigned to Lena (ORB-37) was read by the next scan as Lena's work on ORB-1,
// and ORB-1 fell 0.85 → 0.66 ("fragility down 19%") with Lena having done nothing.
import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { allScores } from '../src/engine/analyze';
import type { Discovery, GraphSource } from '../src/engine/ports';
import type { Snapshot } from '../src/engine/types';
import { HandoverService } from '../src/app/handover';
import { handoverLabel } from '../src/app/jira-artifact';
import { ownArtifacts } from '../src/app/own-artifacts';
import { Service } from '../src/app/service';
import { withoutOwnWork } from '../src/scan/own-work';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './helpers/fake-site';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryJira } from './helpers/memory-jira';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';

const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
const LEAD = 'acc-lead';

/**
 * The fake site, plus every handover task MemoryJira created, read back by the next scan as
 * Jira and the graph would: a child of its item, assigned to the backup.
 */
function siteWithOurTasks(jira: MemoryJira): GraphSource {
  const inner = new TwgGraphSource({
    call: fakeGraph(),
    rest: new RestGraphSource(fakeRest()),
    cloudId: CLOUD,
    policy: instantPolicy,
  });
  const ours = new Set<string>();
  return {
    source: inner.source,
    async discover(target) {
      const d: Discovery = await inner.discover(target);
      for (const c of jira.created) {
        const parentKey = (c.fields.parent as { key: string }).key;
        const parent = d.workItems.find((w) => w.key === parentKey);
        if (!parent) continue;
        const labels = c.fields.labels as string[];
        const person = d.people.find((p) => labels.includes(handoverLabel(parentKey, p.id)));
        const id = `jira-${c.key}`;
        ours.add(id);
        d.workItems.push({
          ...parent,
          id,
          key: c.key,
          title: String(c.fields.summary),
          kind: 'workItem',
          parentId: parent.id,
          status: 'todo',
          due: null,
          links: [],
          goalIds: [],
        });
        if (person)
          d.edges.push({
            type: 'assigned',
            personId: person.id,
            targetId: id,
            at: '2026-12-04',
            source: 'twg',
          });
      }
      return d;
    },
    async details(discovery, ids, budget) {
      const r = await inner.details(
        discovery,
        ids.filter((i) => !ours.has(i)),
        budget,
      );
      return { ...r, done: [...r.done, ...ids.filter((i) => ours.has(i))] };
    },
  };
}

function setup(own: boolean) {
  let now = new Date('2026-12-03T12:00:00Z');
  let n = 0;
  const store = new MemoryStore();
  const kv = new MemoryKv();
  const plans = new MemoryPlans();
  const jira = new MemoryJira();
  const consents = new MemoryConsents();
  const service = new Service({
    store,
    kv,
    source: () => siteWithOurTasks(jira),
    now: () => now,
    newId: () => `s${++n}`,
    ...(own && {
      ownArtifacts: async (projectId: string) =>
        ownArtifacts(await plans.forProject(projectId), jira, projectId),
    }),
  });
  const handover = new HandoverService({
    scans: store,
    consents,
    plans,
    briefs: new MemoryBriefs(),
    model: async () => {
      throw new Error('no model in this test');
    },
    description: async (key) => `Description of ${key}.`,
    page: async () => ({ title: '', adf: null }),
    pageComments: async () => [],
    jira,
    now: () => now,
    kv,
  });
  const scan = async () => {
    let p = await service.start(LEAD, PAY, false);
    while (p.status === 'details') p = await service.batch(LEAD, PAY);
    expect(p.status).toBe('done');
    const r = await store.getReport({ viewer: LEAD, projectId: PAY.id });
    if (!r) throw new Error('no report');
    return r;
  };
  return {
    service,
    handover,
    plans,
    jira,
    scan,
    nextDay: () => (now = new Date('2026-12-04T12:00:00Z')),
  };
}

/** Scan, create PAY-1's handover plan with the suggested backup, rescan the next day. */
async function planThenRescan(own: boolean) {
  const s = setup(own);
  const before = await s.scan();
  const row = (r: typeof before) => allScores(r.report).find((x) => x.key === 'PAY-1');
  const pay1 = row(before);
  const view = await s.handover.view(LEAD, PAY, pay1?.id ?? '');
  const backup = view.pick?.candidates.find((c) => c.status === 'eligible');
  if (!backup) throw new Error('no eligible backup');
  const made = await s.handover.createPlan(LEAD, PAY, pay1?.id ?? '', backup.id);
  expect(made.status).toBe('created');
  expect(s.jira.created).toHaveLength(1);
  s.nextDay();
  const after = await s.scan();
  return { s, before: pay1, after: row(after), stored: after, backup };
}

describe('Understudy’s own writes are never knowledge (live 12 Dec, ORB-37)', () => {
  it('without the fix, our handover task lowered the item’s F (the live bug, reproduced)', async () => {
    const { before, after } = await planThenRescan(false);
    expect(after?.F).toBeLessThan(before?.F ?? 0);
  });

  it('creating a plan never lowers F: the task is no one’s knowledge and no child', async () => {
    const { before, after, stored, s } = await planThenRescan(true);
    expect(after?.F).toBe(before?.F);
    expect(after?.K).toBe(before?.K);
    expect(after?.knowers).toEqual(before?.knowers);
    const key = s.jira.created[0]?.key ?? '';
    expect(stored.ownWork?.itemIds).toEqual([`jira-${key}`]);
    // Nowhere in the stored report, so no reason line counts it as a child.
    expect(JSON.stringify(stored.report)).not.toContain(key);
  });

  it('a label alone is not ours; a plan record whose issue lost the label is not either', async () => {
    const plans = new MemoryPlans();
    const jira = new MemoryJira();
    jira.typedLabels = { 'PAY-90': ['understudy', 'understudy-handover-pay-1-acc-sam'] };
    const record = (key: string) => ({
      id: `p-${key}`,
      projectId: PAY.id,
      unitId: 'u',
      issueKey: 'PAY-1',
      backupAccountId: 'acc-sam',
      backupName: 'Sam',
      steps: [],
      briefId: null,
      requestedBy: LEAD,
      createdAt: '2026-12-03T12:00:00Z',
      jira: {
        state: 'created' as const,
        kind: 'task' as const,
        issueKey: key,
        commentId: null,
        error: null,
        at: '2026-12-03T12:00:00Z',
      },
    });
    await plans.insert(record('PAY-91')); // its issue carries no handover label any more
    const got = await ownArtifacts(await plans.forProject(PAY.id), jira, PAY.id);
    expect(got.issueKeys).toEqual([]);
  });

  it('the assignee’s open-item count keeps the task: it is real work for them', () => {
    const s: Snapshot = {
      scope: { teamId: 't' },
      people: [],
      teams: [],
      spaces: [],
      workItems: [
        { ...item('a'), status: 'in_progress' },
        { ...item('ours'), parentId: 'a' },
      ],
      pages: [],
      goals: [],
      edges: [
        { type: 'assigned', personId: 'lena', targetId: 'a', at: '2026-12-01', source: 'twg' },
        { type: 'assigned', personId: 'lena', targetId: 'ours', at: '2026-12-03', source: 'twg' },
      ],
      comments: [],
      meta: {
        fetchedAt: '',
        referenceDate: '2026-12-04',
        sourceCounts: { twg: 2, rest: 0, fixture: 0, consent: 0 },
        fallbacks: [],
        durationMs: 0,
        failedRequestIds: [],
        requests: 0,
      },
    };
    const out = withoutOwnWork(s, { itemIds: ['ours'], commentIds: [] });
    expect(out.workItems.map((w) => w.id)).toEqual(['a']);
    expect(out.edges.map((e) => e.targetId)).toEqual(['a']);
    expect(out.workload).toEqual({ lena: 2 });
  });
});

function item(id: string) {
  return {
    id,
    key: id.toUpperCase(),
    title: id,
    kind: 'workItem' as const,
    spaceId: 'sp',
    status: 'todo' as const,
    priority: null,
    due: null,
    parentId: null,
    links: [],
    goalIds: [],
    updated: null,
  };
}

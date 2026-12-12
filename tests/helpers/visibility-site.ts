// The D13 shared-scan site used by the visibility and privacy-path tests: Lead A scans PAY;
// Viewer B can't open three things from that scan (an epic, a child of PAY-1, a page).
import { expect } from 'vitest';
import fixture from '../fixtures/northwind.graph.json';
import { RestGraphSource } from '../../src/adapters/rest';
import { TwgGraphSource } from '../../src/adapters/twg/source';
import { HandoverService } from '../../src/app/handover';
import { Service } from '../../src/app/service';
import type { VisibilityPort } from '../../src/app/visibility';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './fake-site';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './memory-handover';
import { MemoryJira } from './memory-jira';
import { MemoryKv } from './memory-kv';
import { MemoryStore } from './memory-store';

export const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
export const A = 'acc-lead-a';
export const B = 'acc-viewer-b';
export const HIDDEN = [
  'nw:item:ledger-reconciliation',
  'nw:item:br-1',
  'nw:item:retry-backoff-design',
];
export const titleOf = (id: string) => fixture.items.find((i) => i.id === id)?.title ?? id;
const HIDDEN_TITLES = HIDDEN.map(titleOf);
export const fake = (id: string) => fakeIds.issueIds.get(id) ?? fakeIds.pageIds.get(id) ?? id;
const HIDDEN_KEYS = HIDDEN.map((id) => fakeIds.keys.get(id)).filter((k): k is string => !!k);

/** B can open everything except HIDDEN; counts the checks it answers. */
function visibilityFor(hidden: string[]) {
  const gone = new Set(hidden.map(fake));
  const port: VisibilityPort & { calls: number; gone: Set<string> } = {
    calls: 0,
    gone,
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

export function setup(hidden = HIDDEN) {
  let now = new Date('2026-12-03T12:00:00Z');
  let n = 0;
  const store = new MemoryStore();
  const kv = new MemoryKv();
  const briefs = new MemoryBriefs();
  const plans = new MemoryPlans();
  const visibility = visibilityFor(hidden);
  const jira = new MemoryJira();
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
    plans,
    briefs,
    model: async () => {
      throw new Error('no model in this test');
    },
    description: async (key) => `Description of ${key}.`,
    page: async () => ({ title: '', adf: null }),
    pageComments: async () => [],
    jira,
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
    plans,
    jira,
    visibility,
    scanAs,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    /** B loses access to these fixture items from now on (after a scan, say). */
    revoke: (ids: string[]) => ids.forEach((id) => visibility.gone.add(fake(id))),
  };
}

export const leaks = (value: unknown) => {
  // A page B can open keeps its own title, even when it names a hidden epic.
  const text = JSON.stringify(value).replaceAll(titleOf('nw:item:ledger-runbook'), '');
  // Keys as whole words: PAY-3 must not match PAY-30.
  return [
    ...HIDDEN_TITLES.filter((t) => text.includes(t)),
    ...HIDDEN_KEYS.filter((k) => new RegExp(`\\b${k}\\b`).test(text)),
  ];
};

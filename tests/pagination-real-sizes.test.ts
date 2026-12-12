// Pagination at the judge site's real sizes: curated graph queries return at most 25 rows a
// page, and RW (41 work items) and ORB (36) each need two pages or more. The full scan path
// (graph adapter, REST supplements, chunked job) must keep every item: none may go missing at a
// page boundary. The fake site pages exactly like the API (first/after, hasNextPage).
// https://developer.atlassian.com/platform/teamwork-graph/curated-queries/#pagination-and-limits
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { PAGE_SIZE } from '../src/adapters/twg/paging';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { loadSnapshot } from '../src/app/project-scan';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { scanBatch, startScan } from '../src/scan/job';
import { buildFixture } from '../seed/lib/fixture';
import { loadSpec } from '../seed/lib/spec';
import { CLOUD, fakeSite, instantPolicy } from './helpers/fake-site';
import { MemoryStore } from './helpers/memory-store';

const REF = new Date('2026-12-03T12:00:00Z');
const spec = (name: string) =>
  loadSpec(fileURLToPath(new URL(`../seed/${name}.yaml`, import.meta.url)));

async function scan(name: string, prefix: string, key: string) {
  const s = spec(name);
  const data = buildFixture(s, prefix);
  const ids: Record<string, string> = { [`${prefix}:space:${key}`]: '70000' };
  if (s.spaces.confluence.length) ids[`${prefix}:space:${key}-wiki`] = '70001';
  const site = fakeSite(data, ids, REF);
  const call = site.fakeGraph();
  const store = new MemoryStore();
  let n = 0;
  const deps = {
    source: new TwgGraphSource({
      call,
      rest: new RestGraphSource(site.fakeRest()),
      cloudId: CLOUD,
      policy: instantPolicy,
    }),
    store,
    settings: DEFAULT_SETTINGS,
    now: () => REF,
    newId: () => `scan-${++n}`,
  };
  const scanKey = { viewer: 'acc-viewer', projectId: '70000' };
  let p = await startScan(deps, scanKey, { jiraSpaceId: '70000', jiraSpaceKey: key });
  while (p.status === 'details') p = await scanBatch(deps, scanKey);
  expect(p.status).toBe('done');
  const stored = await store.getReport(scanKey);
  const snapshot = await loadSnapshot(store, stored as never, REF);
  return { s, snapshot, stored, calls: call.calls };
}

describe('pagination at the judge site’s real sizes', () => {
  it.each([
    ['replay', 'rw', 'RW', 41],
    ['orbit', 'orb', 'ORB', 36],
    ['nrel', 'nrel', 'NREL', 22],
  ])('%s: all %s work items arrive, across page boundaries', async (name, prefix, key, size) => {
    const { s, snapshot, stored, calls } = await scan(name, prefix, key);
    const titles = [...s.epics, ...s.items].map((w) => w.title).sort();
    expect(titles).toHaveLength(size);
    expect(snapshot.workItems.map((w) => w.title).sort()).toEqual(titles);
    // Every page of every Confluence space too.
    expect(snapshot.pages.map((p) => p.title).sort()).toEqual(s.pages.map((p) => p.title).sort());
    // More than 25 items: the space's work items took more than one graph page.
    const pages = calls.filter((c) => c === 'jiraSpaceWorkItems').length;
    expect(pages).toBe(Math.ceil(size / PAGE_SIZE));
    expect(stored?.report.meta.fallbacks ?? []).not.toContainEqual(
      expect.objectContaining({ what: 'work items' }),
    );
  });
});

// seed/orbit.yaml implements the Orbit design committed before it (docs/fresh-site.md,
// tests/fixtures/orbit/ground-truth.json). These checks pin the design's counts, not the
// engine's output: the engine runs on Orbit only after the engine-v1 freeze.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSpec } from '../seed/lib/spec';

const spec = loadSpec(fileURLToPath(new URL('../seed/orbit.yaml', import.meta.url)));
const work = [...spec.epics, ...spec.items];
const live = (w: (typeof work)[number]) =>
  w.status !== 'done' &&
  !('epic' in w && w.epic && spec.epics.find((e) => e.id === w.epic)?.status === 'done');

describe('Orbit spec (fresh-site Layers 1 and 2)', () => {
  it('has the designed size: 36 work items, 3 pages, about 60 comments', () => {
    expect(work).toHaveLength(36);
    expect(spec.pages).toHaveLength(3);
    const comments = [...work, ...spec.pages].flatMap((w) => w.comments ?? []);
    expect(comments.length).toBeGreaterThanOrEqual(55);
    expect(comments.length).toBeLessThanOrEqual(65);
  });

  it('uses the same 6 accounts (env 1..6) as Northwind, with an orb- label prefix', () => {
    expect(spec.people.map((p) => `${p.env}:${p.key}`).sort()).toEqual([
      '1:priya',
      '2:sam',
      '3:ali',
      '4:mei',
      '5:omar',
      '6:lena',
    ]);
    expect(spec.idLabelPrefix).toBe('orb-');
  });

  it('Omar comments on at least 70% of the work items and builds nothing', () => {
    const commented = work.filter((w) => w.comments?.some((c) => c.author === 'omar'));
    expect(commented).toHaveLength(26); // 72%, as docs/fresh-site.md states
    expect(work.some((w) => w.creator === 'omar' || w.assignee === 'omar')).toBe(false);
    expect(spec.pages.some((p) => p.creator === 'omar' || p.editors.includes('omar'))).toBe(false);
  });

  it('open Orbit items per person match the expected results', () => {
    const open: Record<string, number> = {};
    for (const w of work.filter(live))
      if (w.assignee) open[w.assignee] = (open[w.assignee] ?? 0) + 1;
    expect(open).toEqual({ mei: 8, ali: 8, sam: 2, lena: 8, priya: 1 });
  });

  it('Offline sync is Mei only, goal-linked and due in 8 days; Priya touches only her task', () => {
    const os = work.filter(
      (w) => w.id === 'offline-sync' || ('epic' in w && w.epic === 'offline-sync'),
    );
    expect(os).toHaveLength(6);
    expect(new Set(os.flatMap((w) => [w.creator, w.assignee]))).toEqual(new Set(['mei']));
    expect(spec.goal.linkedEpics).toEqual(['offline-sync']);
    expect(spec.goal.owner).toBe('mei');
    expect(spec.epics.find((e) => e.id === 'offline-sync')?.due).toBe('+8d');
    const priya = work.filter((w) => w.creator === 'priya' || w.assignee === 'priya');
    expect(priya.map((w) => w.id)).toEqual(['accessibility-audit']);
  });

  it('carries both decisions word for word with their numbers', () => {
    const comment = spec.epics.find((e) => e.id === 'offline-sync')?.comments?.[0]?.text ?? '';
    expect(comment).toContain('per field, last writer wins');
    expect(comment).toContain('40 lost edits a week');
    const page = spec.decisions.find((d) => d.id === 'd-sync-interval');
    expect(`${page?.what} ${page?.why}`).toMatch(/every 5 minutes.*9% of battery/);
  });
});

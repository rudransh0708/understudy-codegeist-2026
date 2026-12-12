// seed/nrel.yaml implements the NREL design committed with it (docs/nrel-expected.md,
// tests/fixtures/nrel/ground-truth.json). These checks pin the design, not the engine's output:
// they never run the engine.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import truth from './fixtures/nrel/ground-truth.json';
import { loadSpec } from '../seed/lib/spec';

const spec = loadSpec(fileURLToPath(new URL('../seed/nrel.yaml', import.meta.url)));
const work = [...spec.epics, ...spec.items];
const openOf = (person: string) =>
  work.filter((w) => w.assignee === person && w.status !== 'done').length;

describe('NREL spec (validation project)', () => {
  it('has the designed size: 5 epics, 17 work items, 5 pages; the same 6 accounts', () => {
    expect(spec.epics).toHaveLength(5);
    expect(spec.items).toHaveLength(17);
    expect(spec.pages).toHaveLength(5);
    expect(spec.people.map((p) => `${p.env}:${p.key}`).sort()).toEqual([
      '1:priya',
      '2:sam',
      '3:ali',
      '4:mei',
      '5:omar',
      '6:lena',
    ]);
    expect(spec.idLabelPrefix).toBe('nrel-');
  });

  it('adds open work only to Omar, Ali and Lena, so the committed projects keep their backups', () => {
    expect(['omar', 'ali', 'lena', 'mei', 'sam', 'priya'].map(openOf)).toEqual([5, 2, 1, 0, 0, 0]);
    // 12 Dec site-wide counts + NREL stay under the cap of 15 for everyone a committed result names.
    const before = { mei: 13, sam: 9, lena: 10, omar: 6, priya: 12 };
    for (const [p, n] of Object.entries(before)) expect(n + openOf(p)).toBeLessThan(15);
  });

  it('Priya only moves and approves the release item: no knowledge edge anywhere', () => {
    const touches = [...work, ...spec.pages].filter(
      (w) =>
        w.creator === 'priya' ||
        ('assignee' in w && w.assignee === 'priya') ||
        ('editors' in w && w.editors.includes('priya')),
    );
    expect(touches).toEqual([]);
    const release = spec.items.find((i) => i.id === 'se-3');
    expect(release?.transitionBy).toBe('priya');
    expect(release?.comments?.[0]?.author).toBe('priya');
  });

  it('carries the conflicting decisions word for word', () => {
    const text = (id: string) => {
      const d = spec.decisions.find((x) => x.id === id);
      return `${d?.what} Why: ${d?.why}`;
    };
    expect(text('d-retry-v1')).toMatch(/6 times over 48 hours/);
    expect(text('d-retry-v2')).toMatch(/4 times over 72 hours.*97%/);
    expect(spec.pages.find((p) => p.id === 'retry-policy-v1')?.title).toContain('superseded');
    const v2 = spec.pages.find((p) => p.id === 'retry-policy-v2')?.comments ?? [];
    expect(v2.map((c) => c.text.split(':')[0])).toEqual(['Proposal', 'Rejected']);
  });

  it('the truth file and the spec agree on every label', () => {
    const label = (id: string) =>
      [...spec.epics, ...spec.pages].find((x) => x.id === id)?.expected.fragility;
    for (const id of truth.high.nrel) expect(label(id)).toBe('high');
    for (const id of truth.medium.nrel) expect(label(id)).toBe('medium');
    for (const id of truth.low.filter((x) => x !== 'pager-rota')) expect(label(id)).toBe('low');
    expect(truth.r6.nrel).toBe(spec.busFactors[0]?.value);
  });
});

import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';
import { checkSpec, loadSpec, type Spec } from '../seed/lib/spec';
import { buildGroundTruth, greedyBusFactor, serialize } from '../seed/lib/truth';

const spec = loadSpec();
const truth = buildGroundTruth(spec);
const schema = JSON.parse(readFileSync('seed/ground-truth.schema.json', 'utf8')) as object;
const clone = (): Spec => structuredClone(spec);
/** Narrows away undefined, failing the test instead of using a non-null assertion. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

describe('northwind spec', () => {
  it('has the agreed shape', () => {
    expect(spec.epics).toHaveLength(12);
    expect(spec.pages).toHaveLength(8);
    expect(spec.items.length).toBeGreaterThanOrEqual(38);
    const epicSpace = new Map(spec.epics.map((e) => [e.id, e.space]));
    const pay =
      spec.epics.filter((e) => e.space === 'PAY').length +
      spec.items.filter((i) => !i.epic || epicSpace.get(i.epic) === 'PAY').length;
    // More than one page of 25 so curated-query paging runs on real data.
    expect(pay).toBeGreaterThan(25);
    const comments = [...spec.epics, ...spec.items, ...spec.pages].flatMap((x) => x.comments ?? []);
    expect(comments.length).toBeGreaterThanOrEqual(55);
    expect(spec.decisions).toHaveLength(3);
  });

  it('rejects broken references', () => {
    const bad = clone();
    must(bad.items[0]).assignee = 'nobody';
    expect(() => checkSpec(bad)).toThrow(/unknown person "nobody"/);
  });
});

describe('ground truth', () => {
  it('matches the committed seed/ground-truth.json byte for byte', () => {
    expect(readFileSync('seed/ground-truth.json', 'utf8')).toBe(serialize(truth));
  });

  it('is deterministic', () => {
    expect(serialize(buildGroundTruth(loadSpec()))).toBe(serialize(truth));
  });

  it('is valid against its JSON schema', () => {
    const validate = new Ajv({ allErrors: true }).compile(schema);
    expect(validate(truth), JSON.stringify(validate.errors)).toBe(true);
  });

  it('gives every expected-high item exactly one knower, on live work, with an understudy', () => {
    const high = truth.items.filter((i) => i.fragility === 'high');
    expect(high.map((i) => i.id)).toEqual(
      expect.arrayContaining([
        'billing-retries',
        'retry-backoff-design',
        'ledger-reconciliation',
        'search-reindex',
      ]),
    );
    for (const i of high) {
      expect(i.knowers).toHaveLength(1);
      expect(i.live).toBe(true);
      expect(i.understudy).not.toBeNull();
    }
  });

  it('encodes the required scenarios', () => {
    const item = (id: string) => must(truth.items.find((i) => i.id === id));
    expect(item('billing-retries')).toMatchObject({
      knowers: ['priya'],
      understudy: 'sam',
      critical: true,
    });
    expect(item('retry-backoff-design')).toMatchObject({
      knowers: ['priya'],
      dampened: ['lena'],
      understudy: 'sam',
    });
    expect(item('refund-webhooks')).toMatchObject({
      knowers: ['priya', 'sam'],
      fragility: 'low',
      understudy: null,
    });
    expect(item('ledger-reconciliation')).toMatchObject({ knowers: ['ali'], fragility: 'high' });
    expect(item('ledger-reconciliation').understudy).not.toBe('priya'); // busiest teammate
    expect(item('search-reindex')).toMatchObject({ knowers: ['mei'], understudy: 'omar' });
    expect(item('old-dashboard')).toMatchObject({ live: false, fragility: 'low' });
  });

  it('marks Ali overloaded and Lena as the broadcaster, and never picks them', () => {
    const p = (k: string) => must(truth.people.find((x) => x.key === k));
    expect(p('ali')).toMatchObject({ overloaded: true, broadcaster: false });
    expect(p('ali').openAssigned).toBeGreaterThanOrEqual(15);
    expect(p('lena')).toMatchObject({ broadcaster: true, openAssigned: 0 });
    expect(p('priya').openAssigned).toBeGreaterThan(p('sam').openAssigned);
    const picks = truth.items.map((i) => i.understudy);
    expect(picks).not.toContain('ali');
    expect(picks).not.toContain('lena');
  });

  it('has the expected bus factors and absence outcomes', () => {
    expect(truth.busFactors.map((b) => [b.team, b.value])).toEqual([
      ['payments', 1],
      ['platform', 1],
    ]);
    const a = must(truth.absences[0]);
    const b = must(truth.absences[1]);
    expect(a.stalls).toEqual(['billing-retries', 'retry-backoff-design']);
    expect(b.noCoverInsideTeam).toEqual(['billing-retries']);
    expect(b.crossTeam).toEqual({ 'billing-retries': 'mei' });
  });

  it('throws when a hand-written expectation contradicts the touches', () => {
    const bad = clone();
    must(must(bad.epics.find((e) => e.id === 'billing-retries')).comments).push({
      author: 'sam',
      text: 'x',
    });
    expect(() => buildGroundTruth(bad)).toThrow(/billing-retries: expected knowers/);
  });
});

describe('greedyBusFactor', () => {
  it('returns the smallest greedy removal set that orphans a critical item', () => {
    expect(greedyBusFactor(['a', 'b'], [{ knowers: ['a'] }])).toEqual(['a']);
    expect(greedyBusFactor(['a', 'b'], [{ knowers: ['a', 'b'] }])).toEqual(['a', 'b']);
    expect(greedyBusFactor(['a'], [{ knowers: ['x'] }])).toBeNull();
  });
});

import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';
import { checkSpec, loadSpec, parseOffset, parseWindow, type Spec } from '../seed/lib/spec';
import {
  buildGroundTruth,
  classicTruckFactor,
  greedyBusFactor,
  serialize,
} from '../seed/lib/truth';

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
    expect(truth.busFactors.map((b) => [b.team, b.critical.value])).toEqual([
      ['payments', 1],
      ['platform', 1],
    ]);
    // The classic truck factor is a computed reference, never lower than the critical one here.
    for (const bf of truth.busFactors) {
      expect(bf.classic.value).toBeGreaterThanOrEqual(bf.critical.value);
      expect(bf.classic.orphanedShare).toBeGreaterThan(0.5);
    }
    const a = must(truth.absences[0]);
    const b = must(truth.absences[1]);
    expect(a.stalls).toEqual(['billing-retries', 'retry-backoff-design']);
    expect(b.noCoverInsideTeam).toEqual(['billing-retries']);
    expect(b.crossTeam).toEqual({ 'billing-retries': 'mei' });
    expect(a.window).toEqual({ fromOffsetDays: 12, toOffsetDays: 28 });
  });

  it('stores dates only as offsets', () => {
    expect(readFileSync('seed/northwind.yaml', 'utf8')).not.toMatch(/due: \d{4}-|window: \d{4}-/);
    expect(must(truth.items.find((i) => i.id === 'billing-retries')).dueOffsetDays).toBe(9);
  });

  it('reads the overload cap from settings (R3)', () => {
    const strict = clone();
    strict.settings.overloadCap = 10; // Priya (11 open) becomes overloaded
    expect(() => buildGroundTruth(strict)).toThrow(/understudy is overloaded \(R3\)/);
    const lax = clone();
    lax.settings.overloadCap = 20; // Ali (16 open) is no longer overloaded, so he covers in B
    expect(() => buildGroundTruth(lax)).toThrow(/billing-retries still has in-team cover/);
  });

  it('never picks a comment-only participant, whoever it is (R2)', () => {
    const bad = clone();
    must(bad.epics.find((e) => e.id === 'settlement-reports')).expected.understudy = 'lena';
    expect(() => buildGroundTruth(bad)).toThrow(/comment-only \(R2\)/);
    expect(truth.people.filter((x) => !x.doer).map((x) => x.key)).toEqual(['lena']);
  });

  it('throws when a hand-written expectation contradicts the touches', () => {
    const bad = clone();
    must(bad.epics.find((e) => e.id === 'billing-retries')).assignee = 'sam';
    expect(() => buildGroundTruth(bad)).toThrow(/billing-retries: expected knowers/);
  });

  it('never makes a comment-only person a knower (R2)', () => {
    const spec = clone();
    must(must(spec.epics.find((e) => e.id === 'billing-retries')).comments).push({
      author: 'sam',
      text: 'x',
    });
    const t = buildGroundTruth(spec).items.find((i) => i.id === 'billing-retries');
    expect(t?.knowers).toEqual(['priya']);
  });
});

describe('day offsets', () => {
  it('parses offsets and windows', () => {
    expect(parseOffset('+9d')).toBe(9);
    expect(parseOffset('-3d')).toBe(-3);
    expect(parseWindow('+12d..+28d')).toEqual({ fromOffsetDays: 12, toOffsetDays: 28 });
    expect(() => parseOffset('2026-12-12')).toThrow(/not a day offset/);
    expect(() => parseWindow('+5d..+1d')).toThrow(/ends before/);
  });
});

describe('classicTruckFactor', () => {
  it('removes top knowers until more than half the weight is orphaned', () => {
    const items = [
      { knowers: ['a'], weight: 3 },
      { knowers: ['b'], weight: 1 },
      { knowers: ['a', 'b'], weight: 1 },
    ];
    expect(classicTruckFactor(['a', 'b'], items)).toMatchObject({ value: 1, removed: ['a'] });
  });
});

describe('greedyBusFactor', () => {
  it('returns the smallest greedy removal set that orphans a critical item', () => {
    expect(greedyBusFactor(['a', 'b'], [{ knowers: ['a'] }])).toEqual(['a']);
    expect(greedyBusFactor(['a', 'b'], [{ knowers: ['a', 'b'] }])).toEqual(['a', 'b']);
    expect(greedyBusFactor(['a'], [{ knowers: ['x'] }])).toBeNull();
  });
});

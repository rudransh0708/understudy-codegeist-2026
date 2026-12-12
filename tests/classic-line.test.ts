// The classic truck factor's headline never says "0 (the team only stalls if 0 people are
// out)" (live 11 Dec, RW): a number only when removing that many people crossed half the work.
import { describe, expect, it } from 'vitest';
import { CLASSIC_NONE, classicMeasured, classicText } from '../src/app/classic-line';
import { classicTruckFactor } from '../src/engine/busfactor';

const m = (id: string) => ({ id, name: id });
const unit = (id: string, knowerIds: string[], classicWeight = 1) => ({
  id,
  title: id,
  critical: false,
  importance: 1,
  knowerIds,
  classicWeight,
});

describe('classic truck factor wording (R7)', () => {
  it('no live work: not measured, never "0"', () => {
    const c = classicTruckFactor([m('a'), m('b'), m('c')], []);
    expect(c.value).toBe(0);
    expect(classicText(c)).toBe(CLASSIC_NONE.noWork);
    expect(classicMeasured(c)).toBe(false);
  });

  it('open work, but only standalone items (RW, live 12 Dec): says why, not "no live work"', () => {
    const c = classicTruckFactor([m('a'), m('b'), m('c')], []);
    expect(classicText(c, 5)).toBe(CLASSIC_NONE.standaloneOnly);
    expect(classicText(c, 5)).not.toMatch(/no live work/);
  });

  it('most work already known by nobody on the team: not reached, never "0"', () => {
    const c = classicTruckFactor(
      [m('a'), m('b'), m('c')],
      [unit('u1', []), unit('u2', []), unit('u3', ['a'])],
    );
    expect(c.value).toBe(0);
    expect(classicText(c)).toBe(CLASSIC_NONE.alreadyUncovered);
    expect(classicText(c)).not.toMatch(/\b0\b/);
  });

  it('even everyone out leaves most work covered (knowers outside the team): not reached', () => {
    const c = classicTruckFactor(
      [m('a'), m('b'), m('c')],
      [unit('u1', ['a', 'x']), unit('u2', ['b', 'y']), unit('u3', ['c'])],
    );
    expect(c.orphanedShare).toBeLessThanOrEqual(0.5);
    expect(classicText(c)).toBe(CLASSIC_NONE.neverStalls);
    expect(classicMeasured(c)).toBe(false);
  });

  it('a real crossing keeps the number', () => {
    const c = classicTruckFactor(
      [m('a'), m('b'), m('c')],
      [unit('u1', ['a']), unit('u2', ['a']), unit('u3', ['b']), unit('u4', ['c'])],
    );
    expect(classicText(c)).toBe(
      'Classic truck factor: 2 (the team only stalls if 2 people are out)',
    );
    expect(classicMeasured(c)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { coverage, fragilityLoad } from '../src/engine/coverage';
import { analyzeTeam } from '../src/engine/analyze';
import { withConsent } from '../src/engine/consent';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { northwind } from './helpers/build';

const row = (id: string, F: number, label: 'high' | 'medium' | 'low') => ({ id, F, label });

describe('team coverage (D15)', () => {
  it('fragility load is Σ F over high and medium items only', () => {
    expect(
      fragilityLoad([row('a', 0.7, 'high'), row('b', 0.1, 'medium'), row('c', 0.05, 'low')]),
    ).toBe(0.8);
    expect(fragilityLoad([])).toBe(0);
  });

  it('hides what does not apply: no plans, no baseline, nothing fragile', () => {
    const base = {
      saidYes: new Set<string>(),
      plans: { inProgress: 0, done: 0 },
      now: { date: '2026-12-10', load: 1 },
    };
    expect(coverage({ ...base, ranked: [row('a', 0.7, 'high')], baseline: null }).sentence).toBe(
      '0 of 1 fragile item has a backup who said yes',
    );
    expect(coverage({ ...base, ranked: [row('a', 0.01, 'low')], baseline: null }).sentence).toBe(
      'No fragile items',
    );
    // A baseline from the same day (the first scan itself) shows no percentage.
    expect(
      coverage({ ...base, ranked: [], baseline: { date: '2026-12-10', load: 2 } }).change,
    ).toBeNull();
  });

  it('says up, down or unchanged honestly, and counts plans', () => {
    const c = (load: number, plans = { inProgress: 2, done: 1 }) =>
      coverage({
        ranked: [row('a', 0.7, 'high'), row('b', 0.3, 'high')],
        saidYes: new Set(['a', 'x']),
        plans,
        now: { date: '2026-12-18', load },
        baseline: { date: '2026-12-14', load: 2 },
      });
    expect(c(1.5).sentence).toBe(
      '1 of 2 fragile items have a backup who said yes · 2 handover plans in progress, 1 done · fragility down 25% since 14 Dec',
    );
    expect(c(2.5, { inProgress: 0, done: 0 }).sentence).toMatch(/· fragility up 25% since 14 Dec$/);
    expect(c(2).sentence).toMatch(/fragility unchanged since 14 Dec$/);
  });

  it('on Northwind, a trained backup for Billing retries lowers the load (same function as the eval)', async () => {
    const snap = await northwind('nw:team:payments');
    const before = analyzeTeam(snap, DEFAULT_SETTINGS);
    const trained = analyzeTeam(
      withConsent(snap, [
        {
          unitId: 'nw:item:billing-retries',
          personId: 'nw:person:sam',
          state: 'trained',
          at: '2026-12-03T00:00:00Z',
        },
      ]),
      DEFAULT_SETTINGS,
    );
    expect(fragilityLoad(trained.ranked)).toBeLessThan(fragilityLoad(before.ranked));
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeTeam, type TeamReport } from '../src/engine/analyze';
import { simulateAbsence } from '../src/engine/absence';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import type { Snapshot } from '../src/engine/types';
import { northwind } from './helpers/build';

const p = (k: string) => `nw:person:${k}`;
const opts = { settings: DEFAULT_SETTINGS, now: '2026-12-03T12:00:00Z' };
let snap: Snapshot;
let report: TeamReport;

beforeAll(async () => {
  snap = await northwind('nw:team:payments');
  report = analyzeTeam(snap, DEFAULT_SETTINGS);
});

const run = (out: string[], from = '2026-12-15', to = '2026-12-31') =>
  simulateAbsence(snap, report, { out: out.map(p), from, to }, opts);

describe('simulateAbsence', () => {
  it('A: Priya out stalls Billing retries and its page, ranked by F, Sam covers both', () => {
    const r = run(['priya']);
    expect(r.stalled.map((s) => s.title)).toEqual(['Billing retries', 'Retry backoff design']);
    expect(r.stalled[0]?.F).toBeGreaterThanOrEqual(r.stalled[1]?.F ?? 1);
    expect(r.stalled.map((s) => s.understudy?.name)).toEqual(['Sam', 'Sam']);
    expect(r.stalled.every((s) => !s.crossTeam)).toBe(true);
    expect(r.goalsAtRisk).toEqual([
      expect.objectContaining({
        name: 'Q1 2027: cut failed payments 30%',
        units: ['Billing retries', 'Retry backoff design'],
      }),
    ]);
    expect(r.headline).toBe(
      'If Priya is out 15 Dec–31 Dec, 1 item stalls with 1 linked doc (1 goal at risk); Sam can cover Billing retries.',
    );
    // The page is folded under the item it documents, as in the ranked list.
    expect(r.stalled.map((s) => [s.title, s.foldedInto])).toEqual([
      ['Billing retries', null],
      ['Retry backoff design', 'nw:item:billing-retries'],
    ]);
  });

  it('B: several people out at once; with Sam out too, Mei covers from another team', () => {
    const r = run(['priya', 'sam']);
    expect(r.stalled.map((s) => s.id.replace('nw:item:', '')).sort()).toEqual([
      'billing-retries',
      'fraud-rules',
      'refund-webhook-contract',
      'refund-webhooks',
      'retry-backoff-design',
      'settlement-reports',
    ]);
    const billing = r.stalled.find((s) => s.title === 'Billing retries');
    expect(billing?.understudy?.name).toBe('Mei');
    expect(billing?.crossTeam).toBe(true);
    // Nobody out is ever the backup.
    expect(r.stalled.some((s) => ['Priya', 'Sam'].includes(s.understudy?.name ?? ''))).toBe(false);
    expect(r.headline).toMatch(
      /^If Priya and Sam are out .*4 items stall with 2 linked docs.*Mei can cover Billing retries \(from another team\)/,
    );
  });

  it('lists due dates that fall inside the window, earliest first', () => {
    const r = run(['priya'], '2026-12-03', '2026-12-31');
    const due = r.stalled.find((s) => s.title === 'Billing retries')?.dueInWindow ?? [];
    expect(due.length).toBeGreaterThan(0);
    expect(due.map((d) => d.due)).toEqual([...due.map((d) => d.due)].sort());
    expect(due.every((d) => d.due >= '2026-12-03' && d.due <= '2026-12-31')).toBe(true);
    // The page inherits the due dates of the work it documents.
    expect(r.stalled.find((s) => s.title === 'Retry backoff design')?.dueInWindow).toEqual(due);
    // Counted once per item: the folded page shares its item's due date.
    expect(r.headline).toContain('1 with a due date inside');
    expect(run(['priya']).stalled[0]?.dueInWindow).toEqual([]);
  });

  it('says so when nothing stalls', () => {
    const r = run(['lena']);
    expect(r.stalled).toEqual([]);
    expect(r.headline).toBe(
      'If Lena is out 15 Dec–31 Dec, nothing stalls: everything they know has another knower.',
    );
  });

  it('rejects bad input', () => {
    expect(() => run([])).toThrow(/at least one/);
    expect(() => run(['nobody'])).toThrow(/Not in this team/);
    expect(() => run(['priya'], '2026-12-31', '2026-12-15')).toThrow(/end on or after/);
    expect(() => run(['priya'], '15 Dec', '2026-12-31')).toThrow(/YYYY-MM-DD/);
  });
});

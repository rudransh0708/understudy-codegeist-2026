import { describe, expect, it } from 'vitest';
import {
  absenceAnswer,
  dayOf,
  evaluatedAnswer,
  proximityOf,
  isAbsent,
  invokerOf,
  issueKeyOf,
  parseAbsent,
  parsePeople,
  projectKeyOf,
  sourceOf,
} from '../src/actions/inputs';
import { analyzeTeam, classicLine } from '../src/engine/analyze';
import { CLASSIC_DEFINITION, ONE_ABSENCE_DEFINITION } from '../src/engine/wording';
import { simulateAbsence } from '../src/engine/absence';
import { coverage } from '../src/engine/coverage';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { northwind } from './helpers/build';

const scan = {
  scoredOn: '2026-12-03',
  sources: '183 signals: 134 graph · 49 REST',
  graphShare: 0.73,
  degraded: false,
  summary: null,
  note: null,
  why: null,
  degradedRun: null,
};

describe('Rovo action inputs', () => {
  it('finds the caller: the Rovo payload context, else the MCP call principal (S9)', () => {
    expect(
      invokerOf({ context: { accountId: 'rovo-user' } }, { principal: { accountId: 'x' } }),
    ).toBe('rovo-user');
    // An external MCP client's payload context has cloudId, moduleKey and the product only.
    const mcp = { context: { cloudId: 'c1' } };
    expect(invokerOf(mcp, { principal: { accountId: 'mcp-user' } })).toBe('mcp-user');
    expect(() => invokerOf(mcp, {})).toThrow('No signed-in user in the action context');
    expect(() => invokerOf({}, { principal: { accountId: '' } })).toThrow(/No signed-in user/);
  });

  it('takes a valid issue key from the input, else from the page', () => {
    expect(issueKeyOf({ issueKey: ' pay-1 ' })).toBe('PAY-1');
    expect(issueKeyOf({ issueKey: 'billing', context: { jira: { issueKey: 'PAY-3' } } })).toBe(
      'PAY-3',
    );
    expect(issueKeyOf({ issueKey: 'PAY-1); DROP' })).toBeUndefined();
    expect(issueKeyOf({})).toBeUndefined();
  });

  it('reads who is out by first or full name', () => {
    const out = parseAbsent('Priya, Sam and Ali; ');
    expect(out).toEqual(['priya', 'sam', 'ali']);
    expect(isAbsent('Sam', out)).toBe(true);
    expect(isAbsent('Sam Okafor', ['sam'])).toBe(true);
    expect(isAbsent('Samira', ['sam'])).toBe(false);
    expect(parseAbsent(undefined)).toEqual([]);
  });

  it('reads simulate_absence inputs: project, people, dates', () => {
    expect(projectKeyOf({ projectKey: ' pay ' })).toBe('PAY');
    expect(projectKeyOf({ context: { jira: { issueKey: 'PAY-3' } } })).toBe('PAY');
    expect(projectKeyOf({ projectKey: 'PAY; x' })).toBeUndefined();
    expect(parsePeople('Priya, Sam Okafor and Ali')).toEqual(['Priya', 'Sam Okafor', 'Ali']);
    expect(dayOf('2026-12-15', 'from')).toBe('2026-12-15');
    expect(dayOf(undefined, 'from')).toBeUndefined();
    expect(() => dayOf('15 Dec', 'from')).toThrow(/YYYY-MM-DD/);
    expect(() => dayOf('2026-13-45', 'to')).toThrow(/YYYY-MM-DD/);
  });

  it('answers what stalls with keys, backups and the scan it came from', async () => {
    const snap = await northwind('nw:team:payments');
    const report = analyzeTeam(snap, DEFAULT_SETTINGS);
    const r = simulateAbsence(
      snap,
      report,
      { out: ['nw:person:priya'], from: '2026-12-15', to: '2026-12-31' },
      { settings: DEFAULT_SETTINGS, now: '2026-12-03T12:00:00Z' },
    );
    const resilience = {
      oneAbsence: report.critical.sentence,
      oneAbsenceMeans: ONE_ABSENCE_DEFINITION,
      classic: classicLine(report.classic.value),
      classicMeans: CLASSIC_DEFINITION,
      contrast: report.contrast,
    };
    const cov = coverage({
      ranked: report.ranked,
      saidYes: new Set(),
      plans: { inProgress: 1, done: 0 },
      now: { date: '2026-12-03', load: 2 },
      baseline: null,
    });
    const a = absenceAnswer(
      { ...r, sample: false, leftOut: null, scan, members: [], resilience, coverage: cov },
      'PAY',
    );
    // D15: the page's coverage line, word for word.
    expect(a.teamCoverage).toBe(cov.sentence);
    expect(a.teamCoverage).toMatch(
      /^0 of \d+ fragile items have a backup who said yes · 1 handover plan in progress$/,
    );
    // The same sentences as the page's cards and banner.
    expect(a.teamResilience?.classic).toBe(
      'Classic truck factor: 3 (the team only stalls if 3 people are out)',
    );
    expect(a.teamResilience?.contrast).toMatch(
      /survives any 2 people being out\. But just one absence \(Priya\)/,
    );
    expect(a.headline).toMatch(/^If Priya is out 15 Dec–31 Dec, 1 item stalls with 1 linked doc/);
    expect(a.stalled).toHaveLength(1);
    expect(a.stalled[0]).toMatchObject({
      linkedDocs: [
        expect.stringMatching(/^Retry backoff design \(high, F \d\.\d\d, known only by Priya\)$/),
      ],
      knownOnlyBy: ['Priya'],
      backup: { name: 'Sam', consent: 'not asked', otherTeam: false },
    });
    expect(a.stalled[0]?.fragility).toMatch(/^high \(F \d\.\d\d\)$/);
    expect(a.source).toMatch(/^Your Understudy scan of PAY scored 2026-12-03/);
    // No scores of people: the backup carries a reason, never a number.
    expect(JSON.stringify(a.stalled.map((s) => s.backup))).not.toMatch(/score/);
  });

  it('says when the scan is stale', () => {
    const view = { sample: false, scan };
    expect(sourceOf(view, 'PAY', new Date('2026-12-08T12:00:00Z'))).not.toMatch(/Stale/);
    expect(sourceOf(view, 'PAY', new Date('2026-12-20T12:00:00Z'))).toMatch(
      /Stale: scored 17 days ago; rescan/,
    );
  });

  it('evaluates a named backup in words: proximity, workload, new to this work', () => {
    expect([0, 0.1, 0.4, 0.9].map(proximityOf)).toEqual(['none', 'low', 'some', 'close']);
    const a = evaluatedAnswer({
      id: 'acc-lena',
      name: 'Lena',
      score: 0.1,
      closeness: 0,
      sameTeam: true,
      open: 3,
      status: 'eligible',
      consent: null,
      linkedItems: [],
      sharedWith: null,
      reasons: ['new to this work: no linked or shared work in the graph yet'],
      reason: 'new to this work: no linked or shared work in the graph yet',
      plan: ['Orientation: read the brief for Billing retries'],
      manual: true,
      newToWork: true,
    });
    expect(a).toMatchObject({
      proximity: 'none',
      newToWork: true,
      openItems: 3,
      consent: 'not asked',
    });
    // Never a score for a person.
    expect(Object.keys(a)).not.toContain('score');
    expect(Object.keys(a)).not.toContain('closeness');
  });
});

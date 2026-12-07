import { describe, expect, it } from 'vitest';
import { restUseLine, sourcesLine } from '../src/app/sources';
import type { Fallback, SnapshotMeta } from '../src/engine/types';

const meta = (fallbacks: Fallback[], twg = 134, rest = 40, fixture = 0): SnapshotMeta => ({
  fetchedAt: '2026-12-07T09:00:00Z',
  referenceDate: '2026-12-07',
  sourceCounts: { twg, rest, fixture, consent: 0 },
  fallbacks,
  durationMs: 0,
  failedRequestIds: [],
  requests: 122,
});

const fields: Fallback = {
  kind: 'supplement',
  signal: 'work item parent, priority, links, updated, creator',
  reason: 'not fields of JiraWorkItem in the Teamwork Graph: Jira REST search',
  count: 40,
};

describe('data sources line', () => {
  it('calls REST for missing fields a supplement, not a fallback (live run 2)', () => {
    expect(sourcesLine(meta([fields]))).toBe(
      '174 signals: 134 graph · 40 REST (fields not in the graph) · 0 fallbacks (graph share 77%)',
    );
    expect(restUseLine(fields)).toMatch(/^REST \(not in the graph\) · work item parent/);
  });

  it('counts only real graph failures as fallbacks', () => {
    const failed: Fallback = { kind: 'fallback', signal: 'comments', reason: 'x failed', count: 3 };
    expect(sourcesLine(meta([fields, failed]))).toBe(
      '174 signals: 134 graph · 40 REST (fields not in the graph, and fallbacks) · 3 fallbacks (graph share 77%)',
    );
    expect(restUseLine(failed)).toBe('Fallback · comments (3): x failed');
  });

  it('describes sample data without a fallback count', () => {
    expect(sourcesLine(meta([], 0, 0, 90))).toBe('90 signals: 90 sample data (graph share 0%)');
  });
});

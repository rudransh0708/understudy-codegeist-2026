import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({
  default: {},
  __getRuntime: () => ({ contextAri: 'ari:cloud:jira::site/abc' }),
}));

const { operationNameOf, runtimeContextAri, siteAri } = await import('../src/spike/twg-request');
const { buildQueryDocument, CURATED_QUERIES } = await import('../src/spike/curated');

describe('twg request helpers', () => {
  it('builds the Jira site ARI used as X-Query-Context', () => {
    expect(siteAri('88e2e15a-4259-4062-b727-f822160f4bbf')).toBe(
      'ari:cloud:jira::site/88e2e15a-4259-4062-b727-f822160f4bbf',
    );
  });
  it('names every curated query operation in company_operation form', () => {
    for (const q of CURATED_QUERIES) {
      expect(operationNameOf(buildQueryDocument(q))).toBe(`understudy_${q.key}`);
    }
    expect(operationNameOf('{ anonymous }')).toBeUndefined();
  });
  it('reads the runtime context ARI the SDK would send', () => {
    expect(runtimeContextAri()).toBe('ari:cloud:jira::site/abc');
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({
  default: {},
  __getRuntime: () => ({ contextAri: 'ari:cloud:jira::site/abc' }),
}));

const { idsSuffix, operationNameOf, requestIdsOf, runtimeContextAri, siteAri } =
  await import('../src/adapters/twg/request');
const { buildQueryDocument, CURATED_QUERIES } = await import('../src/adapters/twg/curated');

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

describe('requestIdsOf', () => {
  it('collects id-like extension fields and gateway headers', () => {
    const headers = new Headers({ 'atl-traceid': 't-1', 'content-type': 'application/json' });
    const r = requestIdsOf(
      {
        errors: [{ message: 'x', extensions: { classification: 'Forbidden', requestId: 'r-9' } }],
        extensions: { gateway: { request_id: 'g-1', crossRegion: false }, cost: 3 },
      },
      headers,
    );
    expect(r.ids).toEqual({
      'errors[0].extensions.requestId': 'r-9',
      'extensions.gateway.request_id': 'g-1',
      'atl-traceid': 't-1',
    });
    expect(r.extensionKeys).toEqual([
      'errors[0].extensions.classification',
      'errors[0].extensions.requestId',
      'extensions.cost',
      'extensions.gateway',
    ]);
    expect(idsSuffix(r.ids)).toBe(
      ' [request ids: extensions.gateway.request_id=g-1, errors[0].extensions.requestId=r-9, atl-traceid=t-1]',
    );
    expect(idsSuffix({})).toBe('');
  });
});

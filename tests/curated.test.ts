import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildQueryDocument, CURATED_QUERIES } from '../src/spike/curated';

// A missing Teamwork Graph scope silently drops rows, so guard it in CI.
const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
const declaredScopes = new Set(
  [...manifest.matchAll(/^\s*-\s*['"]?([a-z:-]+)['"]?\s*$/gm)].map((m) => m[1]),
);

describe('curated query catalog', () => {
  it('has unique keys', () => {
    const keys = CURATED_QUERIES.map((q) => q.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(CURATED_QUERIES.map((q) => [q.key, q.scopes] as const))(
    '%s: every scope it needs is declared in manifest.yml',
    (_key, scopes) => {
      for (const scope of scopes) expect(declaredScopes).toContain(scope);
    },
  );

  it('builds a paginated document with first/after and inline fragments', () => {
    const [first] = CURATED_QUERIES;
    if (!first) throw new Error('empty catalog');
    const doc = buildQueryDocument(first);
    expect(doc).toContain('first: $first, after: $after');
    expect(doc).toContain('... on JiraWorkItem { id key summary }');
    expect(doc).toContain('pageInfo { hasNextPage endCursor }');
  });

  it('never selects user emails', () => {
    for (const q of CURATED_QUERIES) expect(buildQueryDocument(q)).not.toMatch(/\bemail\b/);
  });
});

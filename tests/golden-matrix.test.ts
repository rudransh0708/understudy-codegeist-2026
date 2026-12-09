// docs/golden-matrix.md names a test for every golden case; this keeps that table true.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const doc = readFileSync('docs/golden-matrix.md', 'utf8');
const refs = [...doc.matchAll(/`(tests\/[\w-]+\.test\.ts)` › ([^|]+?) \|/g)].map((m) => ({
  file: m[1] ?? '',
  title: (m[2] ?? '').trim(),
}));

describe('golden matrix', () => {
  it('names at least 20 cases', () => {
    expect(refs.length).toBeGreaterThanOrEqual(20);
  });
  it.each(refs)('$file has "$title"', ({ file, title }) => {
    expect(readFileSync(file, 'utf8')).toContain(title);
  });
});

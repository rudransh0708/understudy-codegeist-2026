// D18: R6 and R7 have one definition each, repeated word for word on every surface.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_DEFINITION, ONE_ABSENCE_DEFINITION, WHY_THEY_DIFFER } from '../src/engine/wording';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
/** Markdown may wrap or quote a line: compare with whitespace and '>' markers collapsed. */
const flat = (s: string) => s.replace(/\n>\s?/g, ' ').replace(/\s+/g, ' ');

describe('R6 and R7 definitions (D18)', () => {
  const defs = [ONE_ABSENCE_DEFINITION, CLASSIC_DEFINITION, WHY_THEY_DIFFER];
  for (const doc of ['README.md', 'docs/decisions.md', 'docs/judging.md'])
    it(`${doc} carries all three word for word`, () => {
      for (const d of defs) expect(flat(read(doc))).toContain(d);
    });

  it('the page hover text uses the shared constants', () => {
    const ui = read('static/ui/src/FragileWork.tsx');
    expect(ui).toContain('content={ONE_ABSENCE_DEFINITION}');
    expect(ui).toContain('content={`${CLASSIC_DEFINITION} ${WHY_THEY_DIFFER}`}');
  });

  it('Rovo answers with them and the skill says to give them word for word', () => {
    expect(read('src/app/handover.ts')).toMatch(/oneAbsenceMeans: ONE_ABSENCE_DEFINITION/);
    expect(read('src/app/handover.ts')).toMatch(/classicMeans: CLASSIC_DEFINITION/);
    expect(read('skills/understudy-absence-planning/SKILL.md')).toContain(
      '`resilience.oneAbsenceMeans` or `resilience.classicMeans`',
    );
  });
});

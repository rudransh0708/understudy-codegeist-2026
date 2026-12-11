// Adversarial citations: every must-reject decision is rejected by the rule meant to catch it,
// and every faithful decision is kept. Fixtures and the rules: eval/adversarial.ts.
import { describe, expect, it } from 'vitest';
import { INPUT, judge, MUST_KEEP, MUST_REJECT } from '../eval/adversarial';
import { missingNumbers, numbersOf, sourcesHash } from '../src/llm/brief';

const RULE_WORDS = {
  a: /is not in the input/,
  b: /of its terms/,
  c: /^states /,
  d: /neither wrote/,
} as const;

describe('adversarial citations', () => {
  it.each(MUST_REJECT)('rejects: $name (rule $rule)', (c) => {
    const o = judge(c);
    expect(o.kept).toBe(false);
    expect(o.why).toMatch(RULE_WORDS[c.rule as keyof typeof RULE_WORDS]);
  });

  it.each(MUST_KEEP)('keeps: $name', (c) => {
    expect(judge(c)).toMatchObject({ kept: true, why: null });
  });

  it('reads numbers, not issue keys or citation ids', () => {
    expect(numbersOf('ORB-12 syncs every 5 minutes (page 123#3), 1,500 edits, 9%')).toEqual([
      '5',
      '1500',
      '9',
    ]);
    expect(missingNumbers('every 10 minutes', 'every 5 minutes')).toEqual(['10']);
  });

  it('the checker’s names (team, page authors) never change the hash, so no brief is redrafted', () => {
    const bare = {
      ...INPUT,
      team: undefined,
      pages: INPUT.pages.map((p) => ({ id: p.id, title: p.title, blocks: p.blocks })),
    };
    expect(sourcesHash(INPUT)).toBe(sourcesHash(bare));
  });
});

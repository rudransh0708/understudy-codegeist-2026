// D25 (13 Dec): a page's title numbers ("v2") and its dates ("1 Dec 2026") back a citation of
// any section of that page; every other number must be in the cited section. Live case: NREL-4's
// brief dropped both true decisions with "states 2, 1, 2026, which page …#3 does not".
import { describe, expect, it } from 'vitest';
import { MUST_REJECT, judge } from '../eval/adversarial';
import { pageNumbersOf, verifyBrief, type BriefInput } from '../src/llm/brief';

const WHY =
  'Why: 6 attempts in 48 hours hit partner rate limits during the October outage; 4 attempts over 72 hours delivered 97% of failed webhooks in the November load test.';

/** The seeded "Retry policy v2" page as the brief reads it (seed/seed.ts pageBody). */
const input = (decisionBlocks: string[]): BriefInput => ({
  item: {
    key: 'NREL-4',
    title: 'Webhook retries',
    status: 'In Progress',
    due: null,
    description: '',
  },
  children: [],
  comments: [],
  pages: [
    {
      id: 'v2',
      title: 'Retry policy v2',
      authors: ['Lena Novak'],
      blocks: [
        { id: 'v2#1', text: 'Status: accepted on 1 Dec 2026. Replaces "Retry policy v1".' },
        { id: 'v2#2', text: 'Related work: NREL-4 Webhook retries' },
        ...decisionBlocks.map((text, i) => ({ id: `v2#${i + 3}`, text })),
      ],
    },
  ],
  missing: [],
});
const LIVE = input([
  `We retry a failed webhook 4 times over 72 hours, with exponential backoff. ${WHY}`,
]);

const check = (text: string, cites: string, src: BriefInput = LIVE) => {
  const v = verifyBrief(
    { summary: 's', decisions: [{ text, commentId: cites }], openQuestions: [], risks: [] },
    src,
  );
  return v.ok
    ? { kept: v.brief.decisions.length === 1, why: v.dropped[0]?.why ?? null }
    : { kept: false, why: v.dropped[0]?.why ?? null };
};

describe('numbers from the cited page’s title and dates (D25)', () => {
  it('reads the title’s numbers and dates anywhere on the page, nothing else', () => {
    expect(
      pageNumbersOf('Retry policy v2', [
        { text: 'Status: accepted on 1 Dec 2026.' },
        { text: 'Reviewed Dec 3, 2026 and on 2026-12-05; 6 attempts in 48 hours.' },
      ]),
    ).toEqual(['2', '1', '2026', '3', '12', '05']);
    // Not a date: a word that merely starts like a month.
    expect(pageNumbersOf('Plan', [{ text: 'Marketing 2026 spend' }])).toEqual([]);
  });

  it('live drop 1 now kept: the current policy, with "v2" and the acceptance date', () => {
    expect(
      check(
        'Retry policy v2, accepted on 1 Dec 2026: a failed webhook is retried 4 times over 72 hours with exponential backoff.',
        'v2#3',
      ),
    ).toEqual({ kept: true, why: null });
  });

  it('live drop 2 now kept: why v2 replaced the earlier policy', () => {
    expect(
      check(
        'Since 1 Dec 2026, v2 retries 4 times over 72 hours because 6 attempts in 48 hours hit partner rate limits during the October outage.',
        'v2#3',
      ),
    ).toEqual({ kept: true, why: null });
  });

  it('adversarial: "v2 = 6 attempts" fails when 6 is only in another section of the page', () => {
    // The page states 6 attempts elsewhere (its own "why" section); the cited section doesn't.
    const split = input([
      'We retry a failed webhook 4 times over 72 hours, with exponential backoff.',
      WHY,
    ]);
    const o = check(
      'Retry policy v2: we retry a failed webhook 6 times over 72 hours, with exponential backoff.',
      'v2#3',
      split,
    );
    expect(o.kept).toBe(false);
    expect(o.why).toMatch(/^states 6, which page v2#3 does not/);
  });

  it('a number neither in the section, the title nor a date still fails', () => {
    expect(
      check(
        'Retry policy v2: webhooks retry 5 times over 72 hours with exponential backoff.',
        'v2#3',
      ).why,
    ).toMatch(/^states 5,/);
  });

  it('known limit: when the cited section itself holds both numbers, a swapped claim passes', () => {
    // In the seeded layout the decision and its "why" are one section, so "6" is in it. The
    // number rule proves each number is in the source, not what it is attached to.
    expect(
      check(
        'Retry policy v2: we retry a failed webhook 6 times over 72 hours, with exponential backoff.',
        'v2#3',
      ).kept,
    ).toBe(true);
  });

  it('every committed must-reject fixture is still rejected', () => {
    expect(MUST_REJECT.length).toBe(8);
    expect(MUST_REJECT.filter((c) => judge(c).kept)).toEqual([]);
  });
});

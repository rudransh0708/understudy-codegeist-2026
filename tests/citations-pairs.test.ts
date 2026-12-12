// D20: a decision that spans two comments (a proposal and the short reply agreeing to it) cites
// both, and the citation rules run on their text together. Live 11 Dec on ORB-2: the model
// cited one comment of each pair (7% and 17% overlap), both attempts failed, "No brief".
// D19's rules still hold: every cited comment must be in the viewer's input, and the cited
// comments must be a run (same item, next to each other).
import { describe, expect, it } from 'vitest';
import {
  BRIEF_TOOL,
  briefMessages,
  droppedOverall,
  overlap,
  generateBrief,
  verifyBrief,
  type BriefInput,
  type BriefModel,
} from '../src/llm/brief';

// ORB-13 and ORB-15 as seeded (seed/orbit.yaml), with the live comment ids.
const INPUT: BriefInput = {
  item: {
    key: 'ORB-2',
    title: 'Push notifications',
    status: 'in progress',
    due: null,
    description: 'Push notifications for the mobile app.',
  },
  children: [
    { key: 'ORB-13', title: 'Permission prompt timing', status: 'done', assignee: 'Ali Haddad' },
    { key: 'ORB-15', title: 'Quiet hours', status: 'in progress', assignee: 'Ali Haddad' },
  ],
  comments: [
    {
      id: '10074',
      itemKey: 'ORB-13',
      author: 'Omar Farouk',
      text: 'Ask after the first sync, not at launch?',
    },
    { id: '10075', itemKey: 'ORB-13', author: 'Ali Haddad', text: 'Agreed, moved it.' },
    { id: '10076', itemKey: 'ORB-13', author: 'Mei Lin', text: 'Copy for the prompt is final.' },
    { id: '10078', itemKey: 'ORB-15', author: 'Omar Farouk', text: 'Default 10 pm to 7 am?' },
    { id: '10079', itemKey: 'ORB-15', author: 'Ali Haddad', text: 'Yes, local time.' },
  ],
  pages: [],
  missing: [],
  team: ['Omar Farouk', 'Ali Haddad', 'Mei Lin', 'Sam Okafor', 'Lena Novak', 'Priya Raman'],
};

const TIMING = 'Ask for notification permission after the first sync, not at launch.';
const QUIET = 'Quiet hours default to 10 pm to 7 am, in local time.';

const brief = (decisions: unknown[]) => ({
  summary: 'Push notifications are in progress.',
  decisions,
  openQuestions: [],
  risks: [],
});

describe('decisions that span two comments (D20)', () => {
  it('(a) the ORB-13 pair passes when both comments are cited', () => {
    const v = verifyBrief(
      brief([
        { text: TIMING, commentId: '10074', commentIds: ['10074', '10075'] },
        { text: QUIET, commentId: '10078', commentIds: ['10078', '10079'] },
      ]),
      INPUT,
    );
    expect(v.dropped).toEqual([]);
    expect(v.ok && v.brief.decisions).toEqual([
      { text: TIMING, commentId: '10074', commentIds: ['10074', '10075'] },
      { text: QUIET, commentId: '10078', commentIds: ['10078', '10079'] },
    ]);
  });

  it('(a) commentIds alone also works; a lone commentId stays one id (recordings)', () => {
    const v = verifyBrief(
      brief([
        { text: TIMING, commentId: '', commentIds: ['10074', '10075'] },
        { text: QUIET, commentId: 'comment 10078', commentIds: ['comment 10079'] },
      ]),
      INPUT,
    );
    expect(v.ok && v.brief.decisions.map((d) => d.commentIds)).toEqual([
      ['10074', '10075'],
      ['10078', '10079'],
    ]);
  });

  it('(b) the short reply alone still fails, as it did live', () => {
    const v = verifyBrief(
      brief([
        { text: TIMING, commentId: '10075' },
        { text: QUIET, commentId: '10079' },
      ]),
      INPUT,
    );
    expect(v.ok).toBe(false);
    expect(v.dropped.map((d) => d.why)).toEqual([
      expect.stringMatching(/shares \d+% of its terms with comment 10075/),
      // "Yes, local time." shares enough words, but not the hours it agrees to.
      'states 10, 7, which comment 10079 does not',
    ]);
  });

  it('(c) citing a comment that is not next to it, or on another item, fails', () => {
    const v = verifyBrief(
      brief([
        // Same item, but 10076 is not the reply to 10074.
        { text: TIMING, commentId: '10074', commentIds: ['10074', '10076'] },
        // Padding a weak citation with an unrelated item's comment.
        { text: QUIET, commentId: '10079', commentIds: ['10079', '10074'] },
      ]),
      INPUT,
    );
    expect(v.ok).toBe(false);
    expect(v.dropped.map((d) => d.why)).toEqual([
      'cites sources that are not next to each other (comment 10074 + comment 10076)',
      'cites sources on different items or pages (comment 10079 + comment 10074)',
    ]);
  });

  it('(d) a comment the viewer can’t see is not in their input, so citing it fails', () => {
    // Briefs are built from the viewer's visible snapshot (D13): a hidden comment never arrives.
    const asViewer = { ...INPUT, comments: INPUT.comments.filter((c) => c.id !== '10075') };
    const v = verifyBrief(
      brief([{ text: TIMING, commentId: '10074', commentIds: ['10074', '10075'] }]),
      asViewer,
    );
    expect(v.ok).toBe(false);
    expect(v.dropped[0]?.why).toBe('comment 10075 is not in the input');
  });

  it('D19 rules run on the union: a number in neither comment still fails', () => {
    const v = verifyBrief(
      brief([
        {
          text: 'Quiet hours default to 11 pm to 7 am, in local time.',
          commentIds: ['10078', '10079'],
          commentId: '10078',
        },
        { text: TIMING, commentIds: ['10074', '10075', '10076', '10078'], commentId: '10074' },
      ]),
      INPUT,
    );
    expect(v.dropped.map((d) => d.why)).toEqual([
      'states 11, which comment 10078 + comment 10079 does not',
      'cites 4 sources (at most 3)',
    ]);
  });

  it('ORB-13 as worded live (12 Dec): attribution words no longer push it under 30%', () => {
    // Scored 29% before: names, "proposed" and the issue key counted as content no comment had.
    const live =
      'Ask users for push permission after the first sync rather than at launch; Omar Farouk proposed this and Ali Haddad agreed (ORB-13).';
    const pair = 'Ask after the first sync, not at launch?\nAgreed, moved it.';
    // Before: 4 shared of 14 terms (29%), the 10 others incl. omar, farouk, ali, haddad,
    // proposed, orb. Now: ask, first, sync, launch of ask, users, push, permission, first,
    // sync, rather, launch.
    expect(overlap(live, pair, INPUT.team)).toBe(0.5);
    const v = verifyBrief(
      brief([{ text: live, commentId: '10074', commentIds: ['10074', '10075'] }]),
      INPUT,
    );
    expect(v.dropped).toEqual([]);
    // A fabricated claim with the same attribution still fails against the same pair.
    const made = verifyBrief(
      brief([
        {
          text: 'Cache images offline for thirty days; Omar Farouk proposed this and Ali Haddad agreed (ORB-13).',
          commentId: '10074',
          commentIds: ['10074', '10075'],
        },
      ]),
      INPUT,
    );
    expect(made.dropped[0]?.why).toMatch(/of its terms/);
  });

  it('a decision is shown once: dropped in one attempt, kept in another → only kept', async () => {
    const quietAlone = { text: QUIET, commentId: '10079' };
    const quietPair = { text: QUIET, commentId: '10078', commentIds: ['10078', '10079'] };
    const bad = { text: 'Ship it on Friday.', commentId: '10075' };
    const answers = [brief([quietAlone, bad]), brief([quietPair, bad])];
    let i = 0;
    const r = await generateBrief(
      {
        model: 'test',
        async call() {
          return {
            arguments: answers[i++],
            usage: { input_tokens: 1, output_tokens: 1 },
            costUsd: 0,
          };
        },
      },
      INPUT,
    );
    // First attempt: quiet hours dropped (numbers), "Ship it" dropped; kept nothing → retry.
    expect(r.attempts.map((a) => a.ok)).toEqual([false, true]);
    expect(r.brief?.decisions.map((d) => d.text)).toEqual([QUIET]);
    const shown = droppedOverall(r.attempts, r.brief);
    expect(shown.map((d) => d.text)).toEqual(['Ship it on Friday.']); // once, not twice
  });

  it('the prompt and the tool schema ask for the pair together', () => {
    const [system] = briefMessages(INPUT);
    expect(system?.content).toMatch(/cite both comments together\s+in commentIds/);
    const items = BRIEF_TOOL.function.parameters.properties.decisions.items;
    expect(items.properties.commentIds).toMatchObject({ type: 'array', maxItems: 3 });
    expect(items.required).toEqual(['text', 'commentId']);
  });

  it('the ORB-2 run: one model call, a brief, where single citations failed twice', async () => {
    const calls: unknown[] = [];
    const model = (args: unknown[]): BriefModel => ({
      model: 'test',
      async call() {
        const a = args[calls.length];
        calls.push(a);
        return { arguments: a, usage: { input_tokens: 1, output_tokens: 1 }, costUsd: 0.01 };
      },
    });
    const single = brief([{ text: TIMING, commentId: '10075' }]);
    const failed = await generateBrief(model([single, single]), INPUT);
    expect(failed.brief).toBeNull();
    calls.length = 0;
    const paired = brief([{ text: TIMING, commentId: '10074', commentIds: ['10074', '10075'] }]);
    const ok = await generateBrief(model([paired]), INPUT);
    expect(ok.brief?.decisions).toHaveLength(1);
    expect(ok.attempts).toHaveLength(1);
  });
});

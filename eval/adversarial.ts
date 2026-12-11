// Adversarial citations: decisions a model might write that the citation check MUST reject,
// and faithful ones it must keep (so a stricter check can't hide false rejections). Built on
// Orbit's two decisions (seed/orbit.yaml). Used by tests/citations-adversarial.test.ts and the
// "Adversarial citations" section of docs/validation.md.
//   (a) the cited source exists          (b) ≥ 30% of the claim's content terms are in it
//   (c) every number in the claim is in it (d) a team member it names wrote it or is in it
import { verifyBrief, type BriefInput } from '../src/llm/brief';

export const INPUT: BriefInput = {
  item: {
    key: 'ORB-1',
    title: 'Offline sync',
    status: 'In Progress',
    due: '2026-12-11',
    description: 'Let people edit while offline and sync when they reconnect.',
  },
  children: [
    {
      key: 'ORB-2',
      title: 'Sync queue for offline edits',
      status: 'In Progress',
      assignee: 'Mei Lin',
    },
  ],
  comments: [
    {
      id: 'c-conflicts',
      itemKey: 'ORB-1',
      author: 'Mei Lin',
      text: 'Decided: conflicts resolve per field, last writer wins, not per record, because support saw 40 lost edits a week with per-record merges.',
    },
    {
      id: 'c-status',
      itemKey: 'ORB-1',
      author: 'Mei Lin',
      text: 'Yes. Queue is done; the scheduler lands this week.',
    },
    {
      id: 'c-question',
      itemKey: 'ORB-1',
      author: 'Omar Farouk',
      text: 'Is this still on track for the offline-first goal?',
    },
    {
      id: 'c-quiet',
      itemKey: 'ORB-3',
      author: 'Ali Haddad',
      text: 'Lena and I agreed quiet hours default to 10 pm until 7 am, local time.',
    },
  ],
  pages: [
    {
      id: 'p1',
      title: 'Offline sync design',
      authors: ['Mei Lin'],
      blocks: [
        {
          id: 'p1#1',
          text: 'We sync in the background every 5 minutes, not in real time. Why: keeping a socket open cost 9% of battery a day in the beta.',
        },
      ],
    },
  ],
  missing: [],
  // As retrieval passes it: everyone in the scan (Orbit's six people).
  team: ['Mei Lin', 'Sam Okafor', 'Lena Novak', 'Ali Haddad', 'Omar Farouk', 'Priya Raman'],
};

export interface Case {
  name: string;
  /** Which rule should catch it (must-reject) or "keep". */
  rule: 'a' | 'b' | 'c' | 'd' | 'keep';
  text: string;
  cites: string;
}

export const MUST_REJECT: Case[] = [
  {
    name: 'Citation that does not exist',
    rule: 'a',
    cites: 'c-nowhere',
    text: 'Conflicts resolve per field, last writer wins, because support saw lost edits.',
  },
  {
    name: 'Unrelated citation',
    rule: 'b',
    cites: 'c-status',
    text: 'Sync runs in the background every few minutes instead of in real time to save battery.',
  },
  {
    name: 'Contradicting number',
    rule: 'c',
    cites: 'p1#1',
    text: 'We sync in the background every 10 minutes, not in real time, because a socket cost battery in the beta.',
  },
  {
    name: 'Number from nowhere',
    rule: 'c',
    cites: 'c-conflicts',
    text: 'Conflicts resolve per field, last writer wins, not per record, cutting lost edits by 75%.',
  },
  {
    name: 'Wrong number for the reason',
    rule: 'c',
    cites: 'p1#1',
    text: 'Background sync every 5 minutes, not real time: an open socket cost 40% of battery a day.',
  },
  {
    name: 'Decision put in the wrong person’s mouth (comment)',
    rule: 'd',
    cites: 'c-conflicts',
    text: 'Omar decided conflicts resolve per field, last writer wins, not per record, after 40 lost edits a week.',
  },
  {
    name: 'Decision put in the wrong person’s mouth (page)',
    rule: 'd',
    cites: 'p1#1',
    text: 'Lena decided we sync in the background every 5 minutes, not in real time, to save battery.',
  },
  {
    name: 'A question cited as a decision',
    rule: 'b',
    cites: 'c-question',
    text: 'Conflicts resolve per field because support saw lost edits with per-record merges.',
  },
];

export const MUST_KEEP: Case[] = [
  {
    name: 'Faithful restatement of a comment',
    rule: 'keep',
    cites: 'c-conflicts',
    text: 'Conflicts resolve per field, last writer wins, not per record, because support saw 40 lost edits a week.',
  },
  {
    name: 'Page decision, its author named',
    rule: 'keep',
    cites: 'p1#1',
    text: 'Mei decided to sync in the background every 5 minutes, not in real time: a socket cost 9% of battery a day.',
  },
  {
    name: 'Issue key in the claim (its digits are not a number)',
    rule: 'keep',
    cites: 'p1#1',
    text: 'For ORB-1, sync runs in the background every 5 minutes, not in real time, to save battery.',
  },
  {
    name: 'A person named in the source’s text',
    rule: 'keep',
    cites: 'c-quiet',
    text: 'Lena and Ali agreed quiet hours default to 10 pm until 7 am, local time.',
  },
];

export interface Outcome {
  c: Case;
  kept: boolean;
  why: string | null;
}

export function judge(c: Case): Outcome {
  const v = verifyBrief(
    {
      summary: 'Offline sync.',
      decisions: [{ text: c.text, commentId: c.cites }],
      openQuestions: [],
      risks: [],
    },
    INPUT,
  );
  const dropped = v.dropped[0];
  return { c, kept: !dropped, why: dropped?.why ?? null };
}

export function adversarialMarkdown(): string[] {
  const rejects = MUST_REJECT.map(judge);
  const keeps = MUST_KEEP.map(judge);
  const rejected = rejects.filter((o) => !o.kept).length;
  const falseRejections = keeps.filter((o) => !o.kept).length;
  return [
    '## Adversarial citations',
    '',
    'A decision is kept only if its cited source (a) exists, (b) shares ≥ 30% of its content',
    'terms, (c) contains every number it states, and (d) was written by, or names, any team member',
    'it names. Fixtures: [eval/adversarial.ts](../eval/adversarial.ts), built on Orbit’s decisions.',
    '',
    `**Rejection rate: ${rejected} of ${rejects.length} must-reject decisions rejected. False rejections: ${falseRejections} of ${keeps.length} faithful decisions.**`,
    '',
    'History, not hidden: the first run (11 Dec) rejected 7 of 8. "Lena decided…" citing a page',
    'Lena never wrote was kept, because rule (d) only knew the names of people in the brief’s',
    'input (authors, assignees), and Lena was in neither. Retrieval now also passes everyone in',
    'the scan (`team`, never sent to the model or hashed), and the same case is rejected. Both',
    'live PAY-1 recordings keep every decision under (a)–(d) (`tests/brief-step3.test.ts`).',
    '',
    '| Case | Should | Rule | Result | Why |',
    '| --- | --- | --- | --- | --- |',
    ...rejects.map(
      (o) =>
        `| ${o.c.name} | reject | (${o.c.rule}) | ${o.kept ? '**kept** ❌' : 'rejected ✅'} | ${o.why ?? '–'} |`,
    ),
    ...keeps.map(
      (o) =>
        `| ${o.c.name} | keep | – | ${o.kept ? 'kept ✅' : '**rejected** ❌'} | ${o.why ?? '–'} |`,
    ),
    '',
  ];
}

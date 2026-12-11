// Sentences shared by the page, Rovo and the docs, so they read the same everywhere. No imports:
// the UI bundles this file.

export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** "Classic truck factor: 3 (the team only stalls if 3 people are out)" (R7). */
export function classicLine(value: number): string {
  return `Classic truck factor: ${value} (the team only stalls if ${people(value)} ${value === 1 ? 'is' : 'are'} out)`;
}

// The two bus factors, defined once (docs/decisions.md D18) and repeated word for word in the
// README, the page's hover text, Rovo's answers and the video script (tests/definitions.test.ts).

/** R6. */
export const ONE_ABSENCE_DEFINITION =
  'One absence stalls work: the smallest number of team members who, out at the same time, would leave at least one critical item (live work linked to a goal, or due within 14 days or overdue) with nobody else who knows it.';

/** R7. */
export const CLASSIC_DEFINITION =
  "Classic truck factor (Avelino et al. 2016): how many team members must leave, the most knowledgeable first, before more than half of the team's live work, weighted so goal-linked and due-soon items count more, has nobody who knows it.";

/** Why R6 and R7 can disagree. */
export const WHY_THEY_DIFFER =
  'They can differ because the classic truck factor counts all of the team’s work at once, while one absence looks only at critical work: one person who alone knows one critical item makes it 1, even when the team as a whole survives several people leaving.';

// Sentences shared by the page, Rovo and the docs, so they read the same everywhere. No imports:
// the UI bundles this file.

export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** "Classic truck factor: 3 (the team only stalls if 3 people are out)" (R7). */
export function classicLine(value: number): string {
  return `Classic truck factor: ${value} (the team only stalls if ${people(value)} ${value === 1 ? 'is' : 'are'} out)`;
}

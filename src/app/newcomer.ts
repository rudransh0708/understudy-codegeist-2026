// When PICK's only suggestions are newcomers, say so above them (13 Dec). This is wording only:
// PICK's choice is unchanged (engine-v2 stays frozen), so a newcomer is still the suggestion.
import type { Candidate } from '../engine/pick';

export const NEWCOMER_ONLY =
  'No one with experience is free. The closest option is a newcomer to train; plan extra time.';

/**
 * The line to show above the suggestions, or null. "Suggested" means eligible and not asked by
 * hand; the line appears only when there is at least one and every one is new to this work.
 */
export function newcomerOnly(
  candidates: readonly Pick<Candidate, 'status' | 'newToWork' | 'manual'>[],
): string | null {
  const suggested = candidates.filter((c) => c.status === 'eligible' && !c.manual);
  return suggested.length && suggested.every((c) => c.newToWork) ? NEWCOMER_ONLY : null;
}

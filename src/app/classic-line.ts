// The classic truck factor (R7) in words, for the page and Rovo. Kept out of src/engine so the
// frozen engine (engine-v1 hash) is untouched; the UI bundles this file, so no runtime imports.
import type { ClassicTruckFactor } from '../engine/busfactor';
import { classicLine } from '../engine/wording';

/** When the greedy removal never measured a real "N people out" (live 11 Dec, RW: "0"). */
export const CLASSIC_NONE = {
  noWork: 'Classic truck factor: not measured — the team has no live work to weigh yet',
  alreadyUncovered:
    'Classic truck factor: not reached — most of the live work already has nobody on the team who knows it, so nobody’s absence changes it',
  neverStalls:
    'Classic truck factor: not reached — no group of team members’ absence leaves most of the work uncovered',
} as const;

type Classic = Pick<ClassicTruckFactor, 'value' | 'orphanedShare' | 'totalWeight'>;

/** The headline: a number only when removing that many people really crossed half the work. */
export function classicText(c: Classic): string {
  if (c.totalWeight <= 0) return CLASSIC_NONE.noWork;
  if (c.value === 0) return CLASSIC_NONE.alreadyUncovered;
  if (c.orphanedShare <= 0.5) return CLASSIC_NONE.neverStalls;
  return classicLine(c.value);
}

/** True when the headline is a real number, so "Losing … leaves X%" is worth saying. */
export const classicMeasured = (c: Classic) =>
  c.totalWeight > 0 && c.value > 0 && c.orphanedShare > 0.5;

// "About N minutes left" for a running scan (Step 5 A.4e): from the pace so far, never a promise.
// Pure, so the project page and the tests share it.
import type { Progress } from '../scan/job';

/** Milliseconds left at the pace so far, or null until there is a pace to go by. */
export function estimateLeftMs(p: Pick<Progress, 'total' | 'done' | 'startedAt'>, nowMs: number) {
  const elapsed = nowMs - Date.parse(p.startedAt);
  const left = p.total - p.done;
  // Under 5% done (or under 3 items) the pace says little.
  if (left <= 0 || p.done < Math.max(3, p.total * 0.05) || !(elapsed > 0)) return null;
  return Math.round((elapsed / p.done) * left);
}

/** Plain words: "less than a minute left", "about 4 minutes left". */
export function etaText(ms: number | null): string | null {
  if (ms === null) return null;
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'less than a minute left';
  return `about ${min} minute${min === 1 ? '' : 's'} left`;
}

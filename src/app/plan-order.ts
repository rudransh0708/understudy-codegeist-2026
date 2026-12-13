// Plan steps: current docs before superseded ones (13 Dec, NREL). The engine builds the steps
// (engine-v2, frozen); this only reorders and labels them for display, the Jira task and Rovo.

/** A doc whose title says it no longer applies, quoted as plan steps quote titles. */
const OLD = /'([^']*\b(?:superseded|deprecated|obsolete)\b[^']*)'/gi;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const HISTORY_ONLY = '(history only)';

/**
 * Superseded docs move to the end, labelled "(history only)". In a list of things to read the
 * doc is cut from the list and read last on its own; a step about the doc itself moves last.
 */
export function historyLast(steps: readonly string[]): string[] {
  const now: string[] = [];
  const later: string[] = [];
  for (const step of steps) {
    if (step.endsWith(HISTORY_ONLY)) {
      later.push(step);
      continue;
    }
    const old = [...step.matchAll(OLD)].map((m) => m[1] ?? '');
    if (!old.length) {
      now.push(step);
      continue;
    }
    let rest = step;
    for (const t of old) rest = rest.replace(new RegExp(`(?:,\\s*| and )'${escape(t)}'`, 'g'), '');
    if (old.every((t) => !rest.includes(`'${t}'`))) {
      // It was one doc in a list: the step stays, the old doc is read last.
      now.push(rest);
      later.push(...old.map((t) => `Read '${t}' ${HISTORY_ONLY}`));
    } else later.push(`${step} ${HISTORY_ONLY}`);
  }
  return [...now, ...new Set(later)];
}

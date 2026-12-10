// Team coverage (D15): one read-only line saying whether the team is getting ready before
// anyone is out, from stored data only (the shown scan, consent records, plans, and the
// baseline kept on the stored report). The same sentence on the page, in Rovo and over MCP.
import type { ItemScore } from './analyze';

/** Σ F over a scan's items labelled high or medium: the "fragility" the line compares (D15). */
export interface LoadPoint {
  /** The scan's reference date (YYYY-MM-DD). */
  date: string;
  load: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** D15: Σ F over ranked items labelled high or medium (attached docs are inside their row). */
export function fragilityLoad(ranked: readonly Pick<ItemScore, 'F' | 'label'>[]): number {
  return round2(ranked.filter((r) => r.label !== 'low').reduce((n, r) => n + r.F, 0));
}

export interface CoverageInput {
  /** The shown scan's rows (already filtered to what the viewer can open). */
  ranked: readonly Pick<ItemScore, 'id' | 'F' | 'label'>[];
  /** Unit ids with a backup who said yes (pledged or trained, today's state). */
  saidYes: ReadonlySet<string>;
  /** The project's plans: not done and not stepped back count as "in progress". */
  plans: { inProgress: number; done: number };
  /** The shown scan's own load and date, from the whole scan (a number, no titles). */
  now: LoadPoint;
  /** The first good scan's load and date, if one is kept; null hides the percentage. */
  baseline: LoadPoint | null;
}

export interface Coverage {
  fragile: number;
  covered: number;
  plansInProgress: number;
  plansDone: number;
  /** Percent change of the fragility load since the baseline (negative = down). */
  change: { since: string; percent: number } | null;
  sentence: string;
}

/** "3 Dec" */
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function coverage(c: CoverageInput): Coverage {
  const fragile = c.ranked.filter((r) => r.label !== 'low');
  const covered = fragile.filter((r) => c.saidYes.has(r.id)).length;
  const change =
    c.baseline && c.baseline.load > 0 && c.baseline.date < c.now.date
      ? {
          since: c.baseline.date,
          percent: Math.round(((c.now.load - c.baseline.load) / c.baseline.load) * 100),
        }
      : null;
  const parts: string[] = [];
  parts.push(
    fragile.length
      ? `${covered} of ${plural(fragile.length, 'fragile item has', 'fragile items have')} a backup who said yes`
      : 'No fragile items',
  );
  const { inProgress, done } = c.plans;
  if (inProgress && done)
    parts.push(
      `${plural(inProgress, 'handover plan', 'handover plans')} in progress, ${done} done`,
    );
  else if (inProgress)
    parts.push(`${plural(inProgress, 'handover plan', 'handover plans')} in progress`);
  else if (done) parts.push(`${plural(done, 'handover plan', 'handover plans')} done`);
  if (change)
    parts.push(
      change.percent < 0
        ? `fragility down ${-change.percent}% since ${day(change.since)}`
        : change.percent > 0
          ? `fragility up ${change.percent}% since ${day(change.since)}`
          : `fragility unchanged since ${day(change.since)}`,
    );
  return {
    fragile: fragile.length,
    covered,
    plansInProgress: inProgress,
    plansDone: done,
    change,
    sentence: parts.join(' · '),
  };
}

// How much it matters if a unit of work stalls. Deterministic, in [0, 1]:
//
//   I = 0.35·goal + 0.30·due + 0.10·priority + 0.15·scope + 0.10·blocking
//
//   goal      1 if the unit (or a child) contributes to a goal
//   due       1 if due within criticalDueDays (c) or overdue; falls linearly to 0 at 3c; 0 if none
//   priority  highest 1, high 0.75, medium 0.5, low 0.25, lowest 0; unknown counts as medium
//   scope     open children / 5, capped at 1
//   blocking  1 if it blocks another live unit
//
// A page that documents a unit inherits 0.9 × that unit's importance when that is higher: the
// design doc behind a goal-linked epic matters as much as the epic.
// "Critical" (R6) is the definition in docs/northwind.md: live, and goal-linked or due within
// criticalDueDays (or overdue). It is not a threshold on I.
import type { Unit } from './scope';
import type { EngineSettings } from './settings';
import type { Priority } from './types';

export type FactorKind = 'goal' | 'due' | 'priority' | 'scope' | 'blocking' | 'documents';

export interface ImportanceFactor {
  kind: FactorKind;
  /** The factor's own value in [0, 1]. */
  value: number;
  /** Its share of I (value × weight, or the inherited amount). */
  contribution: number;
  /** Plain-language text, or null when the factor says nothing worth showing. */
  text: string | null;
}

export interface Importance {
  I: number;
  factors: ImportanceFactor[];
  critical: boolean;
  /** Days until due (negative = overdue), or null. */
  dueInDays: number | null;
  /** R7 classic weight: base + goalLinked + dueSoon (docs/northwind.md). */
  classicWeight: number;
}

const PRIORITY_VALUE: Record<Priority, number> = {
  highest: 1,
  high: 0.75,
  medium: 0.5,
  low: 0.25,
  lowest: 0,
};
const PRIORITY_LABEL: Record<Priority, string> = {
  highest: 'Highest',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  lowest: 'Lowest',
};

export const round = (x: number, digits = 3) => Math.round(x * 10 ** digits) / 10 ** digits;

export function daysUntil(due: string, referenceDate: string): number {
  const d = Math.round((Date.parse(due) - Date.parse(referenceDate)) / 86_400_000);
  return d === 0 ? 0 : d; // avoid -0
}

export function dueText(days: number): string {
  if (days < 0) return `overdue by ${-days} day${days === -1 ? '' : 's'}`;
  if (days === 0) return 'due today';
  return `due in ${days} day${days === 1 ? '' : 's'}`;
}

export function dueValue(days: number | null, criticalDueDays: number): number {
  if (days === null) return 0;
  if (days <= criticalDueDays) return 1;
  const end = 3 * criticalDueDays;
  return days >= end ? 0 : (end - days) / (end - criticalDueDays);
}

export interface ImportanceContext {
  settings: EngineSettings;
  referenceDate: string;
  goalName: (id: string) => string;
  unitTitle: (id: string) => string;
  /** Importance of already-scored non-page units, for documents inheritance. */
  importanceOf: (unitId: string) => number | undefined;
}

export function importanceOf(u: Unit, ctx: ImportanceContext): Importance {
  const { settings: st, referenceDate } = ctx;
  const w = st.importance;
  const dueInDays = u.due ? daysUntil(u.due, referenceDate) : null;
  const goal = u.goalIds.length ? 1 : 0;
  const due = dueValue(dueInDays, st.criticalDueDays);
  const priority = u.priority ? PRIORITY_VALUE[u.priority] : 0.5;
  const scope = Math.min(1, u.openChildren / st.scopeChildren);
  const blocking = u.blocks.length ? 1 : 0;

  const factors: ImportanceFactor[] = [
    {
      kind: 'goal',
      value: goal,
      contribution: goal * w.goal,
      text: goal
        ? `linked to goal ${u.goalIds.map((g) => `'${ctx.goalName(g)}'`).join(', ')}`
        : null,
    },
    {
      kind: 'due',
      value: due,
      contribution: due * w.due,
      text: dueInDays !== null && due > 0 ? dueText(dueInDays) : null,
    },
    {
      kind: 'priority',
      value: priority,
      contribution: priority * w.priority,
      text: u.priority && priority >= 0.75 ? `priority ${PRIORITY_LABEL[u.priority]}` : null,
    },
    {
      kind: 'scope',
      value: scope,
      contribution: scope * w.scope,
      text: u.openChildren
        ? `${u.openChildren} open child item${u.openChildren === 1 ? '' : 's'}`
        : null,
    },
    {
      kind: 'blocking',
      value: blocking,
      contribution: blocking * w.blocking,
      text: blocking
        ? `blocks ${u.blocks.length === 1 ? `'${ctx.unitTitle(u.blocks[0] ?? '')}'` : `${u.blocks.length} live items`}`
        : null,
    },
  ];
  let I = factors.reduce((n, f) => n + f.contribution, 0);

  // Documents inheritance (pages).
  const inherited = u.documents
    .map((d) => ({ d, i: (ctx.importanceOf(d) ?? 0) * st.documentsInheritance }))
    .sort((a, b) => b.i - a.i || a.d.localeCompare(b.d))[0];
  if (inherited && inherited.i > I) {
    factors.push({
      kind: 'documents',
      value: st.documentsInheritance,
      contribution: inherited.i - I,
      text: `documents '${ctx.unitTitle(inherited.d)}'`,
    });
    I = inherited.i;
  }

  const dueSoon = dueInDays !== null && dueInDays <= st.criticalDueDays;
  const cw = st.classicWeights;
  return {
    I: round(Math.min(1, I)),
    factors: factors.map((f) => ({ ...f, contribution: round(f.contribution) })),
    critical: u.live && (goal === 1 || dueSoon),
    dueInDays,
    classicWeight: cw.base + (goal ? cw.goalLinked : 0) + (dueSoon ? cw.dueSoon : 0),
  };
}

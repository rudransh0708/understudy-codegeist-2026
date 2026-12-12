// The Why lines that explain a drop caused by the backup (live 12 Dec, ORB-1): the engine's
// reasons name who holds the knowledge, but not why F fell. Two causes, said apart:
//   - the pledge: "backup Lena said yes (lowers risk; not knowledge yet)" (D10: weight, never a
//     knower);
//   - real work since the yes: "Lena has started: took ORB-8 Sync queue (11% of the knowledge)".
// Built outside src/engine from the same snapshot and weights the scan scored, so engine-v1's
// numbers and hash are unchanged; only the reason text gains these lines.
import type { TeamReport } from '../engine/analyze';
import { CONSENT_EDGE_TYPES, type Edge, type Snapshot } from '../engine/types';
import { baseWeight, knowledgeOf } from '../engine/knowledge';
import type { Consent } from '../engine/pick';
import { displayNames } from '../engine/reasons';
import { buildScope } from '../engine/scope';
import type { EngineSettings } from '../engine/settings';

const VERB: Partial<Record<Edge['type'], string>> = {
  assigned: 'took',
  created: 'created',
  edited: 'edited',
  owns: 'owns',
  reported: 'reported',
};
const SHOWN = 2;

const isConsent = (t: Edge['type']) => (CONSENT_EDGE_TYPES as readonly string[]).includes(t);

/** Each unit's extra Why lines, keyed by unit id. Empty for units without a yes. */
export function backupNotes(
  s: Snapshot,
  consents: readonly Consent[],
  settings: EngineSettings,
): Map<string, string[]> {
  const scope = buildScope(s);
  const names = displayNames([...scope.pool.values()]);
  const nameOf = (id: string) => names.get(id) ?? id;
  const goalIds = new Set(s.goals.map((g) => g.id));
  const item = new Map(s.workItems.map((w) => [w.id, `${w.key ? `${w.key} ` : ''}${w.title}`]));
  const page = new Map(s.pages.map((p) => [p.id, `the page '${p.title}'`]));
  const ctx = {
    settings,
    referenceDate: s.meta.referenceDate,
    broadcasters: new Set<string>(),
    goalIds,
  };

  const notes = new Map<string, string[]>();
  for (const c of consents) {
    if (c.state !== 'pledged' && c.state !== 'trained') continue;
    const name = nameOf(c.personId);
    const lines = [
      c.state === 'pledged'
        ? `backup ${name} said yes (lowers risk; not knowledge yet)`
        : `backup ${name} finished the handover plan (counts as knowledge)`,
    ];
    const edges = scope.edges.filter((e) => e.unitId === c.unitId);
    // Real work since the yes: knowledge edges only (comments and consent carry no knowledge).
    const since = c.at.slice(0, 10);
    const started = edges.filter(
      (e) =>
        e.personId === c.personId &&
        !isConsent(e.type) &&
        e.type !== 'commented' &&
        e.at.slice(0, 10) >= since,
    );
    const total = knowledgeOf(c.unitId, edges, ctx).total;
    if (started.length && total > 0) {
      const share = knowledgeOf(c.unitId, started, ctx).total / total;
      const done = describe(started, settings, goalIds, (id) => item.get(id) ?? page.get(id));
      if (done) lines.push(`${name} has started: ${done} (${pctOf(share)} of the knowledge)`);
    }
    notes.set(c.unitId, [...(notes.get(c.unitId) ?? []), ...lines]);
  }
  return notes;
}

/** "took ORB-8 Sync queue", heaviest first; one verb per target, at most two targets named. */
function describe(
  edges: readonly Edge[],
  settings: EngineSettings,
  goalIds: Set<string>,
  label: (id: string) => string | undefined,
): string {
  const best = new Map<string, { verb: string; w: number }>();
  for (const e of edges) {
    const verb = VERB[e.type];
    const what = label(e.targetId);
    if (!verb || !what) continue;
    const w = baseWeight(e, settings, goalIds.has(e.targetId));
    const was = best.get(e.targetId);
    if (!was || w > was.w) best.set(e.targetId, { verb, w });
  }
  const done = [...best]
    .sort((a, b) => b[1].w - a[1].w || a[0].localeCompare(b[0]))
    .map(([id, { verb }]) => `${verb} ${label(id)}`);
  const more = done.length - SHOWN;
  return more > 0 ? `${done.slice(0, SHOWN).join(', ')} and ${more} more` : done.join(' and ');
}

const pctOf = (x: number) => (x > 0 && x < 0.01 ? 'under 1%' : `${Math.round(x * 100)}%`);

/** The notes, placed right after the row's knowledge reason (the first part). */
export function withBackupNotes(
  report: TeamReport,
  s: Snapshot,
  consents: readonly Consent[],
  settings: EngineSettings,
): TeamReport {
  const notes = backupNotes(s, consents, settings);
  if (!notes.size) return report;
  for (const row of report.ranked) {
    const extra = notes.get(row.id);
    if (!extra?.length) continue;
    row.reasons = [...row.reasons.slice(0, 1), ...extra, ...row.reasons.slice(1)];
    row.reason = row.reasons.join(' · ');
  }
  return report;
}

// The consent loop (D10): a backup is asked, then pledges, trains or declines. Stored in SQL
// (D5); this module is the pure part.
//
// - requested: waiting for the candidate's answer; expires after REQUEST_DAYS.
// - pledged:   a consent edge of weight `pledged` (0.5) on the unit: K rises, F falls on the
//              next scan. A pledge alone never makes a knower.
// - trained:   the learn-by-doing plan is done: an edge of weight `trained` (1.0).
// - declined:  the candidate is suppressed for that unit for 30 days (PICK.declineDays).
import type { Consent, ConsentState } from './pick';
import type { Edge, Snapshot } from './types';
import { countSources } from './types';

export const REQUEST_DAYS = 14;

/** Which moves are allowed from each state, and by whom. */
export const TRANSITIONS: Record<ConsentState | 'none', ConsentState[]> = {
  none: ['requested'],
  requested: ['pledged', 'declined'],
  pledged: ['trained', 'declined'],
  trained: [],
  declined: ['requested'],
  expired: ['requested'],
};

/** A request nobody answered becomes `expired` after REQUEST_DAYS. */
export function effectiveState(c: Consent | undefined, now: string): ConsentState | null {
  if (!c) return null;
  if (c.state === 'requested' && Date.parse(now) - Date.parse(c.at) >= REQUEST_DAYS * 86_400_000)
    return 'expired';
  return c.state;
}

export function canMove(from: ConsentState | null, to: ConsentState): boolean {
  return TRANSITIONS[from ?? 'none'].includes(to);
}

/** Consent edges for the scan: one per pledged or trained backup, dated when it happened. */
export function consentEdges(consents: readonly Consent[]): Edge[] {
  return consents.flatMap((c): Edge[] =>
    c.state === 'pledged' || c.state === 'trained'
      ? [
          {
            type: c.state,
            personId: c.personId,
            targetId: c.unitId,
            at: c.at.slice(0, 10),
            source: 'consent',
          },
        ]
      : [],
  );
}

/** The snapshot with consent edges added; source counts include them under `consent`. */
export function withConsent(s: Snapshot, consents: readonly Consent[]): Snapshot {
  const added = consentEdges(consents);
  if (!added.length) return s;
  const edges = [...s.edges, ...added];
  return { ...s, edges, meta: { ...s.meta, sourceCounts: countSources(edges) } };
}

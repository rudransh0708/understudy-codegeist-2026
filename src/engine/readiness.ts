// What a scan's data can and can't support, said plainly (Step 5 Part A.4): any site, not only
// Northwind. Judges install Understudy on their own sites, often nearly empty, so the app must
// show honest results, no fake precision, and say what it needs to do better.
import type { Scope } from './scope';
import type { Snapshot } from './types';

export type ReadinessLevel = 'empty' | 'small' | 'ok';

export interface Readiness {
  level: ReadinessLevel;
  /** Humans in the team (bots and apps excluded). */
  people: number;
  /** Live work items, epics and pages that can be scored. */
  liveItems: number;
  /** Team-wide numbers ("one absence stalls work", the truck factor) need ≥ 3 people. */
  hideTeamFactors: boolean;
  /** No Atlassian team is linked to the space: the team is the people working in it. */
  approximatedTeam: boolean;
  /** A Confluence space is linked to the team, so linked docs can be read. */
  hasDocs: boolean;
  /** One line each, shown above the results. */
  notes: string[];
}

/** Fewer people than this and team-wide absence numbers mean nothing. */
export const MIN_TEAM_PEOPLE = 3;
/** Fewer live items than this and the ranking is shown with a "small" note. */
export const MIN_LIVE_ITEMS = 5;

export function readinessOf(snapshot: Snapshot, scope: Scope, liveItems: number): Readiness {
  const people = scope.members.length;
  const space = snapshot.spaces.find(
    (s) => scope.team.spaceIds.includes(s.id) && s.product === 'jira',
  );
  const where = space?.key ?? 'this space';
  const approximatedTeam = scope.team.id.startsWith('rest:space:');
  const hasDocs = snapshot.spaces.some(
    (s) => s.product === 'confluence' && scope.team.spaceIds.includes(s.id),
  );
  const hideTeamFactors = people < MIN_TEAM_PEOPLE;
  const level: ReadinessLevel =
    liveItems === 0 ? 'empty' : hideTeamFactors || liveItems < MIN_LIVE_ITEMS ? 'small' : 'ok';
  const notes: string[] = [];
  if (level === 'empty')
    notes.push(
      `Nothing to score in ${where} yet. Understudy needs live work: epics or work items that people create, are assigned, edit or comment on. Linked Confluence pages help. Meanwhile, the Northwind sample shows what you'll get.`,
    );
  if (level !== 'empty' && hideTeamFactors)
    notes.push(
      `Small team (${people} ${people === 1 ? 'person' : 'people'}): each item's fragility is shown, but "one absence stalls work" and the truck factor need at least ${MIN_TEAM_PEOPLE} people, so they're hidden.`,
    );
  if (level !== 'empty' && liveItems < MIN_LIVE_ITEMS)
    notes.push(
      `Only ${liveItems} live ${liveItems === 1 ? 'item' : 'items'}: the ranking is real, and gets more useful as work and history grow.`,
    );
  if (approximatedTeam)
    notes.push(
      `No Atlassian team is linked to ${where}, so "same team" means the people working in ${where}. Link a team to the space for better backup picks.`,
    );
  if (!hasDocs && level !== 'empty')
    notes.push(
      'No Confluence space is linked to this team: linked docs are skipped, and briefs cite Jira comments only.',
    );
  return { level, people, liveItems, hideTeamFactors, approximatedTeam, hasDocs, notes };
}

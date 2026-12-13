// D13: once anyone has scanned a project, everyone who opens it sees that scan, filtered to
// what they can open. The scan ran as its author (D1), so it can hold items and pages another
// viewer has no access to. Before showing it, we ask Jira and Confluence, as the viewer, which
// of the scan's items and pages they can see. Anything hidden is removed: its row, its title
// and key wherever they appear (reasons, sentences, a person's linked work, the simulator).
// Visible rows keep their numbers; a row that leans on hidden work says "based on work you
// can't open". The answer is cached per viewer and scan for 10 minutes (rate limits).
import { historyLast } from './plan-order';
import type { TeamReport } from '../engine/analyze';
import type { Snapshot } from '../engine/types';
import type { KeyValue } from './service';

/**
 * As the viewer. Jira: the ids of every issue in a project they can browse (empty if they can't
 * see the project). Confluence: which of these page ids they can view. Both throw on a rate
 * limit or outage, so a failed check never unlocks anything and is never cached.
 */
export interface VisibilityPort {
  issueIdsInProject(projectId: string): Promise<Set<string>>;
  visiblePages(ids: readonly string[]): Promise<Set<string>>;
}

export interface HiddenThing {
  id: string;
  title: string;
  key: string | null;
}

export interface Visibility {
  hidden: HiddenThing[];
}

export const VISIBILITY_TTL_MS = 10 * 60_000;
const cacheKey = (viewer: string, scanId: string) => `vis:${viewer}:${scanId}`;

/** What `viewer` can't open among the scan's work items and pages (cached 10 min). */
export async function visibilityFor(
  viewer: string,
  scanId: string,
  snapshot: Pick<Snapshot, 'workItems' | 'pages'>,
  port: VisibilityPort,
  kv: KeyValue,
  now: Date,
): Promise<Visibility> {
  const cached = await kv.get<{ at: string; hidden: HiddenThing[] }>(cacheKey(viewer, scanId));
  if (cached && now.getTime() - Date.parse(cached.at) < VISIBILITY_TTL_MS)
    return { hidden: cached.hidden };
  // One bounded search per project (an `id in (…)` clause fails outright on an invisible id).
  const projects = [...new Set(snapshot.workItems.map((w) => w.spaceId))].sort();
  const okItems = new Set<string>();
  for (const p of projects) for (const id of await port.issueIdsInProject(p)) okItems.add(id);
  const pages = snapshot.pages.map((p) => p.id);
  const okPages = pages.length ? await port.visiblePages(pages) : new Set<string>();
  const hidden: HiddenThing[] = [
    ...snapshot.workItems
      .filter((w) => !okItems.has(w.id))
      .map((w) => ({ id: w.id, title: w.title, key: w.key })),
    ...snapshot.pages
      .filter((p) => !okPages.has(p.id))
      .map((p) => ({ id: p.id, title: p.title, key: null })),
  ];
  await kv.set(cacheKey(viewer, scanId), { at: now.toISOString(), hidden });
  return { hidden };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const HIDDEN_TEXT = 'an item you can’t open';

/** Replaces hidden titles and keys in any string, longest first. */
export function scrubber(hidden: readonly HiddenThing[]): (s: string) => string {
  const titles = [...new Set(hidden.map((h) => h.title).filter((t) => t.trim().length >= 3))]
    .sort((a, b) => b.length - a.length)
    .map((t) => new RegExp(`['‘“"]?${escape(t)}['’”"]?`, 'g'));
  const keys = hidden
    .map((h) => h.key)
    .filter((k): k is string => !!k)
    .map((k) => new RegExp(`\\b${escape(k)}\\b`, 'g'));
  if (!titles.length && !keys.length) return (s) => s;
  return (s) => [...titles, ...keys].reduce((acc, re) => acc.replace(re, HIDDEN_TEXT), s);
}

/**
 * Plan steps as a viewer may see them: a hidden doc in a list of things to read is cut from
 * the list; a step that is still about something hidden ("Read <page>") is dropped, never
 * shown as "Read an item you can’t open", which only hints that it exists (11 Dec, ORB-2).
 * Superseded docs are then read last, "(history only)" (plan-order.ts).
 */
export function scrubSteps(steps: readonly string[], scrub: (s: string) => string): string[] {
  const inList = new RegExp(`(?:,\\s*| and )${HIDDEN_TEXT}`, 'g');
  return historyLast(
    steps
      .map((step) => scrub(step).replace(inList, ''))
      .filter((step) => !step.includes(HIDDEN_TEXT)),
  );
}

/** Fields holding plan steps: a whole step goes, rather than a placeholder in it. */
const STEP_FIELDS = new Set(['plan', 'steps']);
const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Every string in a JSON value, scrubbed (ids are left alone: they reveal no content). */
export function scrubDeep<T>(value: T, scrub: (s: string) => string, skip = ID_FIELDS): T {
  const walk = (v: unknown, field?: string): unknown => {
    if (typeof v === 'string') return field && skip.has(field) ? v : scrub(v);
    if (field && STEP_FIELDS.has(field) && isStrings(v)) return scrubSteps(v, scrub);
    if (Array.isArray(v)) return v.map((x) => walk(x, field));
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return walk(value) as T;
}

const ID_FIELDS = new Set(['id', 'unitId', 'personId', 'scanId', 'accountId', 'teamId']);

/** On a visible row that leans on hidden work: never how much (D13). */
const BASED_ON = 'based on work you can’t open';

/**
 * The report as `hidden` leaves it: hidden rows and docs removed, hidden titles and keys
 * scrubbed everywhere, and a note on visible rows (and their picks) that lean on hidden work.
 */
export function redactReport(
  report: TeamReport,
  snapshot: Pick<Snapshot, 'workItems' | 'pages'>,
  hidden: readonly HiddenThing[],
): { report: TeamReport; hiddenItems: number } {
  if (!hidden.length) return { report, hiddenItems: 0 };
  const gone = new Set(hidden.map((h) => h.id));
  const hiddenTitles = new Set(hidden.map((h) => h.title));
  // A row's own work: the unit, its children, and the pages that document any of them.
  const children = new Map<string, string[]>();
  for (const w of snapshot.workItems)
    if (w.parentId) children.set(w.parentId, [...(children.get(w.parentId) ?? []), w.id]);
  const leansOn = (unitId: string) => {
    const own = new Set([unitId, ...(children.get(unitId) ?? [])]);
    const deps = [
      ...(children.get(unitId) ?? []),
      ...snapshot.pages.filter((p) => p.documents.some((d) => own.has(d))).map((p) => p.id),
      ...snapshot.workItems
        .filter((w) => own.has(w.id))
        .flatMap((w) => w.links.map((l) => l.targetId)),
    ];
    return new Set(deps.filter((id) => gone.has(id))).size;
  };
  let removed = 0;
  // A hidden row goes; a page documenting it that the viewer can open stays, as its own row.
  const ranked = report.ranked
    .flatMap((r) => {
      if (!gone.has(r.id)) return [r];
      removed += 1 + r.docs.filter((d) => gone.has(d.id)).length;
      return r.docs.filter((d) => !gone.has(d.id)).map((d) => ({ ...d, docs: [] }));
    })
    .sort((a, b) => b.F - a.F || a.rank - b.rank)
    .map((r) => {
      const docs = r.docs.filter((d) => !gone.has(d.id));
      removed += r.docs.length - docs.length;
      const n = leansOn(r.id);
      const pick = r.pick && {
        ...r.pick,
        candidates: r.pick.candidates.map((c) => {
          const linked = c.linkedItems.filter((t) => !hiddenTitles.has(t));
          const lost = c.linkedItems.length - linked.length;
          return lost
            ? {
                ...c,
                linkedItems: linked,
                reasons: [...c.reasons, BASED_ON],
                reason: `${c.reason} · ${BASED_ON}`,
              }
            : { ...c, linkedItems: linked };
        }),
      };
      return {
        ...r,
        docs,
        ...(pick && { pick }),
        ...(n && { reasons: [...r.reasons, BASED_ON], reason: `${r.reason} · ${BASED_ON}` }),
      };
    })
    .map((r, i) => ({ ...r, rank: i + 1 }));
  // Scrub hidden titles everywhere, then give visible rows back their own titles: the viewer
  // can open them ("Ledger reconciliation runbook" names a hidden epic but is itself visible).
  const own = (r: (typeof ranked)[number]) => ({ title: r.title, key: r.key });
  const titles = new Map(
    ranked.flatMap((r) => [[r.id, own(r)], ...r.docs.map((d) => [d.id, own(d)] as const)]),
  );
  const scrubbed = scrubDeep({ ...report, ranked }, scrubber(hidden));
  const restore = <T extends { id: string; title: string; key: string | null }>(r: T): T => ({
    ...r,
    ...titles.get(r.id),
  });
  return {
    report: {
      ...scrubbed,
      ranked: scrubbed.ranked.map((r) => ({ ...restore(r), docs: r.docs.map(restore) })),
    },
    hiddenItems: removed,
  };
}

/** The snapshot without what the viewer can't open: briefs are built from this (D13). */
export function withoutHidden(snapshot: Snapshot, hidden: readonly HiddenThing[]): Snapshot {
  if (!hidden.length) return snapshot;
  const gone = new Set(hidden.map((h) => h.id));
  return {
    ...snapshot,
    workItems: snapshot.workItems.filter((w) => !gone.has(w.id)),
    pages: snapshot.pages
      .filter((p) => !gone.has(p.id))
      .map((p) => ({ ...p, documents: p.documents.filter((d) => !gone.has(d)) })),
    comments: snapshot.comments.filter((c) => !gone.has(c.targetId)),
    edges: snapshot.edges.filter((e) => !gone.has(e.targetId)),
  };
}

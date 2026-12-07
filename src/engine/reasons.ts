// Plain-language reasons, built only from the numbers that produced the score: who holds the
// knowledge (from the contributions), then the importance factors in order of how much they
// added to I. Never generic text: a factor that contributed nothing is not mentioned.
import type { Importance } from './importance';
import { ageDays, type Knowledge } from './knowledge';
import type { EngineSettings } from './settings';

export interface ReasonContext {
  settings: EngineSettings;
  referenceDate: string;
  /** Display name for a person (first name when it is unambiguous). */
  nameOf: (personId: string) => string;
  broadcasters: ReadonlySet<string>;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export const list = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

export function knowledgeReason(k: Knowledge, ctx: ReasonContext): string {
  const { settings, referenceDate, nameOf } = ctx;
  if (!k.contributions.length) return 'No recorded activity from anyone in the team';
  const knowers = k.contributions.filter((c) => k.knowerIds.includes(c.personId));
  const doers = k.contributions.filter((c) => !c.commentOnly && !c.pledgeOnly);
  if (!knowers.length)
    return 'Nobody holds a knower’s share: only comments or scattered small edits';

  if (knowers.length === 1) {
    const [only] = knowers;
    if (!only) return '';
    const name = nameOf(only.personId);
    const recent = ageDays(only.lastAt, referenceDate) <= settings.tauDays;
    // "Only X has worked on this" is true only if nobody else did more than comment.
    if (doers.length === 1)
      return recent
        ? `Only ${name} has worked on this in the last ${settings.tauDays} days`
        : `Only ${name} has worked on this`;
    return `${name} holds ${pct(only.share)} of the knowledge; others only made small contributions`;
  }
  return `Shared by ${list(knowers.map((c) => `${nameOf(c.personId)} (${pct(c.share)})`))}`;
}

/**
 * Comment-only people, named as context: comments never count as knowledge. Broadcasters get
 * their own note, so the reader knows why the same name is on most items.
 */
export function commentersNote(k: Knowledge, ctx: ReasonContext): string | null {
  const commenters = k.contributions.filter(
    (c) => c.commentOnly && !k.knowerIds.includes(c.personId),
  );
  const plain = commenters.filter((c) => !ctx.broadcasters.has(c.personId));
  const loud = commenters.filter((c) => ctx.broadcasters.has(c.personId));
  const notes = [
    plain.length ? `${list(plain.map((c) => ctx.nameOf(c.personId)))} only commented` : '',
    loud.length
      ? `${list(loud.map((c) => ctx.nameOf(c.personId)))} only commented, as on most of the team’s work`
      : '',
  ].filter(Boolean);
  return notes.length ? notes.join(' · ') : null;
}

export interface Reasons {
  /** Ordered parts: knowledge first, then importance factors, then the commenters note. */
  parts: string[];
  /** The parts joined with " · ". */
  text: string;
}

export function buildReasons(k: Knowledge, imp: Importance, ctx: ReasonContext): Reasons {
  const factors = imp.factors
    .filter((f) => f.text && f.contribution > 0)
    .sort((a, b) => b.contribution - a.contribution || a.kind.localeCompare(b.kind))
    .map((f) => f.text as string);
  const note = commentersNote(k, ctx);
  const parts = [knowledgeReason(k, ctx), ...factors, ...(note ? [note] : [])].filter(Boolean);
  return { parts, text: parts.join(' · ') };
}

/**
 * First names where unambiguous among `people`, else full names. Deterministic, so a reason
 * reads the same on every scan.
 */
export function displayNames(people: readonly { id: string; name: string }[]): Map<string, string> {
  const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;
  const counts = new Map<string, number>();
  for (const p of people) counts.set(first(p.name), (counts.get(first(p.name)) ?? 0) + 1);
  return new Map(
    people.map((p) => [p.id, counts.get(first(p.name)) === 1 ? first(p.name) : p.name]),
  );
}

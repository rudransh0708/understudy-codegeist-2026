// DRAFT: the grounded handover brief (D8). Pure, with the model behind a port so CI replays
// recorded outputs and never calls the live LLM.
//
// 1. Retrieve: the item, its child items and every comment on them (the scan's graph data, plus
//    the description from Jira REST). Linked Confluence pages arrive with the Step 4 scopes;
//    until then the input says so, and the brief's `notIncluded` states it whatever the model
//    writes.
// 2. Generate: one forced tool call (`submit_brief`) with a strict schema. The request schema
//    has no response_format, so the schema is enforced as a tool call
//    (https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/).
// 3. Verify: every decision must cite a source that (a) exists, (b) shares ≥ 30% of the
//    decision's content terms, (c) contains every number the decision states, and (d) was
//    written by, or names, any team member the decision names. Failing decisions are dropped
//    and logged. A bad shape, or every decision failing, earns one retry with the errors.
//    A decision may cite up to 3 consecutive comments on one item (a proposal and the reply
//    agreeing to it, D20): the rules then run on their text together.
import { createHash } from 'node:crypto';

export interface BriefInput {
  item: { key: string; title: string; status: string; due: string | null; description: string };
  children: { key: string; title: string; status: string; assignee: string | null }[];
  comments: { id: string; itemKey: string; author: string; text: string }[];
  /** Linked Confluence pages, as citable blocks with ids "<pageId>#<n>". */
  pages: {
    id: string;
    title: string;
    /** Who created or edited the page (rule d); absent in recordings made before 11 Dec. */
    authors?: string[];
    blocks: { id: string; text: string }[];
  }[];
  /** Material the brief could not read, stated in the input (e.g. a page it had no access to). */
  missing: string[];
  /**
   * Everyone in the scan (people, never bots), for rule (d) only: never sent to the model and
   * not part of the sources hash, so a decision can't name a teammate who appears nowhere else.
   */
  team?: string[];
}

export interface Brief {
  summary: string;
  decisions: Decision[];
  openQuestions: string[];
  risks: string[];
  /** What the brief could not see, stated by the app from retrieval, never left to the model. */
  notIncluded: string[];
}

/**
 * Every citable source: comments by id, page blocks by "<pageId>#<n>". The model may also
 * write "page 123#3" or "comment 84902"; the prefix is dropped. A decision's `commentId`
 * field holds either kind (its name predates page sources; recordings depend on it).
 */
export interface Source {
  kind: 'comment' | 'page';
  text: string;
  /** The comment's author, or the page's creator and editors. */
  authors: string[];
  /** Where it sits: the item a comment is on, or the page a section is in (D20 runs). */
  thread: string;
  /** Its place in that thread, in input order. */
  pos: number;
  /**
   * A page section only: numbers its page vouches for outside the section (D25): those in the
   * page title ("Retry policy v2") and in dates anywhere on the page ("1 Dec 2026").
   */
  pageNumbers?: string[];
}

/**
 * A decision and its sources. `commentId` is the first (or only) one, as recordings before
 * 11 Dec have it; `commentIds` lists all of them when a decision cites more than one (D20).
 */
export interface Decision {
  text: string;
  commentId: string;
  commentIds?: string[];
}

/** The most sources one decision may cite together (D20). */
export const MAX_CITED = 3;

export function sourcesOf(input: BriefInput): Map<string, Source> {
  const out = new Map<string, Source>();
  const next = new Map<string, number>();
  const place = (thread: string) => {
    const pos = next.get(thread) ?? 0;
    next.set(thread, pos + 1);
    return { thread, pos };
  };
  for (const c of input.comments)
    out.set(c.id, {
      kind: 'comment',
      text: c.text,
      authors: [c.author],
      ...place(`comment:${c.itemKey}`),
    });
  for (const p of input.pages) {
    const pageNumbers = pageNumbersOf(p.title, p.blocks);
    for (const b of p.blocks)
      out.set(b.id, {
        kind: 'page',
        text: b.text,
        authors: p.authors ?? [],
        ...place(`page:${p.id}`),
        pageNumbers,
      });
  }
  return out;
}

/** The ids a decision cites: `commentIds` when given (with `commentId` first), deduplicated. */
export function citedIds(d: { commentId?: unknown; commentIds?: unknown }): string[] {
  const raw = [
    ...(typeof d.commentId === 'string' ? [d.commentId] : []),
    ...(Array.isArray(d.commentIds) ? d.commentIds.filter((x) => typeof x === 'string') : []),
  ];
  return [...new Set(raw.map(sourceId).filter(Boolean))];
}

/**
 * Several cited sources read as one only when they are a run: the same item's comments (or the
 * same page's sections), next to each other in order. Null when they are; else why not.
 */
export function notARun(cited: readonly Source[]): string | null {
  if (cited.length < 2) return null;
  if (new Set(cited.map((c) => c.thread)).size > 1)
    return 'cites sources on different items or pages';
  const pos = cited.map((c) => c.pos).sort((a, b) => a - b);
  return pos.every((p, i) => i === 0 || p === (pos[i - 1] as number) + 1)
    ? null
    : 'cites sources that are not next to each other';
}

export const sourceId = (raw: string) => raw.trim().replace(/^(?:comment|page)\s+/i, '');

export interface Dropped {
  text: string;
  commentId: string;
  commentIds?: string[];
  why: string;
}

export const MIN_OVERLAP = 0.3;

export const BRIEF_TOOL = {
  type: 'function' as const,
  function: {
    name: 'submit_brief',
    description: 'Submit the handover brief for the work item.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['summary', 'decisions', 'openQuestions', 'risks'],
      properties: {
        summary: {
          type: 'string',
          description: 'Two to four sentences: what the item is and where it stands.',
        },
        decisions: {
          type: 'array',
          description:
            'Decisions made and why, each restating the comment or page section it comes from and citing it. A proposal and the short reply agreeing to it are cited together.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['text', 'commentId'],
            properties: {
              text: { type: 'string' },
              commentId: {
                type: 'string',
                description:
                  'The id of the source it comes from (the first one, if it comes from several), as written in the input: a comment id, or a page section such as 123#3.',
              },
              commentIds: {
                type: 'array',
                minItems: 1,
                maxItems: MAX_CITED,
                items: { type: 'string' },
                description:
                  'Only when the decision comes from several consecutive comments on the same item (for example a question and the reply agreeing to it): all of their ids, in order, the first equal to commentId.',
              },
            },
          },
        },
        openQuestions: { type: 'array', items: { type: 'string' } },
        risks: { type: 'array', items: { type: 'string' } },
      },
    },
  },
};

const SYSTEM =
  'You write handover briefs for a teammate who will cover this work. Use only the input. ' +
  'Write in neutral third person. Never refer to yourself or to what you have or have not seen. ' +
  'If material is listed as not included, say so plainly (for example, "The linked design page ' +
  'is not included."). Each decision states what was decided and why, in the words of the ' +
  'comment or page section it comes from, and cites that source by its id exactly as ' +
  'written: [comment <id>] or [page <id>]. When a decision is a proposal in one comment and a ' +
  'short agreement in the reply right after it ("Agreed", "Yes"), cite both comments together ' +
  'in commentIds, never the reply alone. Decisions recorded on a linked page (limits, caps, ' +
  'schedules) belong in the decisions too. If there are no decisions, return an empty list. Do ' +
  'not invent ids. Risks are concrete ways the work could slip or break while its owner is ' +
  'away. Respond only by calling submit_brief.';

export function briefMessages(input: BriefInput) {
  const { item } = input;
  const children = input.children
    .map((c) => `- ${c.key} ${c.title} (${c.status}${c.assignee ? `, ${c.assignee}` : ''})`)
    .join('\n');
  const comments = input.comments
    .map((c) => `[comment ${c.id}] on ${c.itemKey} by ${c.author}: ${c.text.trim()}`)
    .join('\n');
  const pages = input.pages
    .map((p) => p.blocks.map((b) => `[page ${b.id}] in '${p.title}': ${b.text}`).join('\n'))
    .join('\n');
  const user = [
    `Work item ${item.key}: ${item.title} (${item.status}${item.due ? `, due ${item.due}` : ''})`,
    '',
    `Description:\n${item.description.trim() || '(none)'}`,
    '',
    `Child items:\n${children || '(none)'}`,
    '',
    `Comments:\n${comments || '(none)'}`,
    ...(pages ? ['', `Linked pages:\n${pages}`] : []),
    ...(input.missing.length ? ['', `Not included: ${input.missing.join('; ')}`] : []),
  ].join('\n');
  return [
    { role: 'system' as const, content: SYSTEM },
    { role: 'user' as const, content: user },
  ];
}

/** Hash of everything the brief is built from: a new brief only when it changes. */
export function sourcesHash(input: BriefInput): string {
  // Only what the model reads: the checker's names (team, page authors) don't redraft a brief.
  const seen = {
    ...input,
    team: undefined,
    pages: input.pages.map((p) => ({ id: p.id, title: p.title, blocks: p.blocks })),
  };
  return createHash('sha256').update(JSON.stringify(seen)).digest('hex').slice(0, 32);
}

/**
 * The citation check's version (D22): bump it whenever verifyBrief or what it uses changes
 * (overlap, contentTerms, numbers, people, the D19/D20 rules). A stored brief judged by an older
 * check is never served as "reused"; it is re-checked against its sources first.
 * tests/brief-cache.test.ts fails if the checker's code changes without a bump.
 */
export const CITATION_CHECK_VERSION = '2026-12-13.page-title-dates';

/** The prompt and tool schema the model sees, hashed: any change means a fresh draft (D22). */
export const PROMPT_VERSION = createHash('sha256')
  .update(SYSTEM + JSON.stringify(BRIEF_TOOL))
  .digest('hex')
  .slice(0, 12);

/**
 * The cache key of a brief: its sources (as the viewer can open them, D13) plus the prompt and
 * citation-check versions, so a deploy that changes either never serves an old brief (live
 * 12 Dec: ORB-2 "reused" a brief the old check had judged).
 */
export function briefKey(sources: string): string {
  return createHash('sha256')
    .update(`${sources}|${PROMPT_VERSION}|${CITATION_CHECK_VERSION}`)
    .digest('hex')
    .slice(0, 32);
}

const STOP = new Set(
  (
    'a an and are as at be been but by can do does for from had has have if in into is it its ' +
    'may must no not of on or our should so than that the their them then there these they this ' +
    'to too was we were what when which while who will with would you your also only just all ' +
    'any each more most other some such very over under about after before because decided ' +
    'decision agreed team'
  ).split(' '),
);

/**
 * Words that say who decided, not what (D20, live 12 Dec): "Omar proposed this and Ali agreed"
 * added terms no source can share, and a true decision fell to 29%.
 */
const ATTRIBUTION = new Set(
  (
    'proposed propose proposes proposal suggested suggest suggests agree agrees confirmed ' +
    'confirm confirms said say says replied reply noted mentioned approved accepted raised'
  ).split(' '),
);

/**
 * Lower-case content words: stop-words, attribution verbs, issue keys and short tokens removed,
 * a trailing plural "s" cut. `names` (people's names, any case) are removed too.
 */
export function contentTerms(text: string, names: readonly string[] = []): Set<string> {
  const person = new Set(names.flatMap((n) => n.toLowerCase().split(/[^a-z0-9]+/)));
  return new Set(
    text
      .replace(/\b[A-Z][A-Z0-9]+-\d+\b/g, ' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w) && !ATTRIBUTION.has(w) && !person.has(w))
      .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)),
  );
}

/**
 * Share of the decision's content terms that also appear in the cited source. Who said it
 * (names, attribution verbs) and where (issue keys) are not content: rule (d) checks people.
 */
export function overlap(decision: string, comment: string, people: readonly string[] = []): number {
  const d = contentTerms(decision, people);
  if (!d.size) return 0;
  const c = contentTerms(comment, people);
  return [...d].filter((t) => c.has(t)).length / d.size;
}

/**
 * Rule (c): the numbers a decision states (4, 72, 9%, 1.5), except inside issue keys (PAY-12)
 * and citation ids (123#3). Each must appear in the cited source.
 */
export function numbersOf(text: string): string[] {
  const bare = text.replace(/\b[A-Z][A-Z0-9]+-\d+\b/g, ' ').replace(/\b\d+#\d+\b/g, ' ');
  return [...new Set((bare.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '')))];
}

export function missingNumbers(
  claim: string,
  source: string,
  alsoAllowed: readonly string[] = [],
): string[] {
  const have = new Set([...numbersOf(source), ...alsoAllowed]);
  return numbersOf(claim).filter((n) => !have.has(n));
}

const MONTH =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
/** "1 Dec 2026", "Dec 1, 2026", "December 2026", "2026-12-01". */
const DATE = new RegExp(
  `\\b(?:\\d{1,2}\\s+${MONTH},?\\s+\\d{4}|${MONTH}\\s+\\d{1,2},?\\s+\\d{4}|${MONTH}\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})\\b`,
  'gi',
);

/**
 * Rule (c), D25: a page's title and its dates belong to the whole page. A decision citing one
 * section may state "v2" (the title) or "1 Dec 2026" (the status line). Every other number
 * must be in the cited section itself, so a page's other figures can't back a claim.
 */
export function pageNumbersOf(title: string, blocks: readonly { text: string }[]): string[] {
  const dates = blocks.flatMap((b) => b.text.match(DATE) ?? []);
  return [...new Set([...numbersOf(title), ...dates.flatMap(numbersOf)])];
}

/** Everyone the brief's input knows by name: comment authors, page authors, assignees. */
export function peopleOf(input: BriefInput): string[] {
  return [
    ...new Set(
      [
        ...input.comments.map((c) => c.author),
        ...input.pages.flatMap((p) => p.authors ?? []),
        ...input.children.map((c) => c.assignee ?? ''),
        ...(input.team ?? []),
      ].filter((n) => n && n !== 'someone'),
    ),
  ];
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? '';
const namesIn = (text: string, people: readonly string[]) =>
  people.filter((p) => {
    const f = firstName(p);
    return (
      f.length > 1 && new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text)
    );
  });

/**
 * Rule (d): a decision that names a team member ("Sam decided…") must cite a source that person
 * wrote or that names them, so a decision is never put in the wrong person's mouth.
 */
export function wrongPeople(claim: string, source: Source, people: readonly string[]): string[] {
  const named = namesIn(claim, people);
  const authors = new Set(source.authors.map(firstName));
  const inText = new Set(namesIn(source.text, people));
  return named.filter((p) => !authors.has(firstName(p)) && !inText.has(p)).map(firstName);
}

const isStrings = (x: unknown) => Array.isArray(x) && x.every((s) => typeof s === 'string');

export type Verified =
  | { ok: true; brief: Brief; dropped: Dropped[]; citations: number }
  | { ok: false; errors: string[]; dropped: Dropped[]; citations: number };

/** Shape first, then each citation: exists, ≥ 30% overlap, its numbers, its people. */
export function verifyBrief(value: unknown, input: BriefInput): Verified {
  const v = value as Partial<Brief> | undefined;
  const errors: string[] = [];
  if (!v || typeof v !== 'object')
    return { ok: false, errors: ['no tool-call arguments'], dropped: [], citations: 0 };
  if (typeof v.summary !== 'string' || !v.summary.trim())
    errors.push('summary must be a non-empty string');
  if (!Array.isArray(v.decisions)) errors.push('decisions must be an array');
  if (!isStrings(v.openQuestions)) errors.push('openQuestions must be an array of strings');
  if (!isStrings(v.risks)) errors.push('risks must be an array of strings');
  const extra = Object.keys(v).filter(
    (k) => !['summary', 'decisions', 'openQuestions', 'risks'].includes(k),
  );
  if (extra.length) errors.push(`unexpected fields: ${extra.join(', ')}`);
  if (errors.length) return { ok: false, errors, dropped: [], citations: 0 };

  const sources = sourcesOf(input);
  const people = peopleOf(input);
  const kept: Decision[] = [];
  const dropped: Dropped[] = [];
  const labelOf = (id: string) =>
    `${sources.get(id)?.kind ?? (id.includes('#') ? 'page' : 'comment')} ${id}`;
  for (const d of (v.decisions ?? []) as Partial<Decision>[]) {
    const text = typeof d?.text === 'string' ? d.text.trim() : '';
    const ids = d && typeof d === 'object' ? citedIds(d) : [];
    const found = ids.map((id) => sources.get(id));
    const absent = ids.filter((_, i) => !found[i]);
    const cited = found.filter((s): s is Source => !!s);
    // Several sources are checked as one: their text, and everyone who wrote them (D20).
    const union: Source | undefined = cited[0] && {
      ...cited[0],
      text: cited.map((c) => c.text).join('\n'),
      authors: [...new Set(cited.flatMap((c) => c.authors))],
      pageNumbers: [...new Set(cited.flatMap((c) => c.pageNumbers ?? []))],
    };
    const label = ids.length ? ids.map(labelOf).join(' + ') : 'comment (none)';
    const share = union ? overlap(text, union.text, people) : 0;
    const why = !text
      ? 'empty decision text'
      : !ids.length
        ? 'comment (none) is not in the input'
        : ids.length > MAX_CITED
          ? `cites ${ids.length} sources (at most ${MAX_CITED})`
          : absent.length || !union
            ? `${absent.map(labelOf).join(', ')} ${absent.length > 1 ? 'are' : 'is'} not in the input`
            : notARun(cited)
              ? `${notARun(cited)} (${label})`
              : share < MIN_OVERLAP
                ? `shares ${Math.round(share * 100)}% of its terms with ${label} (needs ${MIN_OVERLAP * 100}%)`
                : missingNumbers(text, union.text, union.pageNumbers).length
                  ? `states ${missingNumbers(text, union.text, union.pageNumbers).join(', ')}, which ${label} does not`
                  : wrongPeople(text, union, people).length
                    ? `names ${wrongPeople(text, union, people).join(', ')}, who neither wrote ${label} nor appears in it`
                    : null;
    const cites = {
      commentId: ids[0] ?? '',
      ...(ids.length > 1 && { commentIds: ids }),
    };
    if (why) dropped.push({ text, ...cites, why });
    else kept.push({ text, ...cites });
  }
  const citations = (v.decisions ?? []).length;
  if (citations && !kept.length)
    return {
      ok: false,
      errors: dropped.map((d) => `decision "${d.text.slice(0, 60)}": ${d.why}`),
      dropped,
      citations,
    };
  return {
    ok: true,
    brief: {
      summary: (v.summary as string).trim(),
      decisions: kept,
      openQuestions: v.openQuestions as string[],
      risks: v.risks as string[],
      notIncluded: input.missing,
    },
    dropped,
    citations,
  };
}

/** The model behind a port: Forge LLM live, recorded outputs in CI. */
export interface BriefModel {
  readonly model: string;
  call(messages: ReturnType<typeof briefMessages>): Promise<{
    /** The submit_brief arguments, parsed or as a JSON string. */
    arguments: unknown;
    usage: { input_tokens: number; output_tokens: number };
    costUsd: number;
  }>;
}

export interface BriefAttempt {
  attempt: number;
  ok: boolean;
  errors: string[];
  dropped: Dropped[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** The raw submit_brief arguments, kept so a live run can become a CI recording. */
  raw: unknown;
}

export interface BriefResult {
  brief: Brief | null;
  attempts: BriefAttempt[];
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  model: string;
  hash: string;
}

/**
 * The drops to show with a brief: once each (the retry often repeats a failing decision), and
 * never one the brief keeps in another attempt (live 12 Dec: quiet hours shown both kept and
 * dropped). "The same decision" = the same text, or ≥ 60% of the same content words.
 */
export function droppedOverall(attempts: readonly BriefAttempt[], brief: Brief | null): Dropped[] {
  const terms = (t: string) => contentTerms(t);
  const same = (a: string, b: string) => {
    if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true;
    const x = terms(a);
    const y = terms(b);
    const shared = [...x].filter((w) => y.has(w)).length;
    return shared / Math.max(1, new Set([...x, ...y]).size) >= 0.6;
  };
  const kept = brief?.decisions.map((d) => d.text) ?? [];
  const out: Dropped[] = [];
  // The latest attempt's reason wins: it is the one the model last saw.
  for (const d of attempts.flatMap((a) => a.dropped).reverse()) {
    if (kept.some((k) => same(k, d.text))) continue;
    if (out.some((o) => same(o.text, d.text))) continue;
    out.push(d);
  }
  return out.reverse();
}

const parse = (args: unknown): unknown => {
  if (typeof args !== 'string') return args;
  try {
    return JSON.parse(args);
  } catch {
    return undefined;
  }
};

/** At most two model calls: the second only with the first one's errors. */
export async function generateBrief(model: BriefModel, input: BriefInput): Promise<BriefResult> {
  const messages = briefMessages(input);
  const attempts: BriefAttempt[] = [];
  let brief: Brief | null = null;
  for (let attempt = 1; attempt <= 2 && !brief; attempt++) {
    const res = await model.call(messages);
    const raw = parse(res.arguments);
    const v = verifyBrief(raw, input);
    attempts.push({
      attempt,
      ok: v.ok,
      errors: v.ok ? [] : v.errors,
      dropped: v.dropped,
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
      costUsd: res.costUsd,
      raw,
    });
    if (v.ok) brief = v.brief;
    else
      messages.push({
        role: 'user' as const,
        content: `Your submit_brief call failed validation: ${v.errors.join('; ')}. Call submit_brief again with valid arguments, citing only comment ids from the input whose words support each decision.`,
      });
  }
  const sum = (k: 'costUsd' | 'inputTokens' | 'outputTokens') =>
    attempts.reduce((n, a) => n + a[k], 0);
  return {
    brief,
    attempts,
    costUsd: Math.round(sum('costUsd') * 1e6) / 1e6,
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    model: model.model,
    hash: sourcesHash(input),
  };
}

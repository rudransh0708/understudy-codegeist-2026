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
  decisions: { text: string; commentId: string }[];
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
}

export function sourcesOf(input: BriefInput): Map<string, Source> {
  const out = new Map<string, Source>();
  for (const c of input.comments)
    out.set(c.id, { kind: 'comment', text: c.text, authors: [c.author] });
  for (const p of input.pages)
    for (const b of p.blocks)
      out.set(b.id, { kind: 'page', text: b.text, authors: p.authors ?? [] });
  return out;
}

export const sourceId = (raw: string) => raw.trim().replace(/^(?:comment|page)\s+/i, '');

export interface Dropped {
  text: string;
  commentId: string;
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
            'Decisions made and why, each restating the one comment or page section it comes from and citing it.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['text', 'commentId'],
            properties: {
              text: { type: 'string' },
              commentId: {
                type: 'string',
                description:
                  'The id of the one source it comes from, as written in the input: a comment id, or a page section such as 123#3.',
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
  'comment or page section it comes from, and cites that one source by its id exactly as ' +
  'written: [comment <id>] or [page <id>]. Decisions recorded on a linked page (limits, caps, ' +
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

const STOP = new Set(
  (
    'a an and are as at be been but by can do does for from had has have if in into is it its ' +
    'may must no not of on or our should so than that the their them then there these they this ' +
    'to too was we were what when which while who will with would you your also only just all ' +
    'any each more most other some such very over under about after before because decided ' +
    'decision agreed team'
  ).split(' '),
);

/** Lower-case content words: stop-words and short tokens removed, a trailing plural "s" cut. */
export function contentTerms(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)),
  );
}

/** Share of the decision's content terms that also appear in the cited comment. */
export function overlap(decision: string, comment: string): number {
  const d = contentTerms(decision);
  if (!d.size) return 0;
  const c = contentTerms(comment);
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

export function missingNumbers(claim: string, source: string): string[] {
  const have = new Set(numbersOf(source));
  return numbersOf(claim).filter((n) => !have.has(n));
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
  const kept: { text: string; commentId: string }[] = [];
  const dropped: Dropped[] = [];
  for (const d of v.decisions ?? []) {
    const text = typeof d?.text === 'string' ? d.text.trim() : '';
    const commentId = sourceId(typeof d?.commentId === 'string' ? d.commentId : '');
    const cited = sources.get(commentId);
    const label = `${cited?.kind ?? (commentId.includes('#') ? 'page' : 'comment')} ${commentId || '(none)'}`;
    const why = !text
      ? 'empty decision text'
      : !cited
        ? `${label} is not in the input`
        : overlap(text, cited.text) < MIN_OVERLAP
          ? `shares ${Math.round(overlap(text, cited.text) * 100)}% of its terms with ${label} (needs ${MIN_OVERLAP * 100}%)`
          : missingNumbers(text, cited.text).length
            ? `states ${missingNumbers(text, cited.text).join(', ')}, which ${label} does not`
            : wrongPeople(text, cited, people).length
              ? `names ${wrongPeople(text, cited, people).join(', ')}, who neither wrote ${label} nor appears in it`
              : null;
    if (why) dropped.push({ text, commentId, why });
    else kept.push({ text, commentId });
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

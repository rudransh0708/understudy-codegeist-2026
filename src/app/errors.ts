// One way to say what went wrong, on every surface (project page, issue panel, byline, Rovo, MCP):
// a plain summary and what to do next, with the raw text kept as details for support. No stack
// traces or GraphQL errors in front of people (Step 5 Part A.2).

export interface PlainError {
  summary: string;
  details: string | null;
}

/** Errors the app raises on purpose: their message is already plain words for people. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly details: string | null = null,
  ) {
    super(details ? `${message} Details: ${details}` : message);
  }
}

/** The AI part (Forge LLM) is off or failing: briefs stop, everything else works. */
export const AI_UNAVAILABLE =
  'AI briefs aren’t available on this site right now. Everything else works: you can still ask a backup and create the handover plan, just without the drafted brief.';

/** D16: the site's daily cap on new AI briefs is reached (Forge LLM is billed to the developer). */
export const briefCapReached = (cap: number) =>
  `This site has reached today's limit of ${cap} new AI briefs, so this one wasn't drafted. Briefs already drafted still show, and everything else works. New briefs are available again tomorrow (UTC).`;

/** Live 9 Dec: "Permission checks are temporarily unavailable" from the graph (not a 403). */
export const GRAPH_UNAVAILABLE =
  'Atlassian’s Teamwork Graph is temporarily unavailable. Your last complete scan is shown; we’ll retry automatically.';

const RULES: { test: RegExp; summary: string }[] = [
  {
    test: /rate.?limit|too many requests|\b429\b/i,
    summary: 'Atlassian is rate-limiting us. Wait a minute, then try again.',
  },
  {
    // After rate limits, before the permission rule: "Permission checks are temporarily
    // unavailable" is an outage, not a 403. Also any "<graphOperation> failed: …" text.
    test: /temporarily unavailable|AUTH_TYPE_UNAVAILABLE|^[a-z]\w*(\([^)]*\))? failed: /i,
    summary: GRAPH_UNAVAILABLE,
  },
  {
    test: /\b40[13]\b|not permitted|permission|forbidden|unauthori[sz]ed/i,
    summary:
      'You don’t have access to part of this. Understudy only reads what you can see; ask a Jira or Confluence admin if you need more.',
  },
  {
    test: /\b404\b|not found|does not exist/i,
    summary: 'We couldn’t find that. It may have been deleted, moved or renamed.',
  },
  {
    test: /model .* is not active|forge.?llm|@forge\/llm|llm/i,
    summary: AI_UNAVAILABLE,
  },
  {
    test: /\b50\d\b|temporarily unavailable|timed? ?out|ECONN|socket hang up|network/i,
    summary: 'Atlassian didn’t answer in time. Try again in a minute.',
  },
];

/** Signs of a technical message that people shouldn't have to read. */
const TECHNICAL =
  /TypeError|ReferenceError|SyntaxError|Cannot read|undefined is not|is not a function|graphql|SQL|stack|\bat [\w.]+ \(|request_id|ari:cloud|batch budget exhausted/i;

const GENERIC =
  'Something went wrong on our side. Try again; if it keeps happening, copy the details for your admin.';

/** Forge bridge wraps resolver errors in its own sentence. */
const BRIDGE = /^There was an error invoking the function - /;

export function plainError(err: unknown): PlainError {
  const raw = (err instanceof Error ? err.message : String(err ?? '')).replace(BRIDGE, '').trim();
  // "<plain sentence> Details: <raw>" from UserFacingError.
  const split = raw.split(' Details: ');
  if (split.length > 1)
    return { summary: split[0] ?? raw, details: split.slice(1).join(' Details: ') };
  for (const r of RULES) if (r.test.test(raw)) return { summary: r.summary, details: raw };
  if (!raw || TECHNICAL.test(raw)) return { summary: GENERIC, details: raw || null };
  return { summary: raw, details: null };
}

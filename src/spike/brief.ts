// Handover-brief contract for the Forge LLM spike (S10) and Step 3. Pure and unit-tested.
// The request schema has no response_format, so the schema is enforced as a forced tool call
// (`tool_choice`) and then validated here; one retry carries the validation errors.
// Request/response schema: https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/
import type { ItemComment } from './item';

export interface Brief {
  summary: string;
  decisions: { text: string; commentId: string }[];
  openQuestions: string[];
}

export const BRIEF_TOOL = {
  type: 'function' as const,
  function: {
    name: 'submit_brief',
    description: 'Submit the handover brief for the work item.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['summary', 'decisions', 'openQuestions'],
      properties: {
        summary: {
          type: 'string',
          description: 'Two to four sentences: what the item is and where it stands.',
        },
        decisions: {
          type: 'array',
          description: 'Decisions made and why, each citing the one comment it comes from.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['text', 'commentId'],
            properties: {
              text: { type: 'string' },
              commentId: {
                type: 'string',
                description: 'The id of a comment listed in the input.',
              },
            },
          },
        },
        openQuestions: { type: 'array', items: { type: 'string' } },
      },
    },
  },
};

export function briefMessages(
  item: { key: string; summary: string; description: string },
  comments: readonly ItemComment[],
) {
  const lines = comments.map((c) => `[comment ${c.id}] ${c.text.trim()}`).join('\n');
  return [
    {
      role: 'system' as const,
      content:
        'You write handover briefs for a teammate who will cover this work. Use only the input. ' +
        'Write in neutral third person. Never refer to yourself or to what you have or have not ' +
        'seen; if something the item mentions is missing, say it is not in the input (for ' +
        'example, "The linked design page is not included."). ' +
        'Every decision must cite the id of the comment it comes from, exactly as written in ' +
        '[comment <id>]. If there are no decisions, return an empty list. Do not invent ids. ' +
        'Respond only by calling submit_brief.',
    },
    {
      role: 'user' as const,
      content: `Work item ${item.key}: ${item.summary}\n\nDescription:\n${item.description.trim() || '(none)'}\n\nComments:\n${lines || '(none)'}`,
    },
  ];
}

/** Tool-call arguments arrive as an object per the SDK types; accept a JSON string too. */
export function parseArguments(args: unknown): unknown {
  if (typeof args !== 'string') return args;
  try {
    return JSON.parse(args);
  } catch {
    return undefined;
  }
}

export function validateBrief(
  value: unknown,
  commentIds: ReadonlySet<string>,
): { ok: true; brief: Brief } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const v = value as Partial<Brief> | undefined;
  if (!v || typeof v !== 'object') return { ok: false, errors: ['no tool-call arguments'] };
  if (typeof v.summary !== 'string' || !v.summary.trim())
    errors.push('summary must be a non-empty string');
  if (!Array.isArray(v.decisions)) errors.push('decisions must be an array');
  else
    v.decisions.forEach((d, i) => {
      if (!d || typeof d.text !== 'string' || !d.text.trim())
        errors.push(`decisions[${i}].text missing`);
      if (!d || typeof d.commentId !== 'string') errors.push(`decisions[${i}].commentId missing`);
      else if (!commentIds.has(d.commentId))
        errors.push(`decisions[${i}].commentId "${d.commentId}" is not a comment on this item`);
    });
  if (!Array.isArray(v.openQuestions) || v.openQuestions.some((q) => typeof q !== 'string'))
    errors.push('openQuestions must be an array of strings');
  const extra = Object.keys(v).filter(
    (k) => !['summary', 'decisions', 'openQuestions'].includes(k),
  );
  if (extra.length) errors.push(`unexpected fields: ${extra.join(', ')}`);
  return errors.length ? { ok: false, errors } : { ok: true, brief: v as Brief };
}

/** USD per credit. https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/ */
export const USD_PER_INPUT_CREDIT = 0.1;
export const USD_PER_OUTPUT_CREDIT = 0.5;
export const PRICING_SOURCE =
  'https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/';

/**
 * tokens → credits (the model's rate from `list()`, per 1M tokens) → USD (credit billing rates).
 * Returns every step so the evidence shows how the dollar figure was derived.
 */
export function costBreakdown(
  usage: { input_tokens?: number; output_tokens?: number } | undefined,
  pricing: { inputCreditsPerMillionTokens: number; outputCreditsPerMillionTokens: number },
) {
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  const inputCredits = ((usage?.input_tokens ?? 0) / 1e6) * pricing.inputCreditsPerMillionTokens;
  const outputCredits = ((usage?.output_tokens ?? 0) / 1e6) * pricing.outputCreditsPerMillionTokens;
  return {
    inputCredits: round(inputCredits),
    outputCredits: round(outputCredits),
    usd: round(inputCredits * USD_PER_INPUT_CREDIT + outputCredits * USD_PER_OUTPUT_CREDIT),
  };
}

export const costUsd = (
  usage: Parameters<typeof costBreakdown>[0],
  pricing: Parameters<typeof costBreakdown>[1],
) => costBreakdown(usage, pricing).usd;

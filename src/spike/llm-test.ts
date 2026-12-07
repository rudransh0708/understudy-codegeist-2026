// S10: one handover brief for PAY-1 with Forge LLMs, validated against PAY-1's real comment ids.
// At most two model calls per click (one retry with the validation errors). No loops, no bulk.
// https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/
import { chat, list } from '@forge/llm';
import { kvs } from '@forge/kvs';
import {
  BRIEF_TOOL,
  briefMessages,
  costBreakdown,
  parseArguments,
  PRICING_SOURCE,
  USD_PER_INPUT_CREDIT,
  USD_PER_OUTPUT_CREDIT,
  validateBrief,
} from './brief';
import type { GraphAttempt } from './item';
import { fetchGraphComments, fetchIssue } from './item-fetch';
import { elapsed, spikeKey } from './spike-keys';
import { runtimeContextAri } from '../adapters/twg/request';

export const LLM_MODEL = 'claude-sonnet-5-5';
/** Doc rates, used only if list() fails: https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/ */
const DOC_PRICING = { inputCreditsPerMillionTokens: 20, outputCreditsPerMillionTokens: 20 };
/** Retry only if there is still room inside the 25 s resolver limit. */
const RETRY_DEADLINE_MS = 12_000;

const message = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

export async function llmTest(cloudId: string, issueKey = 'PAY-1') {
  const start = Date.now();
  const out: Record<string, unknown> = {
    at: new Date().toISOString(),
    model: LLM_MODEL,
    issueKey,
    runtimeContextAri: runtimeContextAri(),
  };
  try {
    const listStart = Date.now();
    const { models } = await list();
    out.list = {
      ms: elapsed(listStart),
      active: models.filter((m) => m.status === 'active').map((m) => m.model),
    };
    const listed = models.find((m) => m.model === LLM_MODEL)?.pricing;
    const pricing = listed ?? DOC_PRICING;
    // tokens × credits-per-1M (from list()) → credits × USD-per-credit (pricing page).
    out.pricing = {
      ...pricing,
      creditsFrom: listed ? 'list()' : 'docs table (list() had no pricing)',
      usdPerInputCredit: USD_PER_INPUT_CREDIT,
      usdPerOutputCredit: USD_PER_OUTPUT_CREDIT,
      source: PRICING_SOURCE,
    };

    const issue = await fetchIssue(issueKey);
    const graphLog: GraphAttempt[] = [];
    const graph = await fetchGraphComments(cloudId, issue.id, graphLog);
    // Comment text and ids are what the brief needs; authors are not.
    const comments = graph.ok ? graph.comments : issue.restComments;
    const ids = new Set(comments.map((c) => c.id));
    const restIds = issue.restComments.map((c) => c.id).sort();
    out.input = {
      commentsSource: graph.ok ? 'teamwork-graph' : 'rest',
      ...(!graph.ok && { fallbackReason: graph.fallbackReason }),
      graph: graphLog,
      commentIds: [...ids].sort(),
      graphIdsMatchRest: JSON.stringify([...ids].sort()) === JSON.stringify(restIds),
      graphRawIdExample: graph.rawIds[0] ?? null,
    };

    const messages = briefMessages(issue, comments);
    const attempts: Record<string, unknown>[] = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const t = Date.now();
      const res = await chat({
        model: LLM_MODEL,
        messages,
        tools: [BRIEF_TOOL],
        tool_choice: { type: 'function', function: { name: BRIEF_TOOL.function.name } },
        max_completion_tokens: 1500,
      });
      const choice = res.choices[0];
      const call = choice?.message.tool_calls?.[0];
      const result = validateBrief(parseArguments(call?.function.arguments), ids);
      attempts.push({
        attempt,
        ms: elapsed(t),
        finishReason: choice?.finish_reason ?? null,
        toolCalled: call?.function.name ?? null,
        usage: res.usage ?? null,
        cost: costBreakdown(res.usage, pricing),
        valid: result.ok,
        ...(result.ok ? { brief: result.brief } : { errors: result.errors }),
      });
      if (result.ok || Date.now() - start > RETRY_DEADLINE_MS) break;
      messages.push({
        role: 'user',
        content: `Your submit_brief call failed validation: ${result.errors.join('; ')}. Call submit_brief again with valid arguments.`,
      });
    }
    out.attempts = attempts;
    out.valid = attempts.some((a) => a.valid);
    out.totalCostUsd = attempts.reduce((s, a) => s + (a.cost as { usd: number }).usd, 0);
  } catch (err) {
    out.error = message(err);
  }
  out.totalMs = elapsed(start);
  await kvs.set(spikeKey('llm', String(out.at).replace(/[^0-9]/g, '')), out).catch(() => undefined);
  return out;
}

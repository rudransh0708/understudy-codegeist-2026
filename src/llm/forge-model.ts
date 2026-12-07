// The BriefModel on Forge LLMs. Model and pricing come from list() (D8): the model must be
// active; credits per 1M tokens from list(), USD per credit from the pricing page.
// https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-reference/
// https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/
import { chat, list } from '@forge/llm';
import { BRIEF_TOOL, type BriefModel } from './brief';

/** D8's default; claude-haiku-5-5 is the cheaper option under evaluation. */
export const BRIEF_MODEL = 'claude-sonnet-5-5';
const USD_PER_INPUT_CREDIT = 0.1;
const USD_PER_OUTPUT_CREDIT = 0.5;

export async function forgeBriefModel(model = BRIEF_MODEL): Promise<BriefModel> {
  const { models } = await list();
  const found = models.find((m) => m.model === model);
  if (!found || found.status !== 'active') throw new Error(`Model ${model} is not active here`);
  const pricing = found.pricing;
  return {
    model,
    async call(messages) {
      const res = await chat({
        model,
        messages,
        tools: [BRIEF_TOOL],
        tool_choice: { type: 'function', function: { name: BRIEF_TOOL.function.name } },
        max_completion_tokens: 1500,
      });
      const usage = {
        input_tokens: res.usage?.input_tokens ?? 0,
        output_tokens: res.usage?.output_tokens ?? 0,
      };
      const credits = (tokens: number, perMillion: number | undefined) =>
        (tokens / 1e6) * (perMillion ?? 0);
      const costUsd =
        credits(usage.input_tokens, pricing?.inputCreditsPerMillionTokens) * USD_PER_INPUT_CREDIT +
        credits(usage.output_tokens, pricing?.outputCreditsPerMillionTokens) *
          USD_PER_OUTPUT_CREDIT;
      return {
        arguments: res.choices[0]?.message.tool_calls?.[0]?.function.arguments,
        usage,
        costUsd,
      };
    },
  };
}

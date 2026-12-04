import { describe, expect, it } from 'vitest';
import {
  BRIEF_TOOL,
  briefMessages,
  costBreakdown,
  costUsd,
  parseArguments,
  validateBrief,
} from '../src/spike/brief';

const ids = new Set(['10001', '10002', '10003']);
const good = {
  summary: 'Billing retries move to exponential backoff.',
  decisions: [{ text: 'Cap retries at 5.', commentId: '10002' }],
  openQuestions: ['Who owns the dunning emails?'],
};

describe('validateBrief', () => {
  it('accepts a brief whose citations are real comments', () => {
    expect(validateBrief(good, ids)).toEqual({ ok: true, brief: good });
  });
  it('rejects an invented comment id', () => {
    const r = validateBrief({ ...good, decisions: [{ text: 'x', commentId: '99999' }] }, ids);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/99999.*not a comment/);
  });
  it('rejects wrong shapes and extra fields', () => {
    const r = validateBrief(
      { summary: '', decisions: 'none', openQuestions: [1], extra: true },
      ids,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveLength(4);
    expect(validateBrief(undefined, ids).ok).toBe(false);
  });
  it('allows an empty decisions list', () => {
    expect(validateBrief({ ...good, decisions: [] }, ids).ok).toBe(true);
  });
});

describe('parseArguments', () => {
  it('accepts objects and JSON strings', () => {
    expect(parseArguments(good)).toBe(good);
    expect(parseArguments(JSON.stringify(good))).toEqual(good);
    expect(parseArguments('{not json')).toBeUndefined();
  });
});

describe('costUsd', () => {
  it('converts tokens to credits to dollars (Sonnet 5.5: 20 credits per 1M)', () => {
    const p = { inputCreditsPerMillionTokens: 20, outputCreditsPerMillionTokens: 20 };
    // 1M input = 20 credits × $0.10 = $2; 1M output = 20 credits × $0.50 = $10
    expect(costUsd({ input_tokens: 1_000_000, output_tokens: 1_000_000 }, p)).toBe(12);
    expect(costUsd({ input_tokens: 2000, output_tokens: 400 }, p)).toBe(0.008);
    expect(costUsd(undefined, p)).toBe(0);
  });
});

describe('briefMessages and schema', () => {
  it('labels every comment with its id and asks for the tool', () => {
    const m = briefMessages({ key: 'PAY-1', summary: 'Retries', description: '' }, [
      { id: '10001', text: 'Use backoff', source: 'rest' },
    ]);
    expect(m[1]?.content).toContain('[comment 10001] Use backoff');
    expect(m[0]?.content).toContain('submit_brief');
  });
  it('requires exactly the three brief fields', () => {
    expect(BRIEF_TOOL.function.parameters.required).toEqual([
      'summary',
      'decisions',
      'openQuestions',
    ]);
  });
});

describe('costBreakdown', () => {
  it('reproduces S10 run 1: 877 in / 434 out on Sonnet 5.5 = $0.006094', () => {
    const p = { inputCreditsPerMillionTokens: 20, outputCreditsPerMillionTokens: 20 };
    expect(costBreakdown({ input_tokens: 877, output_tokens: 434 }, p)).toEqual({
      inputCredits: 0.01754,
      outputCredits: 0.00868,
      usd: 0.006094,
    });
  });
});

describe('brief prompt', () => {
  it('asks for neutral third person', () => {
    const [system] = briefMessages({ key: 'PAY-1', summary: 's', description: '' }, []);
    expect(system?.content).toMatch(/neutral third person/);
    expect(system?.content).toMatch(/Never refer to yourself/);
  });
});

import { describe, expect, it } from 'vitest';
import billing from './fixtures/briefs/billing-retries.json';
import ledger from './fixtures/briefs/ledger-reconciliation.json';
import live from './fixtures/briefs/billing-retries.live.json';
import {
  briefMessages,
  contentTerms,
  generateBrief,
  overlap,
  sourcesHash,
  verifyBrief,
  type BriefInput,
} from '../src/llm/brief';
import { recordedModel, type Recording } from '../src/llm/recorded-model';
import { briefInputFrom } from '../src/llm/retrieve';
import { northwind } from './helpers/build';

const inputFor = async (unit: string) =>
  briefInputFrom(await northwind('nw:team:payments'), unit, 'Retry soft-declined payments.');

describe('brief retrieval', () => {
  it('takes the item, its children, every comment and names what is missing', async () => {
    const { input, citations } = await inputFor('nw:item:billing-retries');
    expect(input.item).toMatchObject({ title: 'Billing retries', status: 'in progress' });
    expect(input.children.map((c) => c.title)).toContain('Decline-code classifier (soft vs hard)');
    expect(input.comments).toHaveLength(10);
    expect(input.missing).toEqual([
      "the linked Confluence page 'Retry backoff design' (page content arrives in Step 4)",
    ]);
    expect(Object.keys(citations)).toHaveLength(10);
    const user = briefMessages(input)[1]?.content ?? '';
    expect(user).toContain(
      '[comment nw:comment:billing-retries:1] on Billing retries by Priya Raman',
    );
    expect(user).toContain("Not included: the linked Confluence page 'Retry backoff design'");
  });

  it('refuses a page', async () => {
    await expect(inputFor('nw:item:retry-backoff-design')).rejects.toThrow(/not a page/);
  });

  it('hashes the sources: same input, same hash; a new comment, a new hash', async () => {
    const { input } = await inputFor('nw:item:billing-retries');
    const more: BriefInput = {
      ...input,
      comments: [...input.comments, { id: 'x', itemKey: 'k', author: 'a', text: 'new' }],
    };
    expect(sourcesHash(input)).toBe(sourcesHash(structuredClone(input)));
    expect(sourcesHash(more)).not.toBe(sourcesHash(input));
  });
});

describe('citation verification', () => {
  it('measures term overlap without stop-words', () => {
    expect([...contentTerms('The retries are capped at 4 attempts')]).toEqual([
      'retrie',
      'capped',
      'attempt',
    ]);
    expect(overlap('Hard declines are never retried', 'Hard declines must never be retried')).toBe(
      1,
    );
    expect(overlap('Retries are capped at four', 'Finance wants a number')).toBe(0);
  });

  it('drops a decision whose comment does not support it, keeps the rest', async () => {
    const { input } = await inputFor('nw:item:billing-retries');
    const r = await generateBrief(recordedModel(billing as Recording), input);
    expect(r.attempts).toHaveLength(1);
    expect(r.brief?.decisions.map((d) => d.commentId)).toEqual([
      'nw:comment:billing-retries:1',
      'nw:comment:br-1:1',
      'nw:comment:br-4:1',
    ]);
    expect(r.attempts[0]?.dropped).toEqual([
      expect.objectContaining({
        commentId: 'nw:comment:billing-retries:2',
        why: expect.stringMatching(/shares \d+% of its terms with comment .* \(needs 30%\)/),
      }),
    ]);
    expect(r.costUsd).toBeCloseTo(0.006728, 6);
    expect(r.brief?.summary).toContain("'Retry backoff design' is not included");
    expect(r.brief?.notIncluded).toEqual([
      "the linked Confluence page 'Retry backoff design' (page content arrives in Step 4)",
    ]);
  });

  it('retries once when every citation fails, with the errors', async () => {
    const { input } = await inputFor('nw:item:ledger-reconciliation');
    const r = await generateBrief(recordedModel(ledger as Recording), input);
    expect(r.attempts.map((a) => a.ok)).toEqual([false, true]);
    expect(r.attempts[0]?.errors[0]).toMatch(/comment 84902 is not in the input/);
    expect(r.brief?.decisions).toHaveLength(2);
    expect(r.inputTokens).toBe(812 + 1010);
    expect(r.costUsd).toBeCloseTo(0.007624, 6);
    // The model forgot the runbook page; the app still states it.
    expect(r.brief?.summary).not.toMatch(/not included/);
    expect(r.brief?.notIncluded[0]).toMatch(/'Ledger reconciliation runbook'/);
  });

  it('gives up after two failed attempts', async () => {
    const { input } = await inputFor('nw:item:ledger-reconciliation');
    const bad = { ...(ledger as Recording), outputs: [ledger.outputs[0], ledger.outputs[0]] };
    const r = await generateBrief(recordedModel(bad as Recording), input);
    expect(r.brief).toBeNull();
    expect(r.attempts).toHaveLength(2);
  });

  it('rejects a wrong shape, extra fields and accepts JSON strings', async () => {
    const { input } = await inputFor('nw:item:billing-retries');
    expect(verifyBrief(undefined, input)).toMatchObject({ ok: false });
    expect(verifyBrief({ summary: '', decisions: 'x', extra: 1 }, input)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([
        'summary must be a non-empty string',
        'decisions must be an array',
        'openQuestions must be an array of strings',
        'unexpected fields: extra',
      ]),
    });
    const asString = {
      ...(billing as Recording),
      outputs: [
        { ...billing.outputs[0], arguments: JSON.stringify(billing.outputs[0]?.arguments) },
      ],
    };
    const r = await generateBrief(recordedModel(asString as Recording), input);
    expect(r.brief?.decisions).toHaveLength(3);
    const none = { summary: 'x', decisions: [], openQuestions: [], risks: [] };
    expect(verifyBrief(none, input)).toMatchObject({ ok: true, citations: 0 });
  });
});

describe('citation markers in brief text', () => {
  it('splits "[comment id]" markers out of open questions and risks', async () => {
    const { splitCitations } = await import('../src/llm/cite');
    expect(splitCitations('Is the cap 4 retries? [comment 84921] Ask Priya.')).toEqual([
      { kind: 'text', text: 'Is the cap 4 retries?' },
      { kind: 'cite', id: '84921' },
      { kind: 'text', text: 'Ask Priya.' },
    ]);
    expect(splitCitations('No markers here.')).toEqual([
      { kind: 'text', text: 'No markers here.' },
    ]);
    // Live, 8 Dec: two ids in one bracket.
    expect(
      splitCitations('Finance wants a number [comment 84903, comment 84904].').map((p) =>
        p.kind === 'cite' ? p.id : p.text,
      ),
    ).toEqual(['Finance wants a number', '84903', '84904', '.']);
    expect(splitCitations('See [comments 1 and 2]').filter((p) => p.kind === 'cite')).toHaveLength(
      2,
    );
    expect(splitCitations('Not a list [comment from Lena]')).toEqual([
      { kind: 'text', text: 'Not a list [comment from Lena]' },
    ]);
    expect(splitCitations('[comment 1][comment 2]')).toEqual([
      { kind: 'cite', id: '1' },
      { kind: 'cite', id: '2' },
    ]);
  });
});

describe('the live PAY-1 brief (v5.7.0, 8 Dec)', () => {
  it('verifies every decision against the fixture, after the seed-order id map', async () => {
    const { input, citations } = await inputFor('nw:item:billing-retries');
    const r = await generateBrief(recordedModel(live as Recording), input);
    expect(r.attempts).toHaveLength(1);
    expect(r.attempts[0]?.dropped).toEqual([]);
    expect(r.brief?.decisions.map((d) => d.commentId)).toEqual([
      'nw:comment:billing-retries:1',
      'nw:comment:br-1:1',
      'nw:comment:br-2:1',
      'nw:comment:br-3:1',
      'nw:comment:br-4:1',
    ]);
    // The two-id marker maps too, and both ids link to real comments.
    const q = r.brief?.openQuestions.find((x) => x.includes('recovery rate')) ?? '';
    expect(q).toContain(
      '[comment nw:comment:billing-retries:2, comment nw:comment:billing-retries:3]',
    );
    const { splitCitations } = await import('../src/llm/cite');
    const ids = splitCitations(q).flatMap((p) => (p.kind === 'cite' ? [p.id] : []));
    expect(ids.map((id) => citations[id])).toEqual(['Billing retries', 'Billing retries']);
    expect(r.costUsd).toBe(0.0158);
    expect(r.brief?.summary).toMatch(/"Retry backoff design" page.*is not included/);
  });
});

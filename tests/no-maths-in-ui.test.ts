// Step 5 live check (9 Dec): the scores' maths stays on hover or behind Details. No visible
// "F 0.77", "K 1.34", "(R3)" or "PageRank" in the app, from the UI source or from the text the
// engine writes (reasons, "not picked", notes).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/app/handover';
import { Service } from '../src/app/service';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryJira } from './helpers/memory-jira';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';

const MATHS = /\b[FK] \d|\b[FK] \{|\b[FK] \$\{|\(R\d\)|PageRank/;

/** Takes out comments and Tooltip `content` (hover), so what's left is visible text and code. */
function visibleSource(src: string): string {
  let s = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  s = s.replace(/content="[^"]*"/g, '');
  for (let i = s.indexOf('content={'); i >= 0; i = s.indexOf('content={')) {
    let depth = 0;
    let j = i + 'content='.length;
    for (; j < s.length; j++) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}' && --depth === 0) break;
    }
    s = s.slice(0, i) + s.slice(j + 1);
  }
  return s;
}

describe('no maths in the main UI', () => {
  const dir = 'static/ui/src';
  const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'));

  it.each(files)('%s shows no F/K values, R-codes or PageRank outside hover', (f) => {
    const hits = visibleSource(readFileSync(`${dir}/${f}`, 'utf8'))
      .split('\n')
      .filter((l) => MATHS.test(l));
    expect(hits).toEqual([]);
  });

  it('catches the old strings (the guard works)', () => {
    expect(MATHS.test('F {item.F.toFixed(2)} · K {item.K.toFixed(2)}')).toBe(true);
    expect(MATHS.test('over capacity (R3)')).toBe(true);
    expect(MATHS.test('(Personalized PageRank)')).toBe(true);
    expect(visibleSource('<Tooltip content={`F ${x}`}>high</Tooltip>')).not.toMatch(MATHS);
  });

  it('the engine’s reasons, picks and notes have none either (whole sample)', async () => {
    const store = new MemoryStore();
    const kv = new MemoryKv();
    const now = new Date('2026-12-03T12:00:00Z');
    const project = { id: '1', key: 'X' };
    const service = new Service({
      store,
      kv,
      source: () => {
        throw new Error('no graph');
      },
      now: () => now,
      newId: () => 'x',
    });
    const handover = new HandoverService({
      scans: store,
      consents: new MemoryConsents(),
      plans: new MemoryPlans(),
      briefs: new MemoryBriefs(),
      model: async () => {
        throw new Error('no AI');
      },
      description: async () => '',
      page: async () => ({ title: '', adf: null }),
      pageComments: async () => [],
      jira: new MemoryJira(),
      now: () => now,
      kv,
    });
    const r = await service.results('v', project);
    const texts = [
      JSON.stringify(r.report?.ranked.map((x) => [x.reason, x.docs.map((d) => d.reason)])),
    ];
    for (const row of r.report?.ranked ?? []) {
      const v = await handover.view('v', project, row.id);
      texts.push(JSON.stringify({ pick: v.pick, note: v.note }));
    }
    for (const people of [['Priya'], ['Priya', 'Sam'], ['Ali']])
      texts.push(JSON.stringify(await handover.simulate('v', project, { people })));
    for (const t of texts) expect(t).not.toMatch(MATHS);
  });
});

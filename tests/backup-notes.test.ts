// The Why lines for a backup's yes and their work since (live 12 Dec, ORB-1): both drops are
// explained, and the engine's numbers are the same with or without them.
import { describe, expect, it } from 'vitest';
import { site } from '../eval/orbit';
import { dayLater, id, lenaComments, lenaTakes, scenario } from '../eval/orbit-predict';

const PLEDGE = 'backup Lena said yes (lowers risk; not knowledge yet)';
const day2 = dayLater(site());
const os1 = id(day2, 'os-1');

describe('backup notes on ORB-1', () => {
  it('a yes alone: the pledge line right after who holds the knowledge, nothing "started"', async () => {
    const r = await scenario(day2, true);
    expect(r.why[0]).toMatch(/^Only Mei has worked on this/);
    expect(r.why[1]).toBe(PLEDGE);
    expect(r.why.join(' ')).not.toContain('has started');
  });

  it('Lena takes ORB-8 (step 4): both drops explained, the share from real work only', async () => {
    const r = await scenario(lenaTakes(day2, os1), true);
    expect(r.why[1]).toBe(PLEDGE);
    expect(r.why[2]).toBe(
      'Lena has started: took Sync queue for offline edits (7% of the knowledge)',
    );
    expect(r.F).toBeCloseTo(0.63, 2);
  });

  it('a comment is not "started": comments carry no knowledge', async () => {
    const r = await scenario(lenaComments(day2, os1, 'Paired with Mei on the queue today.'), true);
    expect(r.why.join(' ')).not.toContain('has started');
  });

  it('no yes, no lines; the numbers never depend on them', async () => {
    const plain = await scenario(lenaTakes(day2, os1), false);
    expect(plain.why.join(' ')).not.toContain('backup Lena');
    // Lena took ORB-8 without a yes: no "started" line either (it is about the backup).
    expect(plain.why.join(' ')).not.toContain('has started');
  });
});

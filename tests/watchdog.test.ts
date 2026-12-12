// Live 12 Dec, PAY: the first full rescan greyed the buttons for 2+ minutes with no bar or
// message. Every scan call from the page now has a deadline and a plain answer.
import { describe, expect, it, vi } from 'vitest';
import { plainError } from '../src/app/errors';
import { SCAN_DEADLINE_MS, SCAN_NO_ANSWER, scanCall } from '../src/app/watchdog';

const done = { status: 'done' };

describe('scan watchdog', () => {
  it('a call that never answers ends after the deadline with the plain sentence', async () => {
    vi.useFakeTimers();
    const p = scanCall(new Promise<typeof done>(() => {}));
    const seen = p.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(SCAN_DEADLINE_MS);
    const err = await seen;
    vi.useRealTimers();
    expect(plainError(err).summary).toBe(SCAN_NO_ANSWER);
    expect(SCAN_NO_ANSWER).toMatch(/no results were changed/);
  });

  it('an answer in time passes through', async () => {
    await expect(scanCall(Promise.resolve(done), 1000)).resolves.toBe(done);
  });

  it('an empty answer (cold start, bridge) is the same plain sentence, not a TypeError', async () => {
    const err = await scanCall(Promise.resolve(undefined as unknown as typeof done)).catch(
      (e: unknown) => e,
    );
    expect(plainError(err).summary).toBe(SCAN_NO_ANSWER);
  });

  it('Forge’s own function timeout reads the same; other errors keep their own words', async () => {
    const timeout = await scanCall(
      Promise.reject(new Error('There was an error invoking the function - Function timed out')),
    ).catch((e: unknown) => e);
    expect(plainError(timeout)).toEqual({
      summary: SCAN_NO_ANSWER,
      details: 'There was an error invoking the function - Function timed out',
    });
    const other = new Error('HTTP 403');
    await expect(scanCall(Promise.reject(other))).rejects.toBe(other);
  });
});

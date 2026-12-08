// How graph calls wait: retries for transient failures, longer backoff for rate limits, and an
// adaptive gap between calls. Everything stays inside the batch budget (D1): a wait that does
// not fit either ends the batch, so the rest moves to the next one ("split"), or fails just that
// call ("fail"), in discovery, which cannot be resumed half-way.
//
// Live, 8 Dec: "Rate limit exceeded for this request. Please reduce your request rate and try
// again." (confluencePageContributors) and "Permission checks are temporarily unavailable.
// Please retry after a short delay."
import type { Meter } from '../meter';

export type Failure = 'rate-limit' | 'transient' | 'permanent';

const RATE_LIMIT = /rate limit|too many requests|reduce your request rate/i;
const TRANSIENT = /temporar|retry|timed? ?out|unavailable/i;

export function classify(status: number, message: string): Failure {
  if (status === 429 || RATE_LIMIT.test(message)) return 'rate-limit';
  if (status >= 500 || TRANSIENT.test(message)) return 'transient';
  return 'permanent';
}

/** Retry-After as milliseconds: seconds, or an HTTP date. */
export function retryAfterMs(
  value: string | null | undefined,
  now = Date.now(),
): number | undefined {
  if (!value) return undefined;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/**
 * The gap between calls. Calls are sequential, so this is how the scan "lowers concurrency":
 * each rate limit doubles the gap (from 500 ms up to 4 s), each success shrinks it by a fifth.
 */
export class Pacer {
  gapMs = 0;
  private last = Number.NEGATIVE_INFINITY;
  constructor(private readonly now: () => number = Date.now) {}

  /** How long to wait before the next call, at least `minGapMs` after the last one. */
  due(minGapMs = 0): number {
    return Math.max(0, this.last + Math.max(this.gapMs, minGapMs) - this.now());
  }
  sent() {
    this.last = this.now();
  }
  rateLimited() {
    this.gapMs = Math.min(4000, Math.max(500, this.gapMs * 2));
  }
  succeeded() {
    this.gapMs = this.gapMs < 100 ? 0 : Math.round(this.gapMs * 0.8);
  }
}

export interface CallPolicy {
  /** Waits after a transient failure. */
  transientMs: readonly number[];
  /** Waits after a rate limit, when the response gives no Retry-After. */
  rateLimitMs: readonly number[];
  /** Multiplier in [0.8, 1.2) so parallel users don't retry in step. */
  jitter: () => number;
  sleep: (ms: number) => Promise<void>;
  pacer: Pacer;
  /** What to do when a wait does not fit the budget: end the batch, or fail this call. */
  onNoRoom: 'split' | 'fail';
}

/** Room left for the call after the wait: keep ~1.5 s for the request itself. */
export const CALL_MS = 1500;
export const fitsWait = (meter: Meter, ms: number) => meter.fits() && meter.fitsTime(ms + CALL_MS);

const sleepMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One pacer per runtime: a warm Forge container keeps its gap between batches (best effort). */
const shared = new Pacer();

export const defaultPolicy = (onNoRoom: CallPolicy['onNoRoom']): CallPolicy => ({
  transientMs: [500, 1500],
  rateLimitMs: [2000, 5000, 10_000],
  jitter: () => 0.8 + Math.random() * 0.4,
  sleep: sleepMs,
  pacer: shared,
  onNoRoom,
});

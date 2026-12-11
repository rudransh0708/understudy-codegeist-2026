// Counts requests and time against a batch budget (D1: ≤ 90 requests, ≤ 12.5 s per call).
import type { Budget } from '../engine/ports';

/** The most time reserved per upcoming request (D1 leaves 12.5 s of headroom to Forge's 25 s). */
const MAX_PACE_MS = 2000;

export class Meter {
  requests = 0;
  /** Of `requests`, the Teamwork Graph calls (shown with the scan, P1). */
  graphRequests = 0;
  private readonly started: number;

  constructor(
    private readonly budget: Budget,
    private readonly now: () => number = Date.now,
  ) {
    this.started = now();
  }

  /**
   * True if `n` more requests still fit in both budgets. Time reserves what `n` requests take
   * at the pace so far, so the last request can't run past the budget (a 300 ms call started
   * at 12.3 s used to end the batch at 12.6 s).
   */
  fits(n = 1): boolean {
    const elapsed = this.now() - this.started;
    // Capped: the pace also holds retry waits, which say nothing about the next request.
    const pace = this.requests ? Math.min(MAX_PACE_MS, elapsed / this.requests) : 0;
    return this.requests + n <= this.budget.maxRequests && elapsed + n * pace < this.budget.maxMs;
  }

  /** True once the request cap itself is reached (not time): the work is too big for a call. */
  get outOfRequests(): boolean {
    return this.requests >= this.budget.maxRequests;
  }

  /** True if `ms` more milliseconds still fit in the time budget. */
  fitsTime(ms: number): boolean {
    return this.now() - this.started + ms < this.budget.maxMs;
  }

  /** The longest wait the server asked for (rate limit) that did not fit in this batch. */
  waitMs = 0;

  askedToWait(ms: number): void {
    this.waitMs = Math.max(this.waitMs, Math.round(ms));
  }

  count(n = 1, graph = false): void {
    this.requests += n;
    if (graph) this.graphRequests += n;
  }

  get elapsedMs(): number {
    return this.now() - this.started;
  }
}

/** Thrown when a call would exceed the budget; callers stop and report what they finished. */
export class BudgetExhausted extends Error {
  constructor() {
    super('batch budget exhausted');
  }
}

/** A 429 ended the call: the server asked us to wait `waitMs` (a BudgetExhausted, so batches
 *  end the same way; discovery, which can't split, reports it to the user instead). */
export class RateLimited extends BudgetExhausted {
  constructor(readonly waitMs: number) {
    super();
    this.message = `rate limited: retry in ${Math.round(waitMs / 1000)} s`;
  }
}

/** Discovery reached its request cap: the space really has more work than one call can list. */
export class TooMuchWork extends BudgetExhausted {
  constructor(readonly requests: number) {
    super();
    this.message = `discovery needed more than ${requests} requests`;
  }
}

/**
 * Discovery ran out of time, not requests: Atlassian answered slowly or retries waited (live
 * 11 Dec, PAY, ~50 items). Transient, so it is retried like a rate limit.
 */
export class SlowAtlassian extends RateLimited {
  constructor(
    waitMs: number,
    readonly requests: number,
    readonly elapsedMs: number,
  ) {
    super(waitMs);
    this.message = `discovery ran out of time: ${requests} requests in ${Math.round(elapsedMs / 1000)} s`;
  }
}

/** How long to wait before retrying a discovery that ran out of time. */
export const SLOW_RETRY_MS = 3000;

/**
 * Why a discovery stopped, from its meter: the request cap (too much work), a wait the server
 * asked for (rate limit), or time (slow answers, transient). Other errors pass through.
 */
export function classifyDiscovery(err: unknown, meter: Meter): unknown {
  if (!(err instanceof BudgetExhausted) || err instanceof TooMuchWork || err instanceof RateLimited)
    return err;
  if (meter.outOfRequests) return new TooMuchWork(meter.requests);
  if (meter.waitMs > 0) return new RateLimited(meter.waitMs);
  return new SlowAtlassian(SLOW_RETRY_MS, meter.requests, meter.elapsedMs);
}

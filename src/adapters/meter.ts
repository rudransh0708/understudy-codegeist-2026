// Counts requests and time against a batch budget (D1: ≤ 90 requests, ≤ 12.5 s per call).
import type { Budget } from '../engine/ports';

export class Meter {
  requests = 0;
  private readonly started: number;

  constructor(
    private readonly budget: Budget,
    private readonly now: () => number = Date.now,
  ) {
    this.started = now();
  }

  /** True if `n` more requests still fit in both the request and the time budget. */
  fits(n = 1): boolean {
    return (
      this.requests + n <= this.budget.maxRequests && this.now() - this.started < this.budget.maxMs
    );
  }

  /** True if `ms` more milliseconds still fit in the time budget. */
  fitsTime(ms: number): boolean {
    return this.now() - this.started + ms < this.budget.maxMs;
  }

  count(n = 1): void {
    this.requests += n;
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

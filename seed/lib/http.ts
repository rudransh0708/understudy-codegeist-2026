// Minimal REST client for the seed CLI: one instance per seed user, retries 429/5xx with
// backoff (honouring Retry-After), and a dry-run mode that refuses every write.
import type { SeedUser } from './env';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    detail: string,
  ) {
    super(`${method} ${path} → HTTP ${status}${detail ? `: ${detail}` : ''}`);
  }
}

export interface ClientOptions {
  dryRun: boolean;
  maxAttempts?: number;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** Strips anything that looks like an email from error text before it is printed. */
export const redact = (text: string) =>
  text.replace(/[^\s"'<>@]+@[^\s"'<>@]+\.[a-z]{2,}/gi, '<redacted>');

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export class Client {
  readonly calls = { read: 0, write: 0, skippedWrites: 0 };
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly site: string,
    readonly user: SeedUser,
    private readonly opts: ClientOptions,
  ) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path, undefined, true);
  }

  /** A POST that only reads (search, permission check): allowed in dry-run. */
  query<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body, true);
  }

  /** A write. In dry-run it is not sent and resolves to undefined. */
  async write<T>(
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T | undefined> {
    if (this.opts.dryRun) {
      this.calls.skippedWrites++;
      return undefined;
    }
    return this.request<T>(method, path, body, false);
  }

  private async request<T>(method: string, path: string, body: unknown, read: boolean): Promise<T> {
    const max = this.opts.maxAttempts ?? 5;
    for (let attempt = 1; ; attempt++) {
      const res = await this.fetchImpl(this.site + path, {
        method,
        headers: {
          Authorization: this.user.auth,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (RETRYABLE.has(res.status) && attempt < max) {
        const retryAfter = Number(res.headers.get('retry-after'));
        await this.sleep(retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** (attempt - 1));
        continue;
      }
      if (read) this.calls.read++;
      else this.calls.write++;
      const text = await res.text();
      if (!res.ok) throw new HttpError(res.status, method, path, redact(text.slice(0, 300)));
      return (text ? JSON.parse(text) : undefined) as T;
    }
  }
}

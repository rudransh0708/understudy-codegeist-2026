// The scan buttons never hang silently (live 12 Dec, PAY: greyed for 2+ minutes, no bar, no
// message; nothing saved). Each scan call from the page gets a deadline; a call that doesn't
// answer, answers nothing, or hits Forge's own function timeout becomes one plain sentence.
// Nothing is lost: a scan only replaces the shown results when it finishes. The UI bundles
// this file: no runtime imports but errors.ts.
import { UserFacingError } from './errors';

/** Longer than Forge's 25 s resolver limit plus a cold start, so a slow but live call wins. */
export const SCAN_DEADLINE_MS = 60_000;

export const SCAN_NO_ANSWER =
  'The scan didn’t answer in time — try again; no results were changed.';

/** Forge's own timeout and the bridge's "no response" errors, as they read on the page. */
const TIMEOUT = /timed? ?out|time limit|did not respond|no response|took too long/i;

/**
 * One scan call with a deadline. Resolves only with a scan progress object; a timeout, an
 * empty answer or a Forge function timeout rejects with SCAN_NO_ANSWER (raw text as details).
 */
export function scanCall<T extends { status: string }>(
  call: Promise<T>,
  ms = SCAN_DEADLINE_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new UserFacingError(SCAN_NO_ANSWER, `no answer after ${ms / 1000} s`)),
      ms,
    );
  });
  return Promise.race([
    call.then(
      (r) => {
        if (!r || typeof r !== 'object' || typeof r.status !== 'string')
          throw new UserFacingError(SCAN_NO_ANSWER, 'the scan call returned nothing');
        return r;
      },
      (err: unknown) => {
        const raw = err instanceof Error ? err.message : String(err);
        if (err instanceof UserFacingError || !TIMEOUT.test(raw)) throw err;
        throw new UserFacingError(SCAN_NO_ANSWER, raw);
      },
    ),
    deadline,
  ]).finally(() => clearTimeout(timer));
}

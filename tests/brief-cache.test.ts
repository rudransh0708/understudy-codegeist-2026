// D22: a brief's cache key carries the prompt and citation-check versions, and the check's
// version must move whenever the checker's code does.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  briefKey,
  CITATION_CHECK_VERSION,
  citedIds,
  contentTerms,
  MAX_CITED,
  MIN_OVERLAP,
  missingNumbers,
  notARun,
  numbersOf,
  overlap,
  pageNumbersOf,
  PROMPT_VERSION,
  sourcesOf,
  verifyBrief,
  wrongPeople,
} from '../src/llm/brief';

/** The checker's code, hashed. A change here without a new CITATION_CHECK_VERSION fails. */
const fingerprint = () =>
  createHash('sha256')
    .update(
      [
        verifyBrief,
        overlap,
        contentTerms,
        numbersOf,
        missingNumbers,
        pageNumbersOf,
        wrongPeople,
        citedIds,
        notARun,
        sourcesOf,
      ]
        .map((f) => f.toString())
        .join('\n') + `|${MIN_OVERLAP}|${MAX_CITED}`,
    )
    .digest('hex')
    .slice(0, 16);

/** Recorded with the version: update both together, never the fingerprint alone. */
const RECORDED = { version: '2026-12-13.page-title-dates', fingerprint: '4c633c787710ab77' };

describe('brief cache key (D22)', () => {
  it('the citation check changed → bump CITATION_CHECK_VERSION, then record the fingerprint', () => {
    expect(CITATION_CHECK_VERSION).toBe(RECORDED.version);
    expect(fingerprint()).toBe(RECORDED.fingerprint);
  });

  it('the key is the sources plus both versions, never the sources alone', () => {
    expect(PROMPT_VERSION).toMatch(/^[0-9a-f]{12}$/);
    expect(briefKey('abc')).not.toBe('abc');
    expect(briefKey('abc')).toBe(briefKey('abc'));
    expect(briefKey('abc')).not.toBe(briefKey('abd'));
  });
});

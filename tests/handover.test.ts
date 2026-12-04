import { describe, expect, it } from 'vitest';
import {
  idTail,
  invokerAccountId,
  isAccountId,
  isDuplicateKeyError,
  isIssueKey,
  planKey,
  redact,
  utcDate,
} from '../src/spike/handover';

const modern = '557058:0f6b6c3e-1f2a-4d5b-9c8d-123456789abc';
const legacy = '5b10ac8d82e05b22cc7d4ef5';

describe('planKey', () => {
  it('is stable for the same item, backup and UTC day', () => {
    const a = planKey('PAY-1', modern, new Date('2026-12-04T00:00:01Z'));
    const b = planKey('PAY-1', modern, new Date('2026-12-04T23:59:59Z'));
    expect(a).toBe(b);
    expect(a).toBe(`PAY-1|${modern}|2026-12-04`);
  });
  it('changes with the day, the backup or the item', () => {
    const d = new Date('2026-12-04T10:00:00Z');
    const base = planKey('PAY-1', modern, d);
    expect(planKey('PAY-1', modern, new Date('2026-12-05T10:00:00Z'))).not.toBe(base);
    expect(planKey('PAY-1', legacy, d)).not.toBe(base);
    expect(planKey('PAY-2', modern, d)).not.toBe(base);
  });
  it('rejects inputs the agent may have invented', () => {
    const d = new Date();
    expect(() => planKey('pay-1', modern, d)).toThrow(/issue key/);
    expect(() => planKey('PAY-1', 'Maya Chen', d)).toThrow(/account id/);
    expect(() => planKey(undefined, modern, d)).toThrow();
  });
});

describe('validators and helpers', () => {
  it('accepts both Jira account id formats', () => {
    expect(isAccountId(modern)).toBe(true);
    expect(isAccountId(legacy)).toBe(true);
    expect(isAccountId('123')).toBe(false);
  });
  it('checks issue keys', () => {
    expect(isIssueKey('NWPLAT-12')).toBe(true);
    expect(isIssueKey('PAY 1')).toBe(false);
  });
  it('formats UTC dates and shortens ids', () => {
    expect(utcDate(new Date('2026-12-04T23:30:00-05:00'))).toBe('2026-12-05');
    expect(idTail(modern)).toBe('…789abc');
    expect(idTail(undefined)).toBeNull();
  });
});

describe('isDuplicateKeyError', () => {
  it('is true only for a primary-key collision', () => {
    expect(
      isDuplicateKeyError({
        code: 'SQL_EXECUTION_ERROR',
        message: "Duplicate entry 'x' for key 'spike_plans.PRIMARY'",
      }),
    ).toBe(true);
    expect(
      isDuplicateKeyError({
        code: 'SQL_EXECUTION_ERROR',
        message: 'failed',
        context: { errno: 1062 },
      }),
    ).toBe(true);
  });
  it('treats every other execution error as a real failure', () => {
    expect(
      isDuplicateKeyError({
        code: 'SQL_EXECUTION_ERROR',
        message: "Table 'spike_plans' doesn't exist",
      }),
    ).toBe(false);
    expect(
      isDuplicateKeyError({ code: 'SQL_EXECUTION_ERROR', message: 'Data too long for column' }),
    ).toBe(false);
    expect(isDuplicateKeyError({ code: 'QUERY_TIMED_OUT', message: 'Duplicate entry' })).toBe(
      false,
    );
    expect(isDuplicateKeyError(new Error('boom'))).toBe(false);
  });
});

describe('redact', () => {
  it('removes the plan key and account ids', () => {
    const key = `PAY-1|${modern}|2026-12-04`;
    const out = redact(`Duplicate entry '${key}' by ${legacy}`, key);
    expect(out).toBe("Duplicate entry '<redacted>' by <accountId>");
    expect(redact(`x ${modern}`)).toBe('x <accountId>');
  });
});

describe('invokerAccountId', () => {
  it('prefers payload.context.accountId (where S7 found it)', () => {
    expect(invokerAccountId({ accountId: modern }, { principal: { accountId: legacy } })).toEqual({
      accountId: modern,
      from: 'payload.context.accountId',
    });
  });
  it('falls back to the principal, as a string or an object', () => {
    expect(invokerAccountId(undefined, { principal: legacy })).toEqual({
      accountId: legacy,
      from: 'context.principal',
    });
    expect(invokerAccountId({}, { principal: { accountId: legacy } })).toEqual({
      accountId: legacy,
      from: 'context.principal.accountId',
    });
    expect(invokerAccountId(undefined, {})).toEqual({ from: 'none' });
  });
});

// Every surface shows errors through plainError: a sentence for people, details for support.
import { describe, expect, it } from 'vitest';
import { AI_UNAVAILABLE, plainError, UserFacingError } from '../src/app/errors';

describe('plainError', () => {
  it('keeps our own sentences as they are', () => {
    expect(plainError(new Error('Choose 1 to 3 people.'))).toEqual({
      summary: 'Choose 1 to 3 people.',
      details: null,
    });
  });

  it('turns platform errors into what happened and what to do, raw text as details', () => {
    const cases: [string, RegExp][] = [
      ['Jira REST GET issue PAY-9: HTTP 429', /rate-limiting us/],
      ['Confluence comments: HTTP 403', /don’t have access/],
      ['Jira REST GET issue PAY-404: HTTP 404', /couldn’t find that/],
      ['Model claude-sonnet-5-5 is not active here', /AI briefs aren’t available/],
      ['HTTP 503 Service Unavailable', /didn’t answer in time/],
      // Live 9 Dec, shown raw (with a double period) in the scan warning: an outage, not a 403.
      [
        'atlassianUserWorkQuery failed: Permission checks are temporarily unavailable. Please retry after a short delay.',
        /Teamwork Graph is temporarily unavailable\. Your last complete scan is shown/,
      ],
      ['jiraSpaceWorkItems(PAY) failed: AUTH_TYPE_UNAVAILABLE', /temporarily unavailable/],
      ["TypeError: Cannot read properties of undefined (reading 'id')", /on our side/],
      ['graphql error: field jiraWorkItem not found on type Query', /couldn’t find|on our side/],
    ];
    for (const [raw, want] of cases) {
      const p = plainError(new Error(raw));
      expect(p.summary, raw).toMatch(want);
      expect(p.summary).not.toMatch(/HTTP|TypeError|graphql|Query|\.\./);
      expect(p.details).toBe(raw);
    }
  });

  it('strips the Forge bridge prefix and splits UserFacingError details', () => {
    const e = new UserFacingError(AI_UNAVAILABLE, 'Model x is not active here');
    expect(
      plainError(new Error(`There was an error invoking the function - ${e.message}`)),
    ).toEqual({ summary: AI_UNAVAILABLE, details: 'Model x is not active here' });
    expect(plainError('')).toMatchObject({ summary: /on our side/ });
  });
});

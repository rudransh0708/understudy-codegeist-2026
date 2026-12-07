import { describe, expect, it } from 'vitest';
import { isAbsent, issueKeyOf, parseAbsent } from '../src/actions/inputs';

describe('Rovo action inputs', () => {
  it('takes a valid issue key from the input, else from the page', () => {
    expect(issueKeyOf({ issueKey: ' pay-1 ' })).toBe('PAY-1');
    expect(issueKeyOf({ issueKey: 'billing', context: { jira: { issueKey: 'PAY-3' } } })).toBe(
      'PAY-3',
    );
    expect(issueKeyOf({ issueKey: 'PAY-1); DROP' })).toBeUndefined();
    expect(issueKeyOf({})).toBeUndefined();
  });

  it('reads who is out by first or full name', () => {
    const out = parseAbsent('Priya, Sam and Ali; ');
    expect(out).toEqual(['priya', 'sam', 'ali']);
    expect(isAbsent('Sam', out)).toBe(true);
    expect(isAbsent('Sam Okafor', ['sam'])).toBe(true);
    expect(isAbsent('Samira', ['sam'])).toBe(false);
    expect(parseAbsent(undefined)).toEqual([]);
  });
});

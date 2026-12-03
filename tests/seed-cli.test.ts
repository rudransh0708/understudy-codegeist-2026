import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decision, doc, paragraph, plainText } from '../seed/lib/adf';
import { loadEnv, type SeedUser } from '../seed/lib/env';
import { Client, HttpError, redact } from '../seed/lib/http';
import { loadSpec } from '../seed/lib/spec';

const user: SeedUser = { n: 1, key: 'priya', name: 'Priya', auth: 'Basic secret' };
const reply = (status: number, body = '{}', headers: Record<string, string> = {}) =>
  new Response(body, { status, headers });

function fakeFetch(responses: Response[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next;
  }) as unknown as typeof fetch;
  return { calls, impl };
}

describe('seed http client', () => {
  it('retries 429 and 5xx with backoff, honouring Retry-After', async () => {
    const waits: number[] = [];
    const f = fakeFetch([
      reply(429, '', { 'retry-after': '2' }),
      reply(503),
      reply(200, '{"ok":true}'),
    ]);
    const c = new Client('https://x.atlassian.net', user, {
      dryRun: false,
      fetchImpl: f.impl,
      sleep: async (ms) => void waits.push(ms),
    });
    await expect(c.get('/a')).resolves.toEqual({ ok: true });
    expect(waits).toEqual([2000, 1000]);
    expect(f.calls).toHaveLength(3);
  });

  it('gives up after maxAttempts and throws an HttpError', async () => {
    const f = fakeFetch([reply(500), reply(500)]);
    const c = new Client('https://x.atlassian.net', user, {
      dryRun: false,
      maxAttempts: 2,
      fetchImpl: f.impl,
      sleep: async () => {},
    });
    await expect(c.get('/a')).rejects.toBeInstanceOf(HttpError);
  });

  it('never sends a write in dry-run, but still allows read-only queries', async () => {
    const f = fakeFetch([reply(200, '{"n":1}')]);
    const c = new Client('https://x.atlassian.net', user, { dryRun: true, fetchImpl: f.impl });
    await expect(c.write('POST', '/rest/api/3/issue', {})).resolves.toBeUndefined();
    await expect(c.query('/rest/api/3/search/jql', {})).resolves.toEqual({ n: 1 });
    expect(f.calls.map((x) => x.init?.method)).toEqual(['POST']);
    expect(c.calls.skippedWrites).toBe(1);
  });

  it('redacts emails from error text', async () => {
    expect(redact('user someone@example.com not found')).toBe('user <redacted> not found');
    const f = fakeFetch([reply(400, '{"error":"bad someone@example.com"}')]);
    const c = new Client('https://x.atlassian.net', user, { dryRun: false, fetchImpl: f.impl });
    await expect(c.get('/a')).rejects.toThrow(/<redacted>/);
  });
});

describe('seed env loader', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('names missing variables without printing any values', () => {
    process.env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith('SEED_USER_') && k !== 'SITE_URL'),
    );
    const dir = mkdtempSync(join(tmpdir(), 'nw-'));
    const path = join(dir, '.env');
    writeFileSync(
      path,
      'SITE_URL=https://demo.atlassian.net\nSEED_USER_1_KEY=sam\nSEED_USER_1_TOKEN=tok-SECRET\n',
    );
    let message = '';
    try {
      loadEnv(loadSpec(), path);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/SEED_USER_1_EMAIL/);
    expect(message).toMatch(/SEED_USER_1_KEY should be "priya"/);
    expect(message).not.toMatch(/tok-SECRET/);
  });
});

describe('ADF helpers', () => {
  it('builds decision items and reads plain text back', () => {
    const d = doc(paragraph('Hello'), decision('nw-x', 'Cap at 4'));
    expect(JSON.stringify(d)).toContain('"state":"DECIDED"');
    // Jira rejects a doc node without version 1 ("not valid Atlassian Document Format").
    expect(d).toMatchObject({ type: 'doc', version: 1 });
    expect(plainText(d)).toBe('HelloCap at 4');
  });
});

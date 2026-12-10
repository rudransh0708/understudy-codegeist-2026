import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { profileOf } from '../seed/lib/profile';
import { STATE_PATH } from '../seed/lib/state';

describe('seed profiles (Plan A: another site)', () => {
  it('no profile: .env and seed/.state.json, as before', () => {
    expect(profileOf(['node', 'seed'], {})).toEqual({
      name: null,
      envPath: '.env',
      statePath: STATE_PATH,
    });
  });

  it('--profile or SEED_PROFILE picks .env.<name> and its own state file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'profile-'));
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      writeFileSync('.env.demo2', 'SITE_URL=https://x.atlassian.net\n');
      const p = profileOf(['node', 'seed', '--profile', 'demo2'], {});
      expect(p.envPath).toBe('.env.demo2');
      expect(p.statePath).toMatch(/seed\/\.state\.demo2\.json$/);
      expect(profileOf(['node', 'seed'], { SEED_PROFILE: 'demo2' }).name).toBe('demo2');
      expect(() => profileOf(['node', 'seed', '--profile', 'other'], {})).toThrow(
        /No \.env\.other/,
      );
      expect(() => profileOf(['node', 'seed', '--profile', '../x'], {})).toThrow(/lowercase/);
    } finally {
      process.chdir(cwd);
    }
  });
});

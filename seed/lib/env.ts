// Loads SITE_URL and SEED_USER_n_{KEY,NAME,EMAIL,TOKEN} from .env. Emails and tokens are only
// ever placed in an Authorization header; error messages name variables, never their values.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import type { Spec } from './spec';

export interface SeedUser {
  n: number;
  key: string;
  name: string;
  /** Basic auth header value. Never log it. */
  auth: string;
}

export interface SeedEnv {
  site: string;
  users: Map<string, SeedUser>;
}

export function loadEnv(spec: Spec, path = '.env'): SeedEnv {
  // Real environment variables win over the file, as with most dotenv loaders.
  const vars: Record<string, string | undefined> = {
    ...(existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {}),
    ...process.env,
  };
  const missing: string[] = [];
  const get = (name: string) => {
    const v = vars[name]?.trim();
    if (!v) missing.push(name);
    return v ?? '';
  };
  const site = get('SITE_URL').replace(/\/+$/, '');
  const users = new Map<string, SeedUser>();
  const mismatched: string[] = [];
  for (const p of spec.people) {
    const prefix = `SEED_USER_${p.env}_`;
    const key = get(`${prefix}KEY`);
    if (key && key !== p.key) mismatched.push(`${prefix}KEY should be "${p.key}"`);
    const email = get(`${prefix}EMAIL`);
    const token = get(`${prefix}TOKEN`);
    users.set(p.key, {
      n: p.env,
      key: p.key,
      name: vars[`${prefix}NAME`]?.trim() || p.name,
      auth: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
    });
  }
  if (missing.length || mismatched.length)
    throw new Error(
      [
        missing.length ? `Missing in .env: ${missing.join(', ')}` : '',
        ...mismatched,
        'See .env.example.',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  if (!/^https:\/\/[a-z0-9-]+\.atlassian\.net$/.test(site))
    throw new Error('SITE_URL must look like https://<site>.atlassian.net');
  return { site, users };
}

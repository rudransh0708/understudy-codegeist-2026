// A seed profile points every seed script at another site (Plan A: the production demo site)
// without touching the default .env: `npm run seed -- --profile demo2` reads `.env.demo2`
// (gitignored, like every .env*) and keeps its ids in `seed/.state.demo2.json` (gitignored).
// SEED_PROFILE=demo2 does the same. No profile: `.env` and `seed/.state.json`, as before.
// Another spec (`--spec orbit`) keeps its own state beside it: `seed/.state.demo2.orbit.json`
// (or `seed/.state.orbit.json`), so Northwind's ids are never mixed with Orbit's.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { specNameOf } from './spec';
import { STATE_PATH } from './state';

export interface Profile {
  name: string | null;
  envPath: string;
  statePath: string;
}

export function profileOf(argv = process.argv, env = process.env): Profile {
  const i = argv.indexOf('--profile');
  const name = (i >= 0 ? argv[i + 1] : env.SEED_PROFILE)?.trim() || null;
  const spec = specNameOf(argv);
  const state = (stem: string) =>
    fileURLToPath(new URL(`../.state${stem}${spec ? `.${spec}` : ''}.json`, import.meta.url));
  if (!name) return { name: null, envPath: '.env', statePath: spec ? state('') : STATE_PATH };
  if (!/^[a-z0-9-]{1,32}$/.test(name))
    throw new Error('A profile name is lowercase letters, digits and dashes, e.g. --profile demo2');
  const envPath = `.env.${name}`;
  if (!existsSync(envPath)) throw new Error(`No ${envPath}: create it from .env.example first.`);
  return {
    name,
    envPath,
    statePath: state(`.${name}`),
  };
}

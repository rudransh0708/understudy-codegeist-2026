// `npm run engine:hash`: one sha256 over every file in src/engine (path + contents, sorted by
// path). Recorded in docs/fresh-site.md at the `engine-v1` freeze, so a later run can show it
// scored the Orbit test with the frozen engine.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function engineHash(dir = 'src/engine'): string {
  const files = (readdirSync(dir, { recursive: true }) as string[])
    .map((f) => join(dir, f))
    .filter((f) => f.endsWith('.ts'))
    .sort();
  const h = createHash('sha256');
  for (const f of files) h.update(`${f}\n`).update(readFileSync(f)).update('\n');
  return h.digest('hex');
}

if (process.argv[1]?.endsWith('engine-hash.ts')) console.log(engineHash());

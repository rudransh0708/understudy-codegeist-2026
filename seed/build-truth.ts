// npm run truth:build — regenerates seed/ground-truth.json from seed/northwind.yaml.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSpec } from './lib/spec';
import { buildGroundTruth, serialize } from './lib/truth';

const out = fileURLToPath(new URL('./ground-truth.json', import.meta.url));
writeFileSync(out, serialize(buildGroundTruth(loadSpec())));
console.log('wrote seed/ground-truth.json');

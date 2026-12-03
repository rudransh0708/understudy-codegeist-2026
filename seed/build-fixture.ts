// npm run fixture:build — regenerates tests/fixtures/northwind.graph.json from seed/northwind.yaml.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildFixture } from './lib/fixture';
import { loadSpec } from './lib/spec';
import { serialize } from './lib/truth';

const dir = fileURLToPath(new URL('../tests/fixtures/', import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}northwind.graph.json`, serialize(buildFixture(loadSpec())));
console.log('wrote tests/fixtures/northwind.graph.json');

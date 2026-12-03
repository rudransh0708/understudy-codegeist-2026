// npm run check:build — regenerates src/spike/northwind-expected.ts for the spike's
// "Northwind check" from the fixture and seed/.state.json (written by `npm run seed`).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { GraphSnapshot } from '../src/engine/graph';
import { buildExpected, renderModule, type CheckSite } from './lib/check';
import { STATE_PATH, type SeedState } from './lib/state';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = JSON.parse(
  readFileSync(`${root}tests/fixtures/northwind.graph.json`, 'utf8'),
) as GraphSnapshot;
const state = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as SeedState;
const { NWP, ...projects } = state.spaces;
if (!NWP || !Object.keys(projects).length)
  throw new Error('seed/.state.json has no space ids: run `npm run seed` first');
const site: CheckSite = {
  projects,
  confluenceSpaceId: NWP,
  issues: state.issues,
  pages: state.pages,
};
writeFileSync(
  `${root}src/spike/northwind-expected.ts`,
  renderModule(site, buildExpected(fixture, site)),
);
console.log('wrote src/spike/northwind-expected.ts');

# Development

Back to the [README](../README.md).

## Getting started

**Prerequisites**

- Node.js 24.
- The Forge CLI (`npm install -g @forge/cli@latest`), logged in with `forge login`.
- An Atlassian site where you are an **organization admin**. Apps with Teamwork Graph
  (`read:graph:*`) scopes need one to install.

```sh
npm install
npm run build:ui                 # Custom UI pages must be built before every deploy
forge register understudy        # once, for your own copy: writes a new app ID into manifest.yml
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
npm run tunnel                   # optional: live reload + logs
```

After a change to scopes, approve the major version and upgrade the installation:

```sh
forge deploy -e development --approve MAJOR_VERSION_RULE
forge install --upgrade --site <your-site>.atlassian.net --product jira -e development
```

Jira is the required app; Confluence is optional and only adds the page byline. From the
sharing link, Understudy is installed on Jira and an admin can also connect it to Confluence
(the install page says so). From the CLI, install into Confluence as well (same site, same
installation):

```sh
forge install --site <your-site>.atlassian.net --product confluence -e development
```

The app adds a Jira project page, **Understudy** (in a space's sidebar under Apps; for a project
created after the install, add it with **+** → **Apps** → **Understudy** → **Add to
navigation**). It shows the
Northwind sample team until you press **Scan**. The scan then reads that space's team as you,
in batches with a progress bar, and caches the result.
Everyone who opens the project then sees that scan, filtered to what they can open in Jira and
Confluence ([D13](decisions.md)). **Rescan changes** refetches only what changed.

The Step 1 spike page and its modules were removed in Step 5 (the spike results stay in
`docs/`). Graph health is visible on every scan (graph share, fallbacks with request ids) and
in the Rovo agent's answers.

## Scripts

| Script                                       | What it does                                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                              | Type-check `src/` (what Forge bundles at deploy)                                                                                                               |
| `npm run typecheck`                          | Type-check `src/` and `tests/`                                                                                                                                 |
| `npm run build:ui`                           | Build the Understudy page into `static/ui/build` (run before every deploy)                                                                                     |
| `npm run typecheck:ui`                       | Type-check the Understudy page                                                                                                                                 |
| `npm run test:coverage`                      | vitest with coverage; fails below 80% on `src/engine`                                                                                                          |
| `npm run eval [-- --check]`                  | Score the engine against the ground truth; writes `docs/evaluation.md`                                                                                         |
| `npm run validation [-- --check]`            | Ablation, sensitivity and repeatability on the fixtures; writes `docs/validation.md`                                                                           |
| `npm run engine:hash`                        | One sha256 over `src/engine` (`engine-v1` and `engine-v2` recorded in `docs/fresh-site.md`)                                                                    |
| `npm run orbit [-- --check]`                 | The frozen engine on Orbit offline vs its committed truth; writes `docs/orbit-offline.md`                                                                      |
| `npm run lint`                               | ESLint                                                                                                                                                         |
| `npm run format`                             | Prettier (write)                                                                                                                                               |
| `npm test`                                   | vitest                                                                                                                                                         |
| `npm run deploy` / `npm run tunnel`          | `forge deploy` / `forge tunnel`                                                                                                                                |
| `npm run truth:build`                        | Regenerate `seed/ground-truth.json` from `seed/northwind.yaml`                                                                                                 |
| `npm run fixture:build`                      | Regenerate `tests/fixtures/northwind.graph.json` (deterministic)                                                                                               |
| `npm run seed [-- --dry-run]`                | Create Northwind in PAY / NWPLAT / NWP as the six seed users (needs `.env`); `--profile`, `--spec`, and `--max-seconds N` to pause cleanly and resume on rerun |
| `npm run seed:verify`                        | Read Northwind back and check it against the spec; exits 1 on failure                                                                                          |
| `npm run seed -- --spec orbit`               | Same, for another spec (`seed/orbit.yaml`, the fresh-site Orbit team); every seed script takes `--spec` and `--profile`                                        |
| `npm run replay:build -- <repo> <from> <to>` | Rebuild `seed/replay.yaml` (Layer 3): a public repo's issue/PR structure, no text or usernames                                                                 |
| `npm run seed:refresh-dates`                 | Move seeded due dates so they are relative to today again                                                                                                      |
| `npm run reset -- --yes [--dry-run]`         | Delete only content labelled `understudy-seed` in the Northwind spaces                                                                                         |

CI runs lint, typecheck and tests on every push.

## Project layout

```
manifest.yml      Forge manifest
src/engine/       scoring, bus factor, PageRank, absence simulator (pure functions)
src/adapters/     GraphSource adapters: Teamwork Graph, REST, fixture
src/scan/         chunked scan job
src/llm/          retrieval, brief generation, citation check
src/actions/      Rovo / MCP action handlers
src/app/          Understudy page backend (resolvers, sample mode)
src/storage/      SQL migrations, scan store (SQL + KVS)
static/ui/        Understudy page (Custom UI)
skills/           rovo:skill sources (SKILL.md)
seed/             Northwind, Orbit, NREL and replay specs, ground truth, seed/verify/reset CLI, MANUAL_STEPS.md
eval/             evaluation, baselines, validation and Orbit runs (write the reports in docs/)
tests/            vitest tests + fixtures
assets/brand/     app icon (SVG source + PNG sizes) for the developer console
docs/             results, decisions, quality bar, data handling; screenshots in docs/img/
.github/          CI workflow
```

Project rules for contributors and coding agents are in [CLAUDE.md](../CLAUDE.md).

## Demo checklist

Before recording or a live demo:

1. `npm run seed:refresh-dates`: the seeded due dates were set relative to 3 Dec and drift
   (PAY-1 was "due in 9 days" at the seed and "due in 5 days" on 7 Dec).
2. `npm run seed:verify`: Northwind must read back as specified.
3. In PAY, open **Understudy** and press **Full rescan**, so the page shows today's numbers.

## Spike results

The Teamwork Graph spike is documented in [docs/spike-teamwork-graph.md](spike-teamwork-graph.md).

- All 14 curated queries we need work as the user on the demo site.
- Paging works, and `jiraWorkItemComments` accepts a long `since` window.
- REST and sample-snapshot fallbacks are documented for each query.

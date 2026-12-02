# CLAUDE.md — Understudy

**Current step:** Step 1B — seed Northwind

Step 1A is done (tag `step-1a-done`). Every step from here on must meet
[docs/quality-bar.md](docs/quality-bar.md).

## Project

**Understudy** is an Atlassian Forge app for Codegeist 2026 (category: Apps for Software Teams;
bonus: Best Teamwork Graph integration).

> "If someone's out tomorrow, who else knows their stuff?"

Understudy finds live work (Jira epics/work items, Confluence pages, goals) that only one person
really understands. It picks a backup ("understudy") using the Teamwork Graph, gets the backup's
consent, and drafts a cited handover, including the decisions made and why. Only after a lead
approves does it create Jira tasks. Surfaces: Jira project page, Jira issue panel, Confluence byline
badge, Rovo agent, and a `rovo:mcp` server.

Demo site: https://one-atlas-ozgd.atlassian.net (Rovo, Confluence, Goals and Teams enabled).

- The site came with sample data created by `provision-fy26-5-bot`. **Never use or modify it.**
  All test and seed data goes into new, separate spaces.
- The engine must **exclude bot/system accounts** from scoring.

## Core principles (apply to all code and copy)

1. **Score work, never people.** No screen ranks or scores individuals.
2. **AI drafts, humans approve.** Exactly one write action, always confirmed.
3. **Every number shows its reasons.**

## Rules

1. **Never invent Forge APIs, module keys, manifest fields or scopes.** Look everything up through
   the `forge` MCP server (Forge docs). If it isn't connected, stop and say so. When the docs and
   memory disagree, the docs win. Put a comment with the docs URL above any non-obvious API call.
2. **Language:** TypeScript (strict). **Tests:** vitest. **Lint/format:** eslint + prettier.
   Runtime: `nodejs24.x` (the Forge-recommended runtime per the manifest docs).
3. **Git:** Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `spike:`). Commit
   after every finished, working sub-task. Never commit broken builds to `main`. Push after every
   commit (`git push origin main`). At the end of each part, create and push an annotated tag
   (e.g. `step-1a-done`).
4. **Secrets:** never commit API tokens, test-account emails, credentials or `.env`. `.gitignore`
   covers `.env*` (except `.env.example`), `node_modules`, `dist`, `build`, `.forge*` and OS files.
   Check every diff for secrets before committing.
5. **Stop and ask** whenever a step needs the user: logging in, choosing or creating a site,
   approving an install or consent screen, creating accounts, anything needing credentials.
   **Never run `forge register`, `forge deploy` or `forge install`** — print the exact command and
   wait.
6. **Keep the README true.** Any commit that changes setup, scripts or status updates the README in
   the same commit.
7. Prefer small, readable modules. No dead code. Explain non-obvious logic in a short comment.

## Folder map

```
manifest.yml      Forge manifest (repo root)
src/engine/       graph sources, scoring, bus factor, PageRank
src/actions/      Rovo / MCP action handlers
src/scan/         scheduled scan + async consumers
src/llm/          retrieval, brief generation, citation check
src/spike/        throwaway spike code for Step 1
static/ui/        Custom UI (React) — later
seed/             local seed + reset scripts
tests/            vitest tests + fixtures
docs/             spike results, decisions, quality bar, architecture notes
```

## Key findings and decisions (Step 1A)

- The Teamwork Graph is **asUser only**. The graph scan is user-triggered and cached. The
  scheduled job refreshes REST data only and marks scores "stale since <date>". See
  [docs/decisions.md](docs/decisions.md) (D1, D2).
- All 14 curated queries work. Scopes, fallbacks and engine implications are in
  [docs/spike-teamwork-graph.md](docs/spike-teamwork-graph.md).
- A missing `read:graph:*` scope silently returns fewer rows. `tests/curated.test.ts` checks that
  every scope the catalog needs is declared in `manifest.yml`.
- Don't use UI Kit text inputs: they dropped keystrokes in the spike. Product UI is Custom UI +
  ADS (`ads-mcp`).
- The demo site has 21 bot-provisioned teams and 151 users. Keep bot-created content out of the
  seed and out of scoring.

## Deploying (the user runs these, never the agent)

```sh
forge deploy -e development                                   # code-only change
forge deploy -e development --approve MAJOR_VERSION_RULE      # after a scope/egress change
forge install --upgrade --site one-atlas-ozgd.atlassian.net --product jira -e development
```

## Scripts

`npm run build` (type-check `src/` as Forge bundles it) · `typecheck` (src + tests) · `lint` ·
`format` · `test` · `deploy` (`forge deploy`) · `tunnel` (`forge tunnel`) · `seed` / `reset`
(Step 1B).

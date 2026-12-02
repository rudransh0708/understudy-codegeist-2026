# CLAUDE.md — Understudy

**Current step:** Step 1A — repo foundations + Teamwork Graph spike (in progress)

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
docs/             spike results, decisions, architecture notes
```

## Scripts

`npm run build` (type-check `src/` as Forge bundles it) · `typecheck` (src + tests) · `lint` ·
`format` · `test` · `deploy` (`forge deploy`) · `tunnel` (`forge tunnel`) · `seed` / `reset`
(Step 1B).

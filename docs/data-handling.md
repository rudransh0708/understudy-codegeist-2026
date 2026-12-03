# Data handling

This page covers what Understudy reads, as whom, what it stores, and where data goes. It
describes the app as built today (Step 1B) and says which parts are planned. Planned parts are
checked against the Forge docs when they are built.

## Two separate things

|                | **The Forge app** (what customers install)             | **The seed scripts** (`seed/`, local developer tools)             |
| -------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| Runs on        | Atlassian Forge (Atlassian-hosted compute)             | The developer's own machine                                       |
| Talks to       | Atlassian only (Teamwork Graph, later Jira/Confluence) | The demo site's Jira/Confluence REST APIs, over HTTPS             |
| Authenticates  | As the signed-in user (`asUser`)                       | Six test accounts' API tokens, read from a local `.env`           |
| Credentials    | None held by the app                                   | Never committed, printed or logged. Error text has emails removed |
| Shipped to you | Yes                                                    | No. They only create the Northwind demo data                      |

## The seed scripts: tokens stay local

- `.env` holds `SITE_URL` and, per test account, a key, display name, email and API token.
  `.gitignore` excludes `.env*` (except `.env.example`, which has variable names only).
- The scripts send each token only to the configured Atlassian site, in the `Authorization`
  header of that account's own requests.
- Errors name missing variables, never their values. HTTP error bodies are redacted (emails
  removed) before printing.
- `seed/.state.json` is the scripts' local record of ids they created. It holds issue keys and
  ids, page ids and project ids, but no accounts or tokens. It is gitignored. The spike's
  generated expected values (`src/spike/northwind-expected.ts`) contain only those ids plus the
  fictional seed names.
- `npm run reset` deletes only content carrying the `understudy-seed` label inside the
  Northwind spaces. It refuses to run without `--yes`.

## The app: reads as the user, nothing leaves Atlassian

**What it reads (today: the spike page)**

- Teamwork Graph curated queries, called with `api.asUser().requestTeamworkGraph`. The Teamwork
  Graph is available to apps **as the user only**
  ([docs](https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/)), so the
  app sees exactly what the person using it may see, and nothing more.
- The scopes are read-only `read:graph:*` scopes for the object types the queries touch (users,
  teams, goals, goal updates, Atlassian projects, Jira work items/comments/spaces, Confluence
  pages/spaces). They are listed in [`manifest.yml`](../manifest.yml).
- The queries select display fields (keys, titles, names). They **never select user email**,
  and a test enforces this.

**Where it goes**

- The manifest declares **no `external` fetch permissions, no remotes, no Connect modules, no
  providers and no web triggers**. Forge blocks egress that is not declared, so no data can
  leave Atlassian.
- Nothing is stored yet. The spike keeps results in the browser page only.

**Planned (to be verified against the docs at each step)**

- **Step 2/3, cached scan.** Scores and their reasons will be cached in Forge storage, with a
  documented retention period.
- **Step 3, one write.** The app's only write is a Jira task created after a lead approves
  (idempotency key; principle "AI drafts, humans approve").
- **Step 3, handover drafts.** These will use the Forge LLM API. Step 1C measures its cost and
  checks whether it affects Runs on Atlassian eligibility before we rely on it.

## "Runs on Atlassian" eligibility

Per [Build Runs on Atlassian apps](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/),
an eligible app does not declare:

- external resource domains (except analytics without in-scope End-User Data),
- remotes,
- Connect modules,
- providers,
- dynamic web triggers.

It must also store data in data-residency-enabled Forge storage or in entity properties.

- **Today.** The manifest meets the declaration criteria, and the app stores nothing.
- **To confirm.** The developer runs `forge eligibility` after each deploy. The CLI also prints
  the result at deploy time. The result is recorded here.
- **Target.** Stay eligible. Any change that would add egress or remotes needs a decision in
  [decisions.md](decisions.md) first.

| Date | Deployed version | `forge eligibility` result |
| ---- | ---------------- | -------------------------- |
| —    | —                | not yet recorded           |

## Principles that limit what we compute

- **Score work, never people.** No screen ranks or scores individuals.
- **Not signals (R8).** Roles, permissions, followers, watchers and views are never knowledge
  signals.
- **No bots.** Bot and app accounts are excluded from scoring.

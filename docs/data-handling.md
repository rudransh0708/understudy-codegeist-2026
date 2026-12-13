# Privacy policy and data handling

The first part of this page is Understudy's **privacy policy**, in plain words. The rest is the
technical record behind it: what the app reads, as whom, what it stores, and where data goes.

## Privacy policy

_Last updated: 10 December 2026. Changes to this policy are visible in this file's history on
GitHub._

**Who we are.** Understudy is an Atlassian Forge app built by an independent developer for
Atlassian Codegeist 2026. Its source code is public: [rudransh0708/understudy-codegeist-2026](https://github.com/rudransh0708/understudy-codegeist-2026).
Questions and requests: [GitHub Issues](https://github.com/rudransh0708/understudy-codegeist-2026/issues). The repository is public, so please
don't put personal data or site details in an issue.

**What Understudy reads, and as whom.** When someone in your organization uses it, it reads your
team's Jira work items, comments, Confluence pages, Atlassian Teams and Goals **as that person**,
with their permissions, through Atlassian's Teamwork Graph and REST APIs. It never sees more
than the person using it can see.

**Access removed after a scan disappears from Understudy within 10 minutes.** A stored scan is
shown to each person filtered by their own Jira and Confluence access, and that check is cached
for 10 minutes per person (D13). So when someone loses access to a page or work item, it leaves
every surface (the Understudy page, the issue panel, the Confluence byline, briefs, Rovo and the
MCP tools) at the next check, at most 10 minutes later. A rescan is not needed.

**What it stores, and why.**

| What                                                                         | Why                                                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Atlassian account ids and display names of the people on the scanned work    | To say who knows what ("known only by Priya") and to suggest backups |
| Work item keys and titles, page titles, and who worked on them               | To rank work that only one person understands                        |
| Backups' yes/no answers, and handover plans (who, which item, when)          | So the person asked decides, and the lead can follow the plan        |
| Drafted handover briefs, with short quotes from the cited comments and pages | So a brief is not redrafted while its sources are unchanged          |
| A daily count of new AI briefs (a number)                                    | To cap AI cost at 50 new briefs per site per day                     |

It does **not** store email addresses, passwords or tokens, and it has no analytics or tracking.

**Where it is stored, and who can see it.** In Atlassian's Forge storage for your site (Forge SQL
and Key-Value Store), in your site's data-residency location. Nothing is sent outside Atlassian:
Understudy has no external servers and no egress ("Runs on Atlassian"). Briefs are drafted by
Atlassian-hosted AI (Forge LLM). Inside the app, each person only sees items they can open in
Jira and Confluence.

**Logs.** Atlassian gives the developer operational logs: query names, counts, timings and error
messages, never titles, comments or brief text. A site admin can turn log access off in
Atlassian Administration → Connected apps → Understudy → Details → Logs access.

**How long it is kept.**

- A scan is replaced by the next scan of the same project.
- Answers, plans and briefs are kept while the app is installed.
- When a person's Atlassian account is **closed**, Understudy erases every record that names
  them within about a week (it checks with Atlassian weekly).
- When a person **changes their name**, the stored name is updated in the same weekly check.
- On **uninstall**, Atlassian deletes all of the app's storage after a 28-day recovery window.
  Jira tasks the app created are ordinary Jira work items and stay.

**Your choices.** Anyone asked to be a backup can say no or step back at any time. A site admin
can uninstall the app, which deletes its data as above. For anything else, open an issue on
GitHub.

**Sharing.** We don't sell, share or transfer any data. The developer has no access to your
site's stored data, only to the operational logs above.

---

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
  ids, page ids and project ids, but no accounts or tokens. It is gitignored.
- `npm run reset` deletes only content carrying the `understudy-seed` label inside the
  Northwind spaces. It refuses to run without `--yes`.

## The app: reads as the user, nothing leaves Atlassian

**Step 5: the spike is gone.** The spike page, queue, weekly heartbeat and their code were
removed. On install or upgrade the app drops the `spike_scan` and `spike_plans` tables
(migrations v011, v012) and deletes every KVS key under `spike:` and the old per-call health
log `rovo:s7:`; the Rovo health check now keeps one record, `health:graph` (its last result:
graph ok or failed, request ids, duration). The sections below record what each step added.

**What it reads (from Step 1)**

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
- **Step 1C spikes store test records only**: KVS keys prefixed `spike:` (async results,
  heartbeat, lifecycle key names, cached-scan copies of the generated Northwind expected
  values) and one Forge SQL table, `spike_scan`. The lifecycle record holds event and context
  **key names only**, never values. No user content beyond those Northwind test values is
  stored.
- **Step 1C-ii** adds the read-only Jira scopes `read:jira-work` (one work item's fields and
  comments) and `read:jira-user` (the current user's own account id, to prove which identity an
  action runs as). It adds a Rovo agent with two actions, a `rovo:mcp` tool (read-only), and
  Forge LLMs. The LLM test sends PAY-1's fictional seed text to Atlassian-hosted Claude through
  `@forge/llm`. That is not external egress: it is the documented Runs on Atlassian path. The
  brief it returns is stored under `spike:llm:*`. The plan action writes one row per
  item/backup/day to the `spike_plans` table.
- Step 1C adds `storage:app` (KVS), the `sql` module, a queue consumer, a `fiveMinute`
  scheduled trigger (reduced to weekly after the test), a lifecycle `trigger`, a
  `jira:globalPage` (Custom UI), and the CSP entry `content.styles: unsafe-inline`. None is
  egress; still no `external` permissions.

**Planned (to be verified against the docs at each step)**

- **Step 2, cached scan (built).** No new scope, egress or module type. The `jira:projectPage`
  becomes the Custom UI "Understudy" page. The UI Kit spike page moves to the one allowed
  `jira:globalPage`, replacing the finished S5 Custom UI spike. Stored, all in Forge storage:
  - Forge SQL: per scan, the phase-1 discovery (team, members' account ids and display
    names, item titles) and one row per scanned item (edges and comment text). Per viewer and
    project: the latest report and one row per ranked item.
    Since D15 (10 Dec) the stored report also carries the first good scan's date and its
    fragility load (one number), for the team coverage line. No new key, no egress.
  - KVS: the scan state per viewer and project, the overload-cap setting per project, and the
    sample-mode flag. Since D14 (9 Dec), also each work item's goal links (goal ids and names)
    per viewer, `goals:<viewer>:<itemId>`, used for 24 h, so rescans don't query Atlassian
    Goals for every item. Per viewer because goal visibility is per user. No egress.
  - Retention: a finished scan deletes the previous scan's rows, and an abandoned scan's rows
    go when the next one starts. The latest report is kept until the next scan, or until
    uninstall removes the app's storage.
  - Scans are keyed by viewer, so no one sees a cache built from another person's permissions
    (D1).
  - Confluence page comments and REST page discovery need `read:page:confluence` and
    `read:comment:confluence`, which are not declared. Without them those calls fail, and the
    scan logs the failure as a fallback reason. Both arrive in one major upgrade in Step 4 (D9).
- **Step 3, PICK, consent, briefs and the one write (built).** No new scope, egress or module
  type: the Rovo action handlers moved from `src/spike` to `src/actions`. Stored in Forge SQL:
  - `consents`: per project, item and person, the current state (requested, pledged, trained,
    declined, expired) with the item key and title, who asked and when.
  - `consent_events`: every change, with the actor's account id and the time. Append-only.
  - `handover_plans`: the one write. Key `(issueKey, backupAccountId, date)`; the backup's
    name, the plan steps, the brief id, the requester's account id and the time.
  - `briefs`: the brief, the dropped decisions and why, the model's raw output, tokens and
    cost, keyed by item and a hash of its sources.
  - The scan's report rows now also hold each high or medium item's top-5 pick (names, reasons,
    open-item counts) and the previous F and K.
  - Forge LLM: generating a brief sends the item's title, description, child items and their
    comments (with author display names) to Atlassian-hosted Claude through `@forge/llm`, the
    Runs on Atlassian path. Nothing is sent until someone presses "Generate brief".
  - The Rovo action `get_backup_for_item` makes one live graph read as the invoker and keeps
    only the last result (ok or failed, comment count, request ids, time) in KVS under
    `health:graph`, overwritten each time. No tokens and no comment text. (The older
    `rovo:s7:*` and `spike:*` records are deleted on install and upgrade.)
  - A degraded scan (graph calls failed) is not kept: only its time, its reason and its source
    counts are stored with the last good report.
  - Retention: until uninstall removes the app's storage. Consent rows are only answerable by
    the person they name.
- **Step 4, the plan in Jira (built 8 Dec).** After the plan row, one Jira item, as the
  confirming user (`write:jira-work`, from the v6.0.0 upgrade): a child task of an epic, a
  sub-task of a story or task, or a comment as the fallback. Reads before writing (all
  `read:jira-work`): the item's type, the project's create metadata, JQL searches for the
  plan's label `understudy-plan-<12 hex of sha256(plan key)>` and the open handover label
  `understudy-handover-<item key>-<8 hex of sha256(backup accountId)>`, and the status of any
  Jira item an earlier plan for the same item and backup recorded. An open one is linked, not
  duplicated (one open handover per item and backup, across days). Each write is confirmed. The
  outcome (state, kind, issue key, Jira's error) is stored on the plan row. Nothing else in
  Jira or Confluence is written.
- **Step 4, briefs read the linked page.** At brief time, as the viewer: `GET
/wiki/api/v2/pages/{id}?body-format=atlas_doc_format` (`read:page:confluence`). The page body
  is sent to Forge LLM with the rest of the brief input and is not stored; only the brief
  (with page-section citations) is. Page comments now carry their text
  (`body-format=atlas_doc_format`), and the brief also reads them live at brief time
  (`read:comment:confluence`), so scans stored before the fix still give citable comments;
  scoring never reads comment text.

### Step 4: the one major upgrade (what it adds, and why each scope)

Three scopes, nothing else. Each is the one the operation's OpenAPI entry names (forge MCP
`get-api-required-scopes`); none has a narrower alternative.

| Scope                     | Operation                                     | Why, and why nothing narrower                                                                                                                                      |
| ------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `read:page:confluence`    | `GET /wiki/api/v2/pages/{id}` (body)          | The brief needs the linked page's text ("Decisions & why", the retry cap). The graph gives the page and its contributors, not its body. Granular only; no classic. |
| `read:comment:confluence` | `GET /wiki/api/v2/pages/{id}/footer-comments` | Page comments as brief sources and knowledge signals. `read:page:confluence` does not cover comments. Granular only.                                               |
| `write:jira-work`         | `POST /rest/api/3/issue`                      | The one write in Jira (Part D). Classic, as the tool recommends; the granular alternatives (`write:issue:jira` and others) are Beta. Nothing read-write narrower.  |

**New data read:** the body and footer comments of Confluence pages that a scanned work item
links to, read **as the user** (`asUser`), so only pages that person may open.
**New data written:** one Jira artifact per handover plan, only after a lead confirms (Part D;
its form, sub-task or comment, is still open). No Confluence writes.
**Stored:** page text is used to build the brief and is not stored on its own. The brief (with
its quoted citations) is stored in the existing `briefs` table, keyed by a hash of its sources,
and replaced when the sources change. The plan row gains the Jira key it created. Retention is
unchanged: app data lives in Forge SQL (data-residency enabled) until the app is uninstalled.

**Modules, no major version:** `jira:issueContext` (issue panel) and
`confluence:contentBylineItem` (page byline), built in Part C, read only the viewer's cached
scan. Adding modules and
declaring Confluence as an optional app (`compatibility`) are minor changes
([App versions](https://developer.atlassian.com/platform/forge/versions/),
[multi-app versioning table](https://developer.atlassian.com/platform/forge/migrating-a-forge-app-to-support-multiple-atlassian-apps/)).
Jira stays the required app, so storage and data residency follow the Jira installation, and
the installation ID (and the SQL store) is shared with Confluence. No egress: neither module
declares an icon URL.

### Part A live (v6.0.0, 8 Dec)

After the deploy, the Jira upgrade and the Confluence install:

- `forge eligibility`: v6.0.0 on development is eligible.
- Graph probe 3/3 ok and the Northwind check 18 PASS, 0 FAIL: the graph survived the major
  upgrade; no permission re-save was needed.
- Full PAY rescan: good, not degraded. 183 signals: 134 graph · 49 REST (fields not in the
  graph) · 0 fallbacks (graph share 73%), 2 from backups' consent, 128 requests. Page comments
  (8) now come from Confluence REST (they failed with "Authentication Required" before the
  scopes); no curated query returns Confluence comments, so this is a documented REST
  supplement, not a fallback.
- **Side effect, as designed:** with page comments counted, Lena is flagged as a broadcaster
  (R1: she only comments, on most of the team's work). This matches the seed and the ground
  truth (`broadcaster: true` for Lena only), which were not changed. The eval now checks
  broadcasters exactly, with page comments included in the fixture: PASS
  ([evaluation.md](evaluation.md)). Her two comments on "Retry backoff design" stay dampened,
  so the page remains known only by Priya.
- Linked work items in other spaces are fetched through one REST supplement (JQL `id in (…)`,
  at most 100), logged as "linked work items in other spaces" ([parity.md](parity.md)).

## "Runs on Atlassian" eligibility

Per [Build Runs on Atlassian apps](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/),
an eligible app does not declare:

- external resource domains (except analytics without in-scope End-User Data),
- remotes,
- Connect modules,
- providers,
- dynamic web triggers.

It must also store data in data-residency-enabled Forge storage or in entity properties.

**Result: eligible.** Every deployed version, 3.1.0 through **6.8.0** in **development** and
**2.0.0** in **production** (the first production deploy, 10 Dec), checked with
`forge eligibility` (table below). 5.0.0 is the first version with the
Rovo agent, actions, `rovo:mcp` and the `llm` module. The 4.0.0 output, for example:

> The version of your app [4.0.0] that's deployed to [development] is eligible for the Runs on
> Atlassian program.

4.0.0 is the first version with Forge SQL, KVS, an async consumer, a scheduled trigger, a
lifecycle trigger, a Custom UI global page and the `content.styles` CSP entry.

In plain words: the app uses no Forge Remote and sends no data outside Atlassian. All of its data
is stored and processed on Atlassian's platform.

**This is a constraint we keep, not a one-off result.**

- Every deployed version must pass `forge eligibility`
  ([quality bar](quality-bar.md) item 9).
- Before adding any module, permission, egress or external fetch, we check the Forge docs for
  its effect on eligibility. Anything that would break eligibility needs the project owner's
  approval and a decision in [decisions.md](decisions.md) first.

| Date       | Version | Environment | `forge eligibility` result                                                             |
| ---------- | ------- | ----------- | -------------------------------------------------------------------------------------- |
| 2026-12-03 | 3.1.0   | development | Eligible                                                                               |
| 2026-12-03 | 3.2.0   | development | Eligible                                                                               |
| 2026-12-03 | 4.0.0   | development | Eligible                                                                               |
| 2026-12-03 | 4.1.0   | development | Eligible                                                                               |
| 2026-12-04 | 5.0.0   | development | Eligible                                                                               |
| 2026-12-04 | 5.1.0   | development | Eligible                                                                               |
| 2026-12-04 | 5.2.0   | development | Eligible                                                                               |
| 2026-12-04 | 5.3.0   | development | Eligible (diagnostic build without `rovo:mcp` / `app.rovo`)                            |
| 2026-12-07 | 5.5.0   | development | Eligible (Step 2: Custom UI project page, spike as global page, scan tables)           |
| 2026-12-07 | 5.6.0   | development | Eligible (Step 2: linked docs on their item, K from knowledge edges only)              |
| 2026-12-08 | 5.7.0   | development | Eligible (Step 3: PICK, consent, briefs, the one write; Rovo handlers moved)           |
| 2026-12-08 | 5.8.0   | development | Eligible (Step 3: degraded scans, graph retries, cited open questions)                 |
| 2026-12-08 | 5.10.0  | development | Eligible (Step 3: rate-limit pacing, multi-id citations, live brief replay)            |
| 2026-12-08 | 6.0.0   | development | Eligible (Step 4 Part A: the one major upgrade, Confluence + `write:jira-work`)        |
| 2026-12-09 | 6.3.0   | development | Eligible (Step 4: surfaces, Jira handover, Rovo skill + MCP tools, "Ask someone else") |
| 2026-12-09 | 6.4.0   | development | Eligible (Step 4: consent covers the plan's docs; one workload and new-to-work rule)   |
| 2026-12-10 | 6.8.0   | development | Eligible (Step 5: D15 coverage, P1 scan cost, D16 brief cap)                           |
| 2026-12-10 | 2.0.0   | production  | Eligible (first production deploy, for the "Sharing" link)                             |

### Planned modules (Step 1C onward): what the docs say

The eligibility rules exclude only external resource domains (non-analytics), remotes, Connect
modules, providers, dynamic web triggers, and storage without data residency. None of the
modules below is on that list. Where the docs **state** compatibility, it is marked
"Documented". "Verified" means a deployed version containing it passed `forge eligibility`.
Where we only infer it from the rules, it is marked "By the rules", and the
Step 1C spike confirms it with `forge eligibility` after deploying.

| Planned                                                                         | Status                       | Source and notes                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forge LLM (`@forge/llm`)                                                        | **Verified**                 | "Apps using this API are badged as Runs on Atlassian" ([Forge LLMs API](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/)). Deployed in v5.0.0, eligible. Adding it is a major version upgrade that needs admin approval.                                                                                                                                                                                                                    |
| Forge SQL                                                                       | **Documented**               | Every persistent Forge hosted storage capability is data-residency enabled ([Data residency](https://developer.atlassian.com/platform/forge/data-residency/)), which the rules require ([Runs on Atlassian apps](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/)). The docs warn that eligibility checks can be inaccurate for apps that adopted EAP/Preview Forge SQL until they redeploy.                                                          |
| Key-Value Store (KVS)                                                           | **Documented**               | Same data-residency source as Forge SQL.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `rovo:agent`, `action`, `rovo:skill`                                            | **Verified** (agent, action) | Agent and actions deployed in v5.0.0, which `forge eligibility` reports eligible ([Rovo modules](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-index/)). `rovo:skill` (Preview) added in Step 4 Part E (no scopes of its own, per the module docs); verified in v6.3.0 and v6.4.0, both eligible.                                                                                                                                           |
| `rovo:mcp`                                                                      | **Verified**                 | Deployed in v5.0.0 and v5.1.0, which `forge eligibility` reports eligible. External MCP clients (`https://mcp.atlassian.com/forge/<appId>`) need an admin to turn on **Enable tools** in Connected apps → the app → Details → Tools. It is reachable without sharing (S9, [spike-1c.md](spike-1c.md)). Distribution status is not a Runs on Atlassian criterion ([Runs on Atlassian apps](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/)). Preview. |
| Async events (queue + consumer)                                                 | **Verified**                 | Forge-hosted functions; not on the exclusion list. Deployed in v4.0.0, which `forge eligibility` reports eligible.                                                                                                                                                                                                                                                                                                                                                           |
| `scheduledTrigger`                                                              | **Verified**                 | Forge-hosted; not a web trigger. Deployed in v4.0.0, which `forge eligibility` reports eligible. Re-added for D17 (weekly personal data report): to be re-checked after deploy.                                                                                                                                                                                                                                                                                              |
| `trigger` on the installed lifecycle event (sample mode)                        | **Verified**                 | `avi:forge:installed:app` and `avi:forge:upgraded:app`. Deployed in v4.0.0, which `forge eligibility` reports eligible.                                                                                                                                                                                                                                                                                                                                                      |
| `jira:issueContext`, `confluence:contentBylineItem`, Confluence as optional app | By the rules                 | UI modules hosted on Forge, no icon URL (so no image egress). Not on the exclusion list ([Runs on Atlassian apps](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/)). Step 4 deploy confirms.                                                                                                                                                                                                                                                          |
| Web triggers (if ever needed)                                                   | Conditional                  | Only `static` web triggers are eligible ([Web trigger](https://developer.atlassian.com/platform/forge/manifest-reference/modules/web-trigger/)). Not planned.                                                                                                                                                                                                                                                                                                                |
| `rovo:agentConnector`                                                           | Avoid                        | Integrates agents hosted on external infrastructure. Not planned.                                                                                                                                                                                                                                                                                                                                                                                                            |

## Principles that limit what we compute

- **Score work, never people.** No screen ranks or scores individuals.
- **Not signals (R8).** Roles, permissions, followers, watchers and views are never knowledge
  signals.
- **No bots.** Bot and app accounts are excluded from scoring.

## What Understudy records, and what happens on uninstall (verified 10 Dec)

The wording below is what the README, Devpost and the Distribution form say. Each line is
checked against the code or the Forge docs.

- **No telemetry or analytics.** The app has no analytics code, no tracking and no egress
  (`forge eligibility`: eligible). The browser keeps one flag in local storage, "welcome strip
  dismissed", which never leaves the browser.
- **What Atlassian's platform gives us, the developer.**
  - **App logs.** Our functions log operational lines only: Teamwork Graph query names, row
    and page counts, timings and error messages (`src/adapters/twg/paging.ts`,
    `src/app/lifecycle.ts`, `src/app/byline.ts`). Never titles, comment text or brief text.
    Log sharing with the developer is on by default at install; a site admin can turn it off
    in Atlassian Administration → Connected apps → the app → Details → Logs access
    ([Access app logs](https://developer.atlassian.com/platform/forge/access-app-logs/)).
  - **Usage metrics** the Forge platform keeps for billing and monitoring (invocations,
    errors, durations, LLM tokens) in the developer console
    ([Forge pricing](https://developer.atlassian.com/platform/forge/forge-platform-pricing/)).
- **Where data lives.** Scans, consent answers, plans, briefs and settings are in Forge-hosted
  storage (KVS and Forge SQL) on the site's Atlassian cloud, in the host app's data-residency
  location ([data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/)).
  Briefs are drafted by Atlassian-hosted models (Forge LLM).
- **On uninstall.** Forge-hosted storage is **soft-deleted, kept for 28 days** (a recovery
  request is possible within 21 days through Atlassian support), then destroyed under
  Atlassian's retention policy. Reinstalling starts a new, empty installation
  ([data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/),
  [recover an installation](https://developer.atlassian.com/platform/forge/recover-app-installation/)).
  Jira tasks the app created are ordinary Jira work items and stay.
- **D16 counter.** KVS `llm:briefs:<YYYY-MM-DD>`: the number of new AI briefs drafted on the
  site that UTC day (a number only), for the daily cap.

**Plain version (Distribution form, README, Devpost):**

> Understudy keeps its data (scans, backups' answers, handover plans and briefs) in Atlassian's
> Forge storage for your site, and sends nothing outside Atlassian. Briefs are drafted by
> Atlassian-hosted AI. The app has no analytics or tracking. Atlassian gives the developer
> operational logs (query names, counts, timings and error messages; never titles, comments or brief text) unless an admin
> turns log access off. On uninstall, Atlassian deletes the app's storage after a 28-day
> recovery window; Jira tasks it created stay.

## Personal data: what Atlassian requires, and what Understudy does (D17, 10 Dec)

The Distribution form asks "Does your app store personal data?" (Yes if the app stores personal
data tied to user references like accountId, or caches data longer than 24 hours). **Answer:
Yes.** Understudy stores account ids and display names in scans, consents, plans and briefs,
for longer than 24 hours.

What Atlassian's [user privacy guide](https://developer.atlassian.com/cloud/jira/platform/user-privacy-developer-guide/)
requires of an app that stores personal data, and how Understudy meets each:

| Requirement                                                                                             | Understudy                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Report every stored accountId with the Personal data reporting API, every cycle period (default 7 days) | Weekly `scheduledTrigger` `understudy-personal-data` → `privacy.reportPersonalData` ([Privacy API](https://developer.atlassian.com/platform/forge/runtime-reference/privacy-api/)), as the app; batches of 90 by the helper |
| Never report `unknown`                                                                                  | `isAccountId` excludes it (and the sample's fake people)                                                                                                                                                                    |
| `closed` → erase the account's personal data                                                            | Every record naming the account is deleted: whole stored reports (and their scan data and scan state), answers and their history, plans, briefs, and the account's own KVS caches. The next scan rebuilds without them      |
| `updated` → update or erase                                                                             | The new display name is read (`GET /rest/api/3/user`, `read:jira-user`, as the app) and rewritten in place wherever the account's data is stored, including sentences ("known only by …"), as whole words                   |
| Track the age of the data; report the oldest                                                            | Each account's oldest stored time (scan, answer, plan), or its last name refresh if later (KVS `privacy:refreshed`)                                                                                                         |
| Store in places only the app can read (no entity properties)                                            | Forge SQL and KVS only                                                                                                                                                                                                      |
| Erase when uninstalled                                                                                  | Forge deletes app storage after 28 days                                                                                                                                                                                     |
| Right to be informed                                                                                    | The privacy policy at the top of this page                                                                                                                                                                                  |

Logs from the weekly job contain counts only. Tests: `tests/personal-data.test.ts`.

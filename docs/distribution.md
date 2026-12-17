# Distribution (Step 5 Part D)

How judges get Understudy, which site the video and the judge login use, the MCP end check (S9),
and what must pass before we record. Facts are from the Forge docs (linked) or marked
**unverified** until a live run on our sites confirms them.

## 1. Production and the sharing link

- **Production deploy.** `forge deploy -e production`. Production never expires, unlike
  development, which is deleted 90 days after the last deploy from 1 Feb 2027
  ([TTL](https://developer.atlassian.com/platform/forge/deployment-time-to-live/)).
- **Sharing.** Developer console → app → **Distribution** → Distribution controls → **Edit** →
  **Sharing** → app details → choose the Atlassian apps → Save → copy the install link
  ([distribute](https://developer.atlassian.com/platform/forge/distribute-your-apps/)).
  - **"Sharing", not "Sharing within organization"**: only "Sharing" lets people outside our
    organization install (judges).
  - **Jira only.** Ticking Jira and Confluence would restrict the link to sites that run both.
    Confluence is optional for us (D-manifest: `confluence.required: false`).
- **Who can install.** A site admin, and because of the `read:graph:*` scopes an
  **organization admin** ([TWG limits](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/)).
  The person who creates a site is its org admin.
- **What the install screen asks for, and why** (README "Try it"):

  | Asks for                                                                                                 | Why                                                                   |
  | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
  | Read Teamwork Graph: users, teams, goals, projects, work items, comments, pages, spaces (`read:graph:*`) | FIND and PICK: who worked on what, as the viewer, never as the app    |
  | Read Jira work and users (`read:jira-work`, `read:jira-user`)                                            | Fields the graph lacks (parent, priority, links), the brief's sources |
  | Read Confluence pages and comments                                                                       | Brief citations from linked pages                                     |
  | Write Jira work (`write:jira-work`)                                                                      | The one write: a handover task, only after a lead confirms            |
  | App storage (`storage:app`) and Forge SQL                                                                | Scans, consent answers, plans, briefs                                 |
  | Atlassian-hosted AI models (Forge LLM, Claude)                                                           | Drafting the brief; admins are told at install                        |

- **After submission.** Minor versions reach every install automatically. A new scope would wait
  for each judge's admin, so **no scope changes after 21 Dec**.
- **`app.rovo` metadata**, required for `rovo:mcp` apps from 5 Jan 2027, is already in the
  manifest.

### Distribution form (fields read live, 10 Dec)

The form has no name or description fields (those come from the app itself). Its fields, and our
answers:

| Field                                   | Answer                                                                                                                                                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Distribution status                     | **Sharing** (with anyone), not "within organization" or "not sharing"                                                                                                                                                                                |
| Company / Department                    | `Independent developer · Codegeist 2026` (suggested; no personal name needed)                                                                                                                                                                        |
| Customer support contact (email or URL) | `https://github.com/rudransh0708/understudy-codegeist-2026/issues`                                                                                                                                                                                   |
| Privacy policy (URL)                    | `https://github.com/rudransh0708/understudy-codegeist-2026/blob/main/docs/data-handling.md#privacy-policy`                                                                                                                                           |
| Terms of service (URL)                  | `https://github.com/rudransh0708/understudy-codegeist-2026/blob/main/TERMS.md`                                                                                                                                                                       |
| Does your app store personal data?      | **Yes**: account ids and names in scans, answers, plans and briefs, kept over 24 h. Handled by the weekly personal data report (D17, [data-handling.md](data-handling.md#personal-data-what-atlassian-requires-and-what-understudy-does-d17-10-dec)) |

The installation section of the form already says Understudy is **"installed on Jira"** and
**"can also be connected to Confluence"**: Jira is the required app, Confluence optional, as the
manifest declares. That answers the open question below about adding Confluence after a
Jira-only install: it is offered as a connection of the same installation.

**Before pasting the URLs:** Issues must be enabled on the GitHub repo (Settings → General →
Features → Issues), and the D17 commit must be pushed so the policy and terms pages exist.

### Name and icon on the install page (10 Dec)

The install page showed "understudy" (lowercase, the name given at `forge register`) and a
placeholder orange "U".

- **Name:** developer console → Understudy → **Settings** → app name → `Understudy`. The console
  docs: the app name "can be changed in **Settings**"
  ([Manage your apps](https://developer.atlassian.com/platform/forge/manage-your-apps/)). The
  names people see inside Jira come from the manifest `title`s, already "Understudy".
- **Icon:** the files are in `assets/brand/`: `understudy-icon.svg` (source) and PNGs at 16, 32,
  64, 128, 144, 256 and 512 px. If **Settings** has an icon or logo upload, use
  `understudy-icon-512.png`, or the size the field asks for. **Unverified:** the Forge docs we
  searched don't describe an app-level icon upload, so have the browser assistant read the
  Settings fields. The Jira tab icon is separate (manifest `icon: icon.svg`, already set).

## 2. What judges' sites have (research, 10 Dec)

| Question                                              | Finding                                                                                                                                                                                                                                                                                                                                    | Source                                                                                                                                                                                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site Codegeist points entrants to                     | "Grab your free Atlassian Cloud developer site"                                                                                                                                                                                                                                                                                            | [Codegeist 2026 announcement](https://community.developer.atlassian.com/t/heads-up-developers-codegeist-2026-is-officially-open/103506)                                                                                                                    |
| Judges test how                                       | From the **installation link**, in their own test environment, with our setup instructions; videos past 5 min may not be watched                                                                                                                                                                                                           | [Devpost rules](https://codegeist2026.devpost.com/rules) (via search excerpts; the page refused our fetch — re-read it before submitting)                                                                                                                  |
| Rovo on a free developer site                         | **Included (tested 10 Dec).** On understudy-judge-test, a brand-new free developer site with the production install, the Understudy agent was listed and answered from the sample. This contradicts a dev community reply (23 Nov: "does not include Rovo"), which was wrong or is outdated. The MCP "Enable tools" toggle there: to check | [community thread](https://community.developer.atlassian.com/t/rovo-agents-chat-not-appearing-on-new-cloud-developer-bundle-site-cant-test-forge-rovo-agent-rovo-mcp-app-for-codegeist/104157), [Rovo licensing](https://www.atlassian.com/licensing/rovo) |
| Demo development site                                 | `forge site provision`: enterprise Jira, Confluence, JSM **and Rovo**, with **realistic seeded data**; **90 days**; one active per developer                                                                                                                                                                                               | [Provision a demo site](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/)                                                                                                                                                 |
| Teamwork Graph, Teams, Goals on a free developer site | **Unverified.** The TWG API needs only a Jira/Confluence install and an org admin; whether a free site's graph and Goals are populated is what the fresh-site run will show                                                                                                                                                                | fresh-site run                                                                                                                                                                                                                                             |
| Adding Confluence after a Jira-only install           | Docs: optional apps "can be connected … after it has been installed in the required Atlassian app" (same installation id). **Confirmed 10 Dec** on the Distribution form: "installed on Jira", "can also be connected to Confluence". The fresh-site run records the admin's clicks                                                        | [App compatibility](https://developer.atlassian.com/platform/forge/app-compatibility/)                                                                                                                                                                     |
| Briefs reading Confluence from a Jira-only install    | **Unverified**: our demo site has both installs. Fresh-site run: brief on KAN-1 (both installed there, 10 Dec)                                                                                                                                                                                                                             | fresh-site run                                                                                                                                                                                                                                             |
| AI cost                                               | Forge LLM is billed to **us** (no free allowance; ~$0.006–0.017 per brief measured). Rovo credits for the agent are paid by the judge's org                                                                                                                                                                                                | [Forge LLM pricing](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api-pricing/), [Forge pricing FAQ](https://developer.atlassian.com/platform/forge/forge-platform-pricing/)                                                 |
| Users                                                 | Cloud Free: up to 10 users. The developer bundle is "free forever" standard editions, unsupported, and "may be deleted at any time"; its user cap is **unverified**                                                                                                                                                                        | [Cloud licensing](https://www.atlassian.com/licensing/cloud)                                                                                                                                                                                               |

**Consequence (revised 10 Dec).** A judge on a free developer site **has Rovo**, so the agent can
be judged there. What their site lacks is history: the judge login stays the fast path, with a
real team's months of work.

## 3. Which site for the video and the judge login

The 10 Dec Plan A (a fresh site with a production install, Orbit then Northwind, used for the
video) needs a site with Rovo and no bot data. Research says that doesn't exist for free: a free
developer site has no Rovo, and a Forge demo site comes with seeded sample data (our current
site is one: the "provision-fy26-5-bot" data). So:

- **Fresh developer site + production install = the judge test (Orbit).** It is exactly what
  a judge has. _10 Dec: it has Rovo after all, which reopens Plan A (§3c)._
- **Video and judge login: one of these (your call):**
  - **Plan B: the current site on development.** Nothing to rebuild; "(DEVELOPMENT)" shows once
    in the video. C1–C4 cleanup with your approval.
  - **Plan C: the current site on production.** No badge; Rovo, graph and Northwind are already
    there. Needs `forge uninstall` of development on that site (your approval: it deletes the dev
    install's scans, consents, plans and briefs; Jira and Confluence content, including
    PAY-41, stays), then a production install and the demo state rebuilt (section 6). Same
    90-day demo-site expiry either way: check when the site expires.

**Decided (10 Dec): Plan C**, only after all three gates:

1. the Orbit run on a fresh developer site with the production install passes
   ([fresh-site.md](fresh-site.md));
2. the current site's expiry is confirmed to be after **3 Feb 2027** (§3a);
3. an explicit yes from the project owner right before any `forge uninstall`.

**Fallback: Plan B** (keep the dev install; "(DEVELOPMENT)" shown once in the video).

### 3a. Checking the current site's expiry

Forge demo sites are active for 90 days by default
([demo sites](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/)).

- Run `forge site provision`. If you already have an active demo site, it **prints that site
  with its expiry date** and provisions nothing. If it prints `one-atlas-ozgd`, the date shown
  is the answer.
- If it prints a different site or starts provisioning, the current site wasn't provisioned
  from your CLI. Press Ctrl+C (provisioning carries on in the background and only uses your one
  demo-site slot). Then look for an end date in Atlassian Administration for the site
  (**unverified** where it appears: Billing / subscriptions), or ask whoever provisioned it.
- **Never run `forge site deactivate`**: it would deactivate the demo site.

### 3b. Plan C runbook

**Lost vs kept when the development installation is removed from the current site:**

| Lost (the dev installation's Forge storage; soft-deleted, recoverable for 21 days only via support, then deleted) | Kept (site content)                                          |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Scans and reports (and the D15 baseline)                                                                          | All Northwind Jira work items, comments, links and due dates |
| Consent records (Sam's pledge and "trained")                                                                      | Confluence space NWP: 8 pages, comments, edits               |
| Handover plan rows and drafted briefs                                                                             | PAY-41 and its label (an ordinary Jira work item)            |
| Settings (overload cap), goal and visibility caches, the graph health record, the D16 counter                     | Atlassian Teams, the goal, its update and its links          |
| The MCP **Tools** toggle (set per installation)                                                                   | The six accounts, the judge account and their permissions    |

**Order and dates** (today 10 Dec):

| When      | Step                                                                             | Command or action                                                                                                                                                                   | Done when                                                                               |
| --------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ≤ 12 Dec  | Gate 1: Orbit run                                                                | [fresh-site.md](fresh-site.md)                                                                                                                                                      | every row passes, or misses accepted                                                    |
| ≤ 12 Dec  | Gate 2: expiry                                                                   | §3a                                                                                                                                                                                 | after 3 Feb 2027                                                                        |
| 13 Dec    | Gate 3: explicit yes                                                             | —                                                                                                                                                                                   | written yes in the session                                                              |
| 13 Dec    | Uninstall dev, Confluence first (the optional app), then Jira (the required app) | `forge uninstall --site one-atlas-ozgd.atlassian.net --product confluence -e development`, then `forge uninstall --site one-atlas-ozgd.atlassian.net --product jira -e development` | `forge install list` shows no development installation on the site                      |
| 13 Dec    | Install production, Jira then Confluence                                         | `forge install --site one-atlas-ozgd.atlassian.net --product jira -e production`, then `forge install --site one-atlas-ozgd.atlassian.net --product confluence -e production`       | Connected apps shows "understudy" with no "(DEVELOPMENT)"                               |
| 13 Dec    | Re-enable MCP Tools; check log access                                            | Connected apps → understudy → Details → Tools → Enable tools (both)                                                                                                                 | toggle on                                                                               |
| 13 Dec    | Dates and data                                                                   | `npm run seed:refresh-dates`, then `npm run seed:verify`                                                                                                                            | 18/18                                                                                   |
| 13 Dec    | **First full scan (the D15 baseline)**                                           | PAY → Understudy → Scan your own team                                                                                                                                               | Billing retries on top, "known only by Priya"; coverage line without a percentage       |
| 13 Dec    | Ask Sam; Sam pledges; create the plan                                            | lead → Ask Sam; Sam → Requests for me → Yes; lead → Create handover plan → confirm                                                                                                  | a Jira task under PAY-1, or PAY-41 linked while it is open                              |
| 14–16 Dec | Sam marks the plan done                                                          | Sam → Plans → Mark plan done                                                                                                                                                        | "trained"                                                                               |
| 14–16 Dec | **Full rescan on a later day**                                                   | PAY → Full rescan                                                                                                                                                                   | PAY-1 "was …" lower; coverage "… 1 handover plan done · fragility down X% since 13 Dec" |
| 14–16 Dec | Re-test before recording                                                         | §7                                                                                                                                                                                  | all pass                                                                                |
| ≥ 17 Dec  | Record                                                                           | `npm run seed:refresh-dates`, then a Full rescan the same day                                                                                                                       | the video's numbers are today's; the baseline stays 13 Dec                              |

**PAY-41.** While PAY-41 is open, a new plan for PAY-1 and Sam links it instead of creating a
second task (by design, never a duplicate). To show a new task being created on camera, move
PAY-41 to Done by hand before 13 Dec. That is a manual Jira change: the project owner's call.

**If anything fails:** stop and fall back to Plan B. Plan B needs a dev install, so reinstall
development (`forge install --site one-atlas-ozgd.atlassian.net --product jira -e development`,
then Confluence), and rebuild the demo state the same way (§6b).

### 3c. Plan A on understudy-judge-test (reopened 10 Dec)

The fresh developer site has **production 2.1.0** installed on Jira and Confluence, **Rovo**, and
**no bot data**: everything Plan A needed. If the Orbit scan proves the graph works there,
Northwind can be seeded onto it and used for the video and judge login. **No `forge uninstall`
anywhere**; the old demo site keeps its dev install as a fallback.

**Choose Plan A if all of these hold after the Orbit run** (otherwise Plan C as gated above):

| Gate                | Where it shows                                                         | Needed                                                                                              |
| ------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| A1. The graph works | Orbit scan: Data sources line                                          | a graph share above 0%, no degraded scan                                                            |
| A2. Atlassian Teams | Orbit: the "using the project's people" note absent once a team exists | Teams can be created (Northwind's PICK uses same-team)                                              |
| A3. Goals           | Can you create a goal at `/goals`?                                     | yes (seed:verify has goal checks; without Goals they fail and importance loses one factor)          |
| A4. Seats           | Atlassian Administration → the site → Billing / Users                  | room for 10 people: you, Blair, Casey, the six Northwind accounts and the judge account             |
| A5. Site lifetime   | Administration → the site                                              | no end date before 3 Feb 2027 (developer sites are "free forever" but "may be deleted at any time") |
| A6. MCP             | Connected apps → Understudy → Details → Tools                          | the **Enable tools** toggle exists                                                                  |

**Rebuild steps (≈ 2 h, most of it waiting), with dates:**

| When           | Step                                 | How                                                                                                                                                                                          | Done when                                                                            |
| -------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Orbit day (D0) | Orbit run passes gates A1–A6         | [fresh-site.md](fresh-site.md)                                                                                                                                                               | gates recorded                                                                       |
| D0             | Invite the six Northwind accounts    | Administration → Users → Invite (Jira + Confluence); each accepts                                                                                                                            | six active users                                                                     |
| D0             | Projects and space by hand           | team-managed **PAY** "Northwind Payments" and **NWPLAT** "Northwind Platform" (exact keys); six as Members, Priya Administrator; Confluence space **NWP**, all six can create and comment    | keys PAY, NWPLAT, NWP exist                                                          |
| D0             | Profile                              | `.env.judge` written by your hidden-input token script: `SITE_URL=https://understudy-judge-test.atlassian.net` + the same six emails and tokens (tokens belong to the account, not the site) | file exists, never printed                                                           |
| D0             | Seed                                 | `npm run seed -- --profile judge --dry-run`, then `npm run seed -- --profile judge` (~3 min)                                                                                                 | 52 items, 50 comments, 8 pages                                                       |
| D0             | Manual steps                         | `seed/MANUAL_STEPS.md` (~15 min): two Teams and their spaces, the goal (owner Omar, update as Omar), goal on PAY-1 and PAY-5                                                                 | done                                                                                 |
| D0 + 30 min    | Verify                               | `npm run seed:verify -- --profile judge`                                                                                                                                                     | 18/18                                                                                |
| D0             | First full scan (D15 baseline)       | as you, PAY → Understudy → Scan your own team                                                                                                                                                | Billing retries on top, "known only by Priya"                                        |
| D0             | Ask Sam → Sam pledges → plan         | §6b                                                                                                                                                                                          | a Jira task under PAY-1 (no PAY-41 on this site, so a new task is created on camera) |
| D0 + 1 to 3    | Sam marks the plan done; full rescan | §6b                                                                                                                                                                                          | PAY-1 "was …"; coverage "… fragility down X% since <D0>"                             |
| ≥ 17 Dec       | Judge account, re-test §7, record    | §4, §7                                                                                                                                                                                       | all pass                                                                             |

**Latest D0 that still works: 15 Dec** (a scan on a later day before recording on 17 Dec).

**What changes in the docs if we choose Plan A:** `<demo-site-url>` = understudy-judge-test;
the video shows no "(DEVELOPMENT)"; Plan C and its uninstall are dropped; Orbit (KAN) stays on
the site as a second, smaller team (judges may find it, which is fine: it's honest data).

## 4. Judge account (on the video site)

- **Group** `understudy-judges`; product access **Jira and Confluence (user)**, and Rovo if
  assigned per user. Not an org or site admin, not on any Northwind team.
- **PAY and NWPLAT (team-managed): role Member** (Viewer can't create work items). **NWP space:**
  view and comment. **No access** to USPK or any of the provisioning bot's projects and spaces.
- **Can:** read the shared PAY scan (D13), the simulator, item panels, briefs (Forge LLM, billed
  to us), the byline, the Rovo agent; press Rescan; create a handover plan (one Jira task after
  confirming; PAY-1 with Sam links the existing handover task).
- **Can't:** answer consent as Sam, see Admin or Connected apps, see bot data.
- **Risk:** their comments would become signals in the next scan; the instructions ask them not
  to comment.

**Instructions (README and Devpost):**

> Log in at `<site>` with the judge account. Open **Jira → Northwind Payments → Apps →
> Understudy**: a live scan of a six-person seeded team. Try the **Absence simulator** (Priya
> out 15–31 Dec), open **Billing retries** for its backup and handover brief, and ask the
> **Understudy** agent in Rovo "Who covers PAY-1 if Priya is out?". You may press Rescan or
> create a handover plan (it creates one Jira task after you confirm). Please don't comment on
> work items: comments become signals in the next scan.

## 5. MCP end check (S9)

Run on the video site's installation (the toggle works on development too: Step 1C recheck).

1. admin.atlassian.com → **Apps → Sites → `<site>` → Connected apps → understudy → Details →
   Tools → Enable tools**; turn on `get_backup_for_item` and `simulate_absence`.
2. `claude mcp list`; if `understudy-mcp` is missing:
   `claude mcp add --transport http understudy-mcp https://mcp.atlassian.com/forge/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0`
3. New `claude` session → `/mcp` → understudy-mcp → **Authenticate** → choose the site → Accept.
4. Prompts: "Call understudy-mcp get_backup_for_item with issueKey PAY-1" and "Call
   understudy-mcp simulate_absence with people Priya, from 2026-12-15, to 2026-12-31,
   projectKey PAY".
5. **Pass:** both answer from the caller's own scan ("Your Understudy scan of PAY…" in
   `source`), PAY-1 → Sam with consent, Priya out → Billing retries stalls, and
   `teamCoverage` matches the page's line. That is the as-user proof: the scan is stored per
   viewer and PAY-1 is read as the caller. (Docs: as-user needs the caller's consent entry for the
   app in Connected apps; the account already has one.)

**13 Dec: the consent page's Site dropdown was disabled (no sites).** The connection URL has
no environment in it: `https://mcp.atlassian.com/forge/<appId>` serves every installation of
the app, and the consent screen lists only sites "where the app is installed and exposure is
enabled" ([Rovo MCP module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/),
[hello world, third-party client](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/)).
Exposure is "disabled by default" and "set per app installation (per site)", so the new
production install on understudy-judge-test starts with tools off, whatever was enabled on the
old site. Fix: step 1 on understudy-judge-test, then retry step 3 in a new session.

### Run 1 (17 Dec, understudy-judge-test, production): fails before the tools run

Tools enabled on the site; `/mcp` signed in to `understudy-mcp` as the judge account (the
account that can't open "Partner push terms").

| Check                                    | Result                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| Tools listed                             | ✅ `get_backup_for_item`, `simulate_absence` (no `create_handover_plan`)    |
| `get_backup_for_item` ORB-1              | ❌ `{"issueKey":"ORB-1","error":"No signed-in user in the action context"}` |
| `get_backup_for_item` ORB-2              | ❌ the same error                                                           |
| `simulate_absence` ORB                   | ❌ `{"error":"No signed-in user in the action context"}`                    |
| `newcomerOnly`                           | not reached                                                                 |
| Nothing from "Partner push terms" leaked | ✅, trivially: no tool returned any work                                    |

**Cause:** the handlers read the caller only from `payload.context.accountId`, which Rovo
agent calls carry (S7). Calls from an external MCP client carry a payload context with only
`cloudId`, `moduleKey` and the product key
([hello world](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/)).
The caller is in the function context's `principal.accountId`
([function arguments](https://developer.atlassian.com/platform/forge/function-reference/arguments/)).
**Fix:** `invokerOf` (`src/actions/inputs.ts`) tries the payload first, then `principal`, and
is unit-tested. It fails closed: with neither, it returns the same error and never answers as
the app. The fix is code only, so the next step is `forge deploy -e production`, then **Run 2**
(the same calls). Pass for Run 2: ORB-1 and ORB-2 answer from the judge's view of the ORB scan
(`source`); `newcomerOnly` matches the panel; nothing from "Partner push terms" appears (no
title, citation or count; `leftOut` only as the generic sentence). The one exception is
ORB-2's own description, which the judge can read and which names the page (fresh-site.md
check 8). S9 stays ⬜ until Run 2 passes, and the MCP bonus stays unselected either way.

### Run 2 (17 Dec, after the `invokerOf` deploy): pass, S9 closed

Claude Code, `understudy-mcp` signed in as the judge account, ORB scan of 12 Dec.

| Check                                   | Result                                                                                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_backup_for_item` ORB-1             | ✅ Offline sync, F 0.645, known by Mei. Lena (pledged), then Priya (new to this work); Ali over capacity, Sam declined                                    |
| `get_backup_for_item` ORB-2             | ✅ Push notifications, F 0.14, known by Ali. Mei, Sam, then Lena (new to this work)                                                                       |
| `simulate_absence` ORB, no people given | ✅ Mei out 24 Dec to 7 Jan: ORB-1 stalls, Lena can cover. `teamCoverage`: "1 of 2 fragile items have a backup who said yes · 1 handover plan in progress" |
| `source`                                | ✅ "Your Understudy scan of ORB scored 2026-12-12 … read as you", graph share 77%; live graph check ok on every call                                      |
| `newcomerOnly`, plain calls             | ✅ No line, as expected: each item has an experienced eligible backup. The field is absent from the answer, not `null` (so is `noSafeBackup`)             |
| `newcomerOnly`, forced                  | ✅ The D24 sentence appears on ORB-1 with `absent: Lena` (only Priya left) and on ORB-2 with `absent: Mei, Sam` (only Lena left)                          |
| `newcomerOnly` matches the panel        | ✅ Panels checked on the judge site (17 Dec): same backups as above (ORB-1 Lena pledged, then Priya; ORB-2 Mei, Sam, Lena); no newcomer line on either    |
| Nothing from "Partner push terms"       | ✅ No title, citation, plan step or count in any of the five answers; only "Some items you can’t open are left out."                                      |

The answers don't name the caller. That it was the judge rests on the `/mcp` sign-in; the
`leftOut` sentence is consistent with it. **S9 is closed ✅** (17 Dec): the
panel check was the last one open.

**Found on the way (not fixed, neither is a leak):**

- With `absent`, `learnByDoingPlan` doesn't change: ORB-1 without Lena suggests Priya but returns
  the same plan as before, not a newcomer's orientation-first plan (D11). `getBackupForItem`
  filters the candidates but returns the stored pick's plan.
- Priya is listed second for ORB-1. The Orbit truth says she is "never suggested for any ORB
  item" (fresh-site.md, situation 5): a **miss** on that part.
- `simulate_absence` returns `stalled[].goals` as a raw goal ARI; `goalsAtRisk` has the name.

## 6. Rebuilding Northwind on another site, and the demo state

**Plan C needs no content rebuild** (Northwind's Jira and Confluence content stays on the
site). Only the app's own records are rebuilt (6b). Section 6a is for a different site.

### 6a. Northwind on a new site (only if we ever move sites)

- **Accounts:** the six Northwind accounts (Priya, Sam, Ali, Mei, Omar, Lena) invited to the
  site with Jira and Confluence access. API tokens belong to the account, not the site, so each
  person's existing token works: `.env.<profile>` = the same six emails and tokens with the new
  `SITE_URL` (your hidden-input token script; never printed). The seed authors every item,
  comment and page edit **as that person** with their own token.
- **By hand first:** team-managed Jira projects **PAY** "Northwind Payments" and **NWPLAT**
  "Northwind Platform" (exact keys, so PAY-1 and PAY-5 match `MANUAL_STEPS.md`); the six as
  Members; Priya Administrator (for `npm run reset`); Confluence space **NWP**, all six can
  create and comment.
- **Seed:** `npm run seed -- --profile <name> --dry-run` (preflight), then
  `npm run seed -- --profile <name>` (~3 min, 52 items, 50 comments, 8 pages).
- **Manual steps** (`seed/MANUAL_STEPS.md`, ~15 min): teams Northwind Payments / Platform and
  their spaces, the goal (owner Omar, update as Omar), the goal on PAY-1 and PAY-5.
- **Wait 30 min** for indexing, then `npm run seed:verify -- --profile <name>` (18/18).
- **Total ≈ 1.5–2 h**, most of it invitations, manual steps and the indexing wait.

### 6b. The demo state (Plan C, or after 6a), partly on camera

**The first full scan must happen at least one day before recording**: D15's "fragility down
X% since <date>" only compares with an earlier day's scan.

| #   | Step                                                     | As                  | Done when                                                                                                                 |
| --- | -------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | `npm run seed:refresh-dates`, then `npm run seed:verify` | CLI                 | 18/18                                                                                                                     |
| 2   | PAY → Understudy → **Scan your own team** (day before)   | lead (your account) | Billing retries top, "known only by Priya"                                                                                |
| 3   | Billing retries → **Ask Sam**                            | lead                | Sam "asked"                                                                                                               |
| 4   | Requests for me → **Yes, I'll be the backup**            | Sam                 | "pledged"                                                                                                                 |
| 5   | **Create handover plan** → confirm                       | lead                | one Jira task under PAY-1 (or PAY-41 linked)                                                                              |
| 6   | Plans → **Mark plan done**                               | Sam                 | "trained"                                                                                                                 |
| 7   | **Full rescan** (recording day)                          | lead                | PAY-1 "high 0.56 · was 0.77" (± live drift); coverage "1 of N … · 1 handover plan done · fragility down X% since <day 2>" |

## 7. Live re-test before recording (must all pass)

| Check                              | Pass                                                                                          | Where recorded                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------ |
| `forge eligibility` (dev and prod) | eligible                                                                                      | data-handling.md               |
| `npm run seed:verify`              | 18/18                                                                                         | northwind.md                   |
| Live parity vs ground truth        | top items, R6 = 1, R7 = 3, PAY-1 → Sam, absence A and B exact                                 | parity.md                      |
| Step 3 checks                      | consent loop, plan once a day, brief cited and verified                                       | step3-live.md                  |
| Step 4 checks                      | issue panel, byline, page citation, the one Jira write, Rovo agent, skill, "Ask someone else" | step4-live.md                  |
| D15 line                           | matches the eval's definition; Rovo says it word for word                                     | step4-live.md (Step 5 section) |
| P1                                 | seconds and requests shown; real ms per request replaces the 300 ms assumption                | golden-matrix.md, README       |
| S9                                 | section 5                                                                                     | spike-1c.md S9                 |
| Judge account                      | sees PAY's scan, no bot data                                                                  | this file                      |

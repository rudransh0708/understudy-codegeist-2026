# Understudy

> If someone's out tomorrow, who else knows their stuff?

Understudy finds live work that only one person really understands, picks a backup for it, and
drafts a cited handover that a lead approves.

Built for **Atlassian Codegeist 2026** (Apps for Software Teams) on Forge, using the Teamwork
Graph.

[![CI](https://github.com/rudransh0708/understudy-codegeist-2026/actions/workflows/ci.yml/badge.svg)](https://github.com/rudransh0708/understudy-codegeist-2026/actions/workflows/ci.yml)

## For judges: ways to try Understudy

**Option 1: the judge login (recommended, 3 minutes)**
Log in at **https://understudy-judge-test.atlassian.net** with the judge account:

- Email: `rudranshpalta+judge@gmail.com` · Password: in the Devpost testing instructions
- The judge account can't open the restricted page "Partner push terms", so step 4 of the tour
  shows the privacy view.
- The site was built for judging (11–13 Dec): six people in five Atlassian Teams, the projects
  **PAY** and **NWPLAT** (Northwind), **ORB** (Orbit), **NREL** (Northwind Reliability) and
  **RW** (a replay of real open-source history), goals linked to work items, the Teamwork Graph and Rovo.
  Every expected result was committed to git **before** the data was seeded.
- Please read rather than write: don't comment on, reassign or answer requests on work items.
  Comments and assignments become signals in the next scan, and the numbers below would move.

**The 3-minute tour** (each step is a screen that exists today):

1. **FIND, PAY → Understudy.** "One absence stalls work: 1". Billing retries (PAY-1) is high,
   goal-linked and known only by Priya; the Why column says why.
2. **PICK, ORB → Understudy → Offline sync (ORB-1).** The consent loop, answered by the people
   themselves: Sam was asked and **declined** (moved down), Lena was asked and **said yes**. The
   item's fragility went **0.85 → 0.78** after Lena's yes and **0.78 → 0.65** after she took a
   real piece of the work (ORB-8). Both drops were **predicted in git before they happened**
   (0.77 and 0.63, each within ±0.02). The Why text names both causes.
3. **DRAFT, ORB-1 → Brief.** "Decisions & why", each with its citation; dropped claims are
   listed with the reason. The handover plan is one Jira child task (ORB-37), and pressing it
   again says "Already done · Nothing new was written".
4. **Trust, ORB-2.** The judge account can't open the Confluence page "Partner push terms". Its
   title, its decisions and even how many items are hidden never appear; the page says only
   "Some items you can't open are left out." (the same check we ran as Priya).
5. **Blind validation, NREL → Understudy.** A project whose results were written down before it
   existed: the on-call runbook only Omar knows is first; the rollback work Sam and Ali share is
   correctly low (the negative control); the approver who only commented is never named a
   knower. Scored with its misses in [docs/fresh-site.md](docs/fresh-site.md).

**Option 2: install it on your own site**
[Install Understudy](https://developer.atlassian.com/console/install/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0?signature=AYABeI7MgWL42XK%2F19eL3q%2BoPTMAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBzyRZMDXjBWtrjavEJd8w%2FAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDBBBaIpm9r4I0aTEBQIBEIA7R5I2OKCzS6Z4YGhsjwRPgBNvLSmHidW0DMfYQFNbwqQmtYtfgC6bjBOAGL4ctzC5NU9X2ax%2FmX5zhMoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH27JBoi863WBGDrL1467fWAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMxnMiFDcqY%2BAxEolfAgEQgDvlC%2BNCbhu%2BZF86X8D9H2LwTSC9CnLtReQ6nEle8RYEchND6Th6%2BgFcPLpAIaMu7I0nmEvIuBLVfff8tAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAel0eMV7tViWnULfMVwjsvkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyeR65Dgn3g%2FA%2FbzO0CARCAO%2Bx8Zpfaw4NAMav7vCPRUPzubx%2B64b%2F3wF8qhzD4fVfSfJN3CDPLz%2BVDoH6ZWs%2FvcGhovhwT0gqfFLnAAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKy2wsorozSQTGpvWR%2BjaU3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIt%2FSFp0oYfvMbaDDe3K7sXhCrgrKMrmenH7biUjd2ztWpSXO%2BsOpNBvk7KpD4MJ%2Bni5Sp0pwGG4kPOLeJoFWYUThk%3D&product=jira&product=confluence). You need to be an organization admin (anyone who created their site is).
Understudy opens on a labelled sample team first, so nothing is empty. Then press "Scan your
own team" to see it on your data. The Understudy Rovo agent works there too: we tested on a
brand-new free developer site (10 Dec), where the agent was listed and answered from the
sample. A new site has little work history, though, which is why we also provide Option 1.

**Using the MCP tools on your own site (optional):** an organization admin turns them on per
site. Go to **admin.atlassian.com → Apps → Sites → your site → Connected apps → Understudy →
Tools → Enable tools**, and turn on `get_backup_for_item` and `simulate_absence` (both
read-only). Then add `https://mcp.atlassian.com/forge/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0` to
your MCP client (Claude Code:
`claude mcp add --transport http understudy-mcp https://mcp.atlassian.com/forge/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0`,
then `/mcp` to sign in and choose your site). Until tools are enabled, the sign-in screen
lists no sites. On the judge site the tools are already on.

**Using goals on your own site:** a new site may not have Atlassian's free **"Atlassian Home for
Jira Cloud"** app. Without it, goals can't be linked to work items, and Understudy treats every item
as not goal-linked (importance then comes from due dates, priority, scope and blocking). Install it
from the Atlassian Marketplace to use goals.

**Projects created after you install:** Jira adds the Understudy tab only to projects that
existed at install time. In a newer project, open the project's sidebar, choose **+** →
**Apps** → **Understudy** → **Add to navigation** (seen 11 Dec on a fresh site).

**Option 3 (optional): our original demo site.** https://one-atlas-ozgd.atlassian.net, where
Understudy was built (development install, Northwind Payments and Platform). It stays up through
judging but isn't needed; Option 1 has everything it has.

**Why several options?** Understudy reads your team's real work history through the Teamwork
Graph. A brand-new site has almost none, so Option 1 shows what it does for a real team, and
Option 2 shows it works on any site.

## Try it in 3 minutes

**You need:** an Atlassian Cloud site where you are an **organization admin** (if you created
the site yourself, you are). Apps that read the Teamwork Graph can only be installed by one.

1. **Install** from the sharing link in Option 2 above.
   Choose your site and **Jira**. The install screen asks for:
   - **Read the Teamwork Graph** (users, teams, goals, work items, comments, pages): to see who
     really worked on what. Always read as you, never as the app.
   - **Read Jira and Confluence**: fields the graph lacks, and the sources a handover brief
     cites.
   - **Write Jira work**: the app's one write, a handover task, only after a lead confirms.
   - **Atlassian-hosted AI** (Claude, via Forge): drafts the handover brief.
   - **App storage**: your scans, backups' answers and plans stay in Atlassian's cloud.
2. Open any Jira project → **Apps → Understudy**. Until you scan, it shows a clearly labelled
   **sample team**. Follow the three links on the welcome strip: **Find** the most fragile work,
   **Pick** its backup, **Draft** its handover brief.
3. Press **Scan your own team →**. In a minute or two you see your own fragile work, why it is
   fragile, and who could back it up. "Team coverage" at the top tracks how ready the team is.

**Want the full graph and Rovo?** Use the judge login (Option 1 above): six people, five
projects, live scans, the Rovo agent and the MCP tools.

**What works where.** Understudy is honest about what your site has:

| Your site has no…          | What happens                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rovo                       | The Understudy page, item panel and simulator work fully; only the agent and MCP tools need Rovo. Free developer sites do have Rovo (tested 10 Dec) |
| Teamwork Graph data        | The scan finishes on Jira and Confluence REST and says so ("graph share 0%")                                                                        |
| Atlassian Teams            | The team is the people working in the project, and the page says so                                                                                 |
| Confluence                 | Docs features are explained, not broken; briefs cite Jira comments only                                                                             |
| AI (Forge LLM unavailable) | The brief says so in plain words; everything else works                                                                                             |
| Much data                  | A tiny team gets an honest "small team" note instead of team-wide numbers                                                                           |

## The problem

- **Bus factor.** Most teams have epics, pages and goals that only one person understands.
- **Why it hurts.** When that person is out (sick, on holiday, gone), work stalls. Others
  rediscover decisions that were never written down, or they redo them.
- **Why it stays hidden.** Jira shows who is _assigned_, not who _understands_. The risk only
  becomes visible on the day the person isn't there.

## What Understudy does

All three verbs are built and checked live on the demo site
([Step 4 live checks](docs/step4-live.md)).

| Capability                                                                                                            | Status |
| --------------------------------------------------------------------------------------------------------------------- | ------ |
| **Knowledge map**: who has touched which live work items, pages and goals                                             | Built  |
| **Fragility score with reasons**: per item of work, never per person, and every number explains itself                | Built  |
| **Absence simulator**: "if X is out next week, which work is uncovered?"                                              | Built  |
| **Understudy pick + consent**: suggest a backup from the Teamwork Graph; the backup accepts or declines               | Built  |
| **A handover that teaches**: a draft brief with cited "Decisions & why"; tasks are created only after a lead approves | Built  |
| **Team coverage**: backups who said yes, plans in progress, and fragility since the first scan (D15)                  | Built  |

## How it works

Planned architecture. Only the Teamwork Graph source has been tested (see the
[spike](docs/spike-teamwork-graph.md)).

```mermaid
flowchart LR
  subgraph Sources["Sources (GraphSource port)"]
    TWG["Teamwork Graph<br/>curated queries (asUser)"]
    REST["Jira + Confluence REST<br/>(asApp, scheduled refresh)"]
    SNAP["Sample snapshot<br/>(fixture)"]
  end
  subgraph Engine
    SCAN[Scan] --> SCORE["Scoring<br/>(work, with reasons)"] --> PICK[Understudy pick] --> BRIEF["Handover brief<br/>(cited)"]
  end
  subgraph Surfaces
    PAGE[Jira project page]
    PANEL[Jira issue panel]
    BADGE[Confluence byline badge]
    AGENT[Rovo agent]
    MCP[MCP tools]
  end
  TWG --> SCAN
  REST --> SCAN
  SNAP --> SCAN
  BRIEF --> PAGE & PANEL & BADGE & AGENT & MCP
  BRIEF -->|"lead confirms<br/>(the one write)"| TASKS["Handover plan<br/>(saved + one Jira item)"]
```

- The **graph scan runs as the user who triggers it**, and the result is cached. This is
  because the Teamwork Graph can't be called as the app (see
  [decision D1](docs/decisions.md)).
- When the graph fails, calls are retried twice with backoff. A scan that still lost graph
  data is **degraded**: it never replaces your last good scan, and changes are only shown
  between two good scans, so missing data never looks like progress.
- Scores are labelled "stale since <date>" a week after the scan. A scheduled REST refresh that
  marks them stale as soon as Jira changes is planned (D1), not built.

### How FIND works

A scan reads the team, its spaces, their work items and pages, and who created, owns, is assigned,
edited, commented on or reported each one. It reads them from the Teamwork Graph as you, and
uses Jira REST only for the fields the graph lacks or as a logged fallback. Each contribution
weighs `b · e^(−age/45 days)`. The base weight `b` runs from owner 1.0 down to reporter 0.2.
Comments weigh nothing: the reason names commenters as context, but they never raise K or make
a knower. A person's share of an item is `s = w / Σw`. The **effective number of knowers** is
`K = 1 / Σ s²`, and a knower is anyone with `s ≥ 0.2`.
**Importance** `I ∈ [0, 1]` adds up the goal link, due date, priority, open children and
blocking links. The **fragility** is

```
F = I · min(1, max(0, 2 − K))
```

so an important item that one person knows scores near `I`, and one that two or more people
know scores 0. Epics (with their children), pages and work items without an epic are each ranked. Every row says why in plain words. The page also shows the **critical bus factor**
(R6: the fewest absences that stall critical work, naming the people and the items) next to the
classic **truck factor** (R7). The definitions, word for word as the app and Rovo give them
([D18](docs/decisions.md)):

> One absence stalls work: the smallest number of team members who, out at the same time, would leave at least one critical item (live work linked to a goal, or due within 14 days or overdue) with nobody else who knows it.
>
> Classic truck factor (Avelino et al. 2016): how many team members must leave, the most knowledgeable first, before more than half of the team's live work, weighted so goal-linked and due-soon items count more, has nobody who knows it.
>
> They can differ because the classic truck factor counts all of the team’s work at once, while one absence looks only at critical work: one person who alone knows one critical item makes it 1, even when the team as a whole survives several people leaving.

The eval is in [docs/evaluation.md](docs/evaluation.md).

### How PICK works

For each high or medium item, Understudy suggests up to three **understudies**: people who could
cover the work and don't know it yet. The walk is a **personalized PageRank** over the Teamwork
Graph's people and items, restarting at the item (0.15, 20 iterations). People connect to items
through the same knowledge edges as FIND (never comments), and items connect to their parent,
children, issue links and the pages that document them. The pick score is

```
closeness + 0.25 · same team − 0.5 · min(1, open items / overload cap)
```

where closeness is the person's PageRank divided by the best candidate's. Open items come from
the graph (`atlassianUserAssignedJiraWorkItems`, every space), with a logged fallback.
Candidates are people of the team or a linked team who did real work on live items (R2). They are
never a current knower (R9), never someone marked out, and never anyone at or over the cap
(R3). People over the cap, or who declined, are still listed, flagged and never as a
pick, whenever they work as close to the item as the people picked. The app and Rovo show the
same list. Each suggestion says why, naming the real linked items, for
example "works on 2 items linked to Billing retries (Refund webhooks and Rule simulator) ·
co-worked with Priya on 4 items · same team · 7 open items". The scores themselves are never
shown (principle 1). Each candidate gets a **learn-by-doing plan** of 3–5 steps built from the
item's own open children and pages, e.g. "Pair with Priya on Decline-code classifier". If nobody
qualifies, the page says "No safe backup" and why. Details: [decision D10](docs/decisions.md).

**Ask someone else.** New hires have no graph history, so PageRank can't suggest them. A lead
can pick anyone in the team (or a team sharing its spaces) except the knowers and anyone out,
from the item panel, the issue panel or a simulator card. The person is evaluated by the same
rules: someone with no linked item and no work shared with a knower is labelled "new to this
work", the same rule as for suggested people. They get a longer plan that starts with
orientation (the brief and linked docs → shadow the knower → a reviewed child item → own
one), still built from real items. Open items come from the same scan-wide count everywhere. Someone over the
cap can be asked only after a second confirm that says how many open items they have. Consent
is unchanged. In Rovo, `get_backup_for_item` takes a `backup` name ("Could Mei cover PAY-1?")
and answers with proximity in words, open items and "new to this work".

### The consent loop

Nobody becomes a backup without saying yes. A lead presses **Ask to be backup**; the person sees
it under **Backup requests for you** and accepts or declines, as themselves (the request is
answered with their own signed-in account; no one else can answer it).

- `requested` → `pledged` or `declined`; an unanswered request expires after 14 days.
- `pledged` → `trained` (the plan is done) or `declined` (stepping back).
- A pledge adds a knowledge edge of 0.5 on the next scan, training 1.0, on the item and on the
  docs the plan has them read. Both raise K and lower F, shown as "F before → after", but a
  pledge alone never makes someone a knower.
- A decline hides the person for that item for 30 days.
- Consent edges are counted on their own line ("from backups' consent") and kept out of the
  graph share (D3). Every change is stored with who made it and when.

### How the brief is grounded

**Generate brief** writes a short handover brief with Forge LLM (Atlassian-hosted Claude, about
$0.01 a brief, the cost shown each time):

1. **Retrieve:** the item, its child items and every comment on them from the scan, plus the
   description from Jira, and each linked Confluence page, read as you at brief time and split
   into citable sections (paragraphs, decisions, list items), with its comments. A page you
   can't read is listed as "Not included: the linked Confluence page … (could not be read: …)",
   set by the app, not the model.
2. **Generate:** one forced tool call with a strict schema: summary, decisions (each with the
   comment id or page section it comes from), open questions and risks, in neutral third person.
3. **Verify:** a decision is shown only if its cited source (a) exists, (b) shares at least
   30% of the decision's content words, (c) contains every number the decision states, and
   (d) was written by, or names, any teammate the decision names; page sections exactly as
   comments. A proposal and the short reply agreeing to it are cited together (up to 3
   consecutive comments on one item, checked as one text; [D20](docs/decisions.md)). Others are
   dropped and listed with the reason. Must-reject fixtures (an unrelated
   citation, the wrong person, a contradicting number): 8 of 8 rejected, 0 of 4 faithful
   decisions lost ([validation](docs/validation.md#adversarial-citations)). A wrong shape, or every citation failing, earns one retry.

Each decision links to its source: a comment in Jira, or the Confluence page. A brief is stored under its sources plus the prompt and
citation-check versions, so it is only regenerated when one of them changes. After a deploy
that changes only the check, the stored model output is checked again with no AI call ([D22](docs/decisions.md)). CI replays recorded outputs and never calls the live LLM.

### The one write

**Create handover plan** (in the item panel, behind a confirm dialog, or the Rovo action
`create_handover_plan`, which Rovo confirms) saves the backup, the steps, the brief, who asked
and when. Both go through one code path. The key `(issueKey, backupAccountId, date)` is the
table's primary key, so asking twice the same day says "already done" and writes nothing.
The plan is then written to Jira as the person who confirmed it, as **one** item: a child task
"Handover: <item> → <backup>" under an epic, a sub-task under a story or task, or a comment
where neither type exists. It carries the steps, the brief and a link back, and is assigned to
the backup only once they have pledged. There is one open Jira handover per item and backup: before
writing, it looks for this plan's label (a retry after a lost response), then an open issue with
the item-and-backup label or an earlier plan's recorded Jira item, and links that instead of
creating another. The date stays in Understudy's plan history. If Jira refuses, the plan row says "Jira write
failed" and **Retry** (Plans tab, item panel, or the Rovo action again) writes it once. Plans saved
before the Jira write show "Not in Jira yet · Create in Jira". Every Jira write is confirmed
first.

> **Screenshots to come** (taken after the Step 4 deploy and `npm run seed:refresh-dates`, see
> the demo checklist):
>
> - `docs/img/fragile-work.png`: the Fragile work tab from a live PAY scan
> - `docs/img/absence-simulator.png`: Priya out 15–31 Dec, Billing retries stalling with Sam
> - `docs/img/issue-panel.png`: the Understudy panel on PAY-1
> - `docs/img/confluence-byline.png`: "Known only by Priya · documents Billing retries"
> - `docs/img/brief-page-citation.png`: the PAY-1 brief citing the page for the retry cap
> - `docs/img/jira-handover.png`: the handover child task in Jira
> - `docs/img/rovo-absence.png`: Rovo answering "What stalls if Priya is out 15–31 Dec?"

## Rigour

**[Engineering report](docs/engineering-report.md):** one page of evidence, every number
linked to its source, "pending" until measured.

- Three orgs: Northwind (designed, gated in CI), Harbor Logistics (blind: 14 of 16) and Orbit
  (blind, on the frozen engine `engine-v1`, unchanged on `engine-v2`: **41/46, 5 misses**, each traced to our
  expectations, truth file unchanged).
- Ablation, sensitivity, repeatability, counterfactuals and adversarial citations:
  [validation](docs/validation.md). Baselines and the full method: [evaluation](docs/evaluation.md).
- Privacy, surface by surface: `tests/privacy-path.test.ts`.

## Privacy & guardrails

1. **Score work, never people.** No screen ranks or scores individuals.
2. **AI drafts, humans approve.** There is exactly one write action (saving a handover plan),
   and it is always confirmed. Backups are only ever people who said yes.
3. **Every number shows its reasons.**

Graph reads run with the viewer's own permissions, so a scan only sees what that person can see.

**Runs on Atlassian:** eligible. The latest check was app v5.10.0, with `forge eligibility` on
2026-12-08 (development). There is no Forge Remote and no external egress; data stays on Atlassian's
platform. Every deploy is re-checked. Details in [docs/data-handling.md](docs/data-handling.md).

**What it records.** Understudy keeps its data (scans, backups' answers, handover plans and
briefs) in Atlassian's Forge storage for your site, and sends nothing outside Atlassian. Briefs
are drafted by Atlassian-hosted AI. The app has no analytics or tracking. Atlassian gives the
developer operational logs (query names, counts, timings and error messages; never titles, comments or brief text) unless an
admin turns log access off. On uninstall, Atlassian deletes the app's storage after a 28-day
recovery window; Jira tasks it created stay. Sources:
[data-handling](docs/data-handling.md#what-understudy-records-and-what-happens-on-uninstall-verified-10-dec).

**Privacy policy and terms.** [Privacy policy](docs/data-handling.md#privacy-policy) ·
[Terms of use](TERMS.md) · support via [GitHub Issues](https://github.com/rudransh0708/understudy-codegeist-2026/issues).
Understudy stores account ids and names, so once a week it reports them to Atlassian: a closed
account's records are erased, and a changed name is updated where it is stored (D17).

**AI cost cap (D16).** At most 50 new AI briefs per site per day; after that the brief says so
in plain words, while drafted briefs and the sample still show.

**Permissions** (all in [`manifest.yml`](manifest.yml)):

- `read:graph:*` (users, teams, goals, goal updates, projects, Jira work items, comments and
  spaces, Confluence pages and spaces): the Teamwork Graph, read as the user.
- `read:jira-work`, `read:jira-user`: one work item's fields and comments; the current user.
- `read:page:confluence`, `read:comment:confluence` (Step 4): a linked page's body and its
  comments, for cited briefs.
- `write:jira-work` (Step 4): the one write, a handover artifact in Jira, only after a lead
  confirms.
- `storage:app`, Forge SQL, Forge LLM; `unsafe-inline` styles for Atlaskit. No egress.

## Status / roadmap

Deadline: **Tue 22 Dec 2026, 12:00 PT**. Judging runs 5 Jan – 3 Feb 2027. We target Apps for
Software Teams plus the Best Teamwork Graph integration bonus.

- [x] **Step 1A — foundations and spike** (2 Dec)
  - [x] 1.1 Repo foundations: license, layout, tooling, CI, Forge skeleton deployed
  - [x] 1.2 Teamwork Graph spike: all 14 curated queries work
        ([results](docs/spike-teamwork-graph.md))
- [x] **Step 1B (3 Dec)** — seed Northwind, ground truth, reset/verify, indexing lag
  - [x] `seed/northwind.yaml` → ground truth, fixture, live seed ([story](docs/northwind.md))
  - [x] Seed, verify and reset on the demo site (verify: 18/18)
  - [x] Northwind check on the spike page (expected vs found)
  - [x] Northwind check: 17/17 in PAY and NWPLAT; every signal queryable ≤ 30 min after
        the seed ([results](docs/spike-teamwork-graph.md#step-1b-northwind-check-and-indexing-lag))
  - [x] [Data handling](docs/data-handling.md)
- [x] **Step 1C (4 Dec)** — platform spikes, plus sample mode auto-provisioned on install
      (`lifecycle:installed`):
  - Rovo agent + action
  - `rovo:mcp` from Claude
  - Forge LLM cost per call
  - async queue
  - Runs on Atlassian status of each planned module
    ([table](docs/data-handling.md#planned-modules-step-1c-onward-what-the-docs-say))
  - whether a user-triggered async job can still call the graph as the user
  - Part 1C-i (scan time, async + asUser, scheduled trigger, SQL vs KVS, Custom UI, lifecycle):
    done; v4.0.0 and v4.1.0 eligible
    ([spike-1c.md](docs/spike-1c.md), decisions D1 revised, D5–D7)
  - Part 1C-ii (Rovo agent + actions, approval-gated write, `rovo:mcp`, Forge LLM): done;
    v5.0.0–v5.3.0 eligible. S7, S8 and S10 pass (S7's graph part on 8 Dec). S9 is deferred
    to Step 5. Decision D8
  - End check: deploy, then paste `forge eligibility` output; must still be eligible
- [x] **Step 2 (6–9 Dec)** — knowledge engine:
  - [x] recency-weighted knowledge edges
  - [x] effective number of knowers K = 1/Σs²
  - [x] importance, and fragility F = I·min(1, max(0, 2−K))
  - [x] plain-language reasons
  - [x] critical bus factor (R6) and greedy truck factor (R7)
  - [x] eval against the ground truth, in CI ([evaluation](docs/evaluation.md))
  - [x] Teamwork Graph / REST / fixture adapters, one contract test suite
  - [x] user-triggered, cached, chunked scan with progress, resume and incremental rescan
  - [x] "Fragile work" Custom UI page
  - [x] live parity in PAY: top 1, top 5, R6 and R7 match ([parity](docs/parity.md))
  - [x] End check: v5.5.0 and v5.6.0 eligible
- [x] **Step 3 (10–13 Dec)** — understudy and handover:
  - [x] understudy pick (personalized PageRank + same-team + workload), top 3 with reasons
  - [x] consent loop (requested / pledged / trained / declined / expired), answered by the
        candidate
  - [x] learn-by-doing plan
  - [x] grounded handover brief with "Decisions & why" (retrieve → generate with a strict
        schema → citation verification, one retry)
  - [x] one confirmed write with an idempotency key, shared by the app and the Rovo action
  - [x] eval: understudy top-1 13/13, top-3 13/13, brief citations 10/10 on recordings (one live), write
        rules 5/5 ([evaluation](docs/evaluation.md))
  - [x] live check on v5.7.0: PICK, consent from Sam's own account, brief, write and Rovo pass
        ([step3-live.md](docs/step3-live.md)); the graph was down, so the scan was degraded
  - [x] degraded scans: retries with backoff, the last good scan kept, no fake "before → after"
  - [x] live run 2 on v5.8.0, graph back: Sam's pledge lowered PAY-1's F (0.85 → 0.77),
        "was 0.47" on PAY-3 after Sam's consent, S7 graph from the Rovo action passes, and
        degraded rescans keep the last good scan ([step3-live.md](docs/step3-live.md))
  - [x] End check: v5.7.0 and v5.8.0 eligible
- [x] **Step 4 (12–16 Dec, feature freeze 16 Dec)** — surfaces (done 9 Dec, live on v6.4.0,
      [step4-live.md](docs/step4-live.md)):
  - Custom UI (Atlaskit/ADS) Resilience page + absence simulator
  - one major upgrade with every Confluence REST scope (`read:page:confluence` for brief
    content, `read:comment:confluence` for page comments); needs admin consent
  - issue panel and Confluence byline badge
  - Rovo `simulate_absence` action and a reusable `rovo:skill` (`understudy-absence-planning`,
    in `skills/`) other agents can use, depending on `get_backup_for_item` and
    `simulate_absence`
  - `rovo:mcp` read-only tools: `get_backup_for_item`, `simulate_absence`
  - briefs cite the linked Confluence page; the plan becomes one Jira item (child task,
    sub-task or comment), idempotent, with Retry
  - "Ask someone else": a lead can ask anyone in the team or a linked team (never a knower or
    someone out), including a new hire the graph can't suggest; "new to this work" gets an
    orientation-first plan; over capacity needs a second confirm
  - a completed plan now counts on the docs it had the backup read: PAY-1 0.77 → 0.56 live
  - End check: v6.0.0, v6.3.0 and v6.4.0 eligible
- [ ] **Step 5 (17–21 Dec, submit 21 Dec)** — wrap-up. Done so far (9 Dec):
  - Part A, hardening: plain errors with a "Details" toggle on every screen; readiness notes
    and "about N minutes left" while scanning; large projects (D12); everyone sees the
    project's scan, filtered to what they can open (D13); the judge-site matrix a–g and the
    [golden matrix](docs/golden-matrix.md); fair baselines and a second, blind org (Harbor) in
    the [evaluation](docs/evaluation.md). 313 tests.
  - Part B, the first 60 seconds: welcome strip with FIND → PICK → DRAFT and "How it works",
    plain words with the maths on hover, tab counts, the item panel in a modal, an app icon,
    [usability test script](docs/usability-test.md).
  - Part C, sample mode: the Northwind sample on first open (absence A preset, the recorded
    brief, writes shown off with "Scan your own team…"), "View sample" and back, Rovo answers
    from the sample and says so.
  - Part D, distribution (10 Dec, in progress): the team coverage line (D15), scan seconds and
    requests on screen, the same tabs for every viewer, seed profiles for another site, the
    [distribution plan](docs/distribution.md), the [fresh-site test](docs/fresh-site.md) and
    the [NREL validation project](docs/nrel-expected.md) (expected results committed before each
    run). 449 tests.

  Still to do:
  - resilience trend, from the 14 Dec → 18 Dec before/after rescans
  - two golden test matrices on a fresh site
  - evaluation table
  - hardening, video, Devpost submission
  - first: a rescan under rate limiting must resume, not fail ("3 batches in a row fetched
    nothing", 9 Dec, [step4-live.md](docs/step4-live.md#open-for-step-5))
  - MCP end check (S9, deferred from Step 1C): production deploy, distribution "Sharing within
    organization", both read-only tools (`get_backup_for_item`, `simulate_absence`) turned on under Connected apps → Tools (decided 9 Dec; `create_handover_plan` is never an MCP tool), then the
    Claude Code test on PAY-1 with the asUser identity recorded
  - End check: deploy, then paste `forge eligibility` output; must still be eligible

Every step is held to the [quality bar](docs/quality-bar.md).

### What's next (after Codegeist)

Not in the submission. The pitch and the demo stay FIND → PICK → DRAFT.

- **Departure mode (a senior leaves, new hires take over).** "Priya is leaving from <date>,
  hand her work to Sam, Omar and Mei." It would group everything she knows into coherent
  areas (an item with its linked items and the docs that document it) and split them between
  the recipients, balancing workload, importance and who already touched each area, with one
  line of reasons per assignment. It would show knowledge at risk before and after the plans
  are done, then send the requests, briefs and Jira tasks in batches, one confirm each.
  It builds on PICK and "Ask someone else"; deferred on 9 Dec to keep Step 4 focused
  ([D11](docs/decisions.md#d11--ask-someone-else-and-what-was-deferred-step-4)).
- **Carry risk along dependency links.** Today each item is scored alone: a fragile item that
  "blocks" another only gains its own blocking importance, and the item waiting on it looks no
  riskier ([tests/pick-limits.test.ts](tests/pick-limits.test.ts)). Next: let a blocked item
  inherit part of its blocker's fragility, with a reason line naming the blocker.

## Limitations

Known gaps, stated as measured. Details are in [docs/spike-1c.md](docs/spike-1c.md).

- **External MCP clients (Claude, etc.) are not proven yet.** On the judge site (17 Dec) the
  tools were enabled and listed in Claude Code, but every call failed with "No signed-in user
  in the action context": MCP calls carry the caller in the function context, not in the
  payload. Fixed in code; the re-run follows the next production deploy
  ([distribution §5](docs/distribution.md#5-mcp-end-check-s9)).
- **Rovo on free developer sites.** A community answer (23 Nov) said free developer sites don't
  include Rovo, but on a brand-new one (10 Dec) the Understudy agent was listed and answered,
  and the MCP **Enable tools** toggle is there too (17 Dec).
- **Resilient to graph outages.** From 4 to 7 Dec most of the app's graph calls failed at random
  ("not permitted to query this organization"). The cause was on Atlassian's side and it
  cleared without a change from us
  ([record](docs/spike-1c.md#open-issue-intermittent-not-permitted-to-query-this-organization)).
  If it happens again, the scan still finishes: each failed call falls back to REST where
  REST has the data, and the page shows the fallbacks with their request ids (D3).
- **The Teamwork Graph can't be called from background jobs** (queue consumers or scheduled
  triggers: 401 `AUTH_TYPE_UNAVAILABLE`). Graph scans run only when a user triggers them, and
  scheduled refreshes use REST (S2, S3, D1).
- **Large teams need a chunked scan.** One call fits about 90 graph requests, so a team 10× the
  size of Northwind takes several calls (S1).

## Demo checklist

Before recording or a live demo:

1. `npm run seed:refresh-dates`: the seeded due dates were set relative to 3 Dec and drift
   (PAY-1 was "due in 9 days" at the seed and "due in 5 days" on 7 Dec).
2. `npm run seed:verify`: Northwind must read back as specified.
3. In PAY, open **Understudy** and press **Full rescan**, so the page shows today's numbers.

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
in batches with a progress bar, and caches the result for you alone. **Rescan changes**
refetches only what changed.

The Step 1 spike page and its modules were removed in Step 5 (the spike results stay in
`docs/`). Graph health is visible on every scan (graph share, fallbacks with request ids) and
in the Rovo agent's answers.

## Development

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

```
manifest.yml      Forge manifest
src/engine/       graph snapshot types (graph.ts); scoring, bus factor, PageRank later
src/actions/      Rovo / MCP action handlers
skills/           rovo:skill sources (SKILL.md)
src/scan/         scheduled scan + async consumers (empty)
src/llm/          retrieval, brief generation, citation check (empty)
src/adapters/     GraphSource adapters: Teamwork Graph, REST, fixture
src/app/          Understudy page backend (resolvers, sample mode)
src/scan/         chunked scan job
src/storage/      SQL migrations, scan store (SQL + KVS)
static/ui/        Understudy page (Custom UI)
static/ui/        Custom UI (later)
seed/             Northwind spec, ground truth, seed/verify/reset CLI, MANUAL_STEPS.md
assets/brand/     app icon (SVG source + PNG sizes) for the developer console
tests/            vitest tests
docs/             spike results, decisions, quality bar
```

Project rules for contributors and coding agents are in [CLAUDE.md](CLAUDE.md).

## Spike results

The Teamwork Graph spike is documented in [docs/spike-teamwork-graph.md](docs/spike-teamwork-graph.md).

- All 14 curated queries we need work as the user on the demo site.
- Paging works, and `jiraWorkItemComments` accepts a long `since` window.
- REST and sample-snapshot fallbacks are documented for each query.

## License

[MIT](LICENSE) © 2026 Rudransh Singh Palta

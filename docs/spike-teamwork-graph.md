# Spike: Teamwork Graph curated queries (Step 1.2)

**Date:** 2026-12-02 · **Site:** one-atlas-ozgd.atlassian.net · **App env:** development ·
**Code:** [`src/spike/`](../src/spike)

**Goal:** prove which curated Teamwork Graph queries work on our site, and how to call them
from Forge. Curated queries only: no persisted Cypher and no raw Cypher (see
[D2](decisions.md#d2--curated-teamwork-graph-queries-only)).

## How we call it (from the docs)

| Item          | Finding                                                                                                                                                                                 | Source                                                                                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoint      | `POST https://<site>.atlassian.net/gateway/api/graphql/twg` (GraphQL)                                                                                                                   | [Curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/)                                                                                                                                           |
| Call style    | **`asUser()` only.** Backend: `api.asUser().requestTeamworkGraph(query, variables)`; frontend: `requestTeamworkGraph` from `@forge/bridge`. Apps cannot call it as the app.             | [Call the Teamwork Graph API](https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/), [requestTeamworkGraph](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/) |
| Consequence   | `asUser()` is unavailable in `scheduledTrigger` and `webtrigger` functions, so a scheduled job cannot read the graph. See [D1](decisions.md).                                           | Forge backend guide                                                                                                                                                                                                                   |
| Scopes        | One read-only scope per object type, `read:graph:<object>:<product>`. A query needs the scope of the type it **starts from** and of every type it **returns**.                          | [Scopes](https://developer.atlassian.com/platform/teamwork-graph/scopes/)                                                                                                                                                             |
| Missing scope | **No error.** Rows that touch an unreadable type are silently dropped, so an empty result is ambiguous.                                                                                 | [Scopes](https://developer.atlassian.com/platform/teamwork-graph/scopes/)                                                                                                                                                             |
| Paging        | Relay connection: `edges { node }` + `pageInfo { hasNextPage endCursor }`. `first` is capped at **25**, the default is 25, and more than 25 is an error. Use `after` for the next page. | [Curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/)                                                                                                                                           |
| Permissions   | Every row is filtered by the calling user's permissions.                                                                                                                                | [Curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/)                                                                                                                                           |
| Install       | Apps with `read:graph:*` scopes need an **organization admin** to install. TWG API works only for apps installed in Jira or Confluence. "Runs on Atlassian" is recommended.             | [Limitations](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/)                                                                                                                                |
| Scope cap     | Forge apps can declare at most 50 scopes; we declare 10.                                                                                                                                | [Scopes](https://developer.atlassian.com/platform/teamwork-graph/scopes/)                                                                                                                                                             |

All 14 query names in our list matched the docs exactly; no renames were needed.

## Method

- **Spike page.** A Jira project page in the `USPK` space. Each query runs in its own resolver
  call, one input ARI per call (to stay under the 25 s limit), and pages until `hasNextPage` is
  false.
- **Inputs.**
  - The user ARI and the Jira space ARI come from the product context.
  - The page ARI is built from page id 4816897.
  - Work item, goal, team and Confluence space ARIs were discovered from earlier queries.
  - Queries whose input has several ARIs ran once per ARI and were summed. "Per input" lists
    the rows for each ARI.
- **Test content.** All of it was created by hand in new spaces, never in the bot's sample data:
  - `USPK-2` and `USPK-3`, one comment each.
  - Page "Spike decision log".
  - Goal "Understudy spike goal", linked to `USPK-2`, with one update.
  - "Understudy Spike Team", linked to both spaces.

### Raw results (Run all, 2026-12-02)

| Query                                    | Rows | Pages | Short pages w/ more | Null nodes | ms   | Types                                | Per input                                        |
| ---------------------------------------- | ---- | ----- | ------------------- | ---------- | ---- | ------------------------------------ | ------------------------------------------------ |
| atlassianUserAssignedJiraWorkItems       | 2    | 1     | 0                   | 0          | 778  | JiraWorkItem×2                       |                                                  |
| atlassianUserReportedJiraWorkItems       | 2    | 1     | 0                   | 0          | 424  | JiraWorkItem×2                       |                                                  |
| jiraSpaceWorkItems                       | 2    | 1     | 0                   | 0          | 270  | JiraWorkItem×2                       |                                                  |
| jiraWorkItemComments                     | 2    | 2     | 0                   | 0          | 720  | JiraWorkItemComment×2                | 1/1                                              |
| jiraWorkItemComments (`since: P3650D`)   | 2    | 2     | 0                   | 0          | 528  | JiraWorkItemComment×2                | 1/1                                              |
| jiraWorkItemGoals                        | 1    | 2     | 0                   | 0          | 393  | AtlassianGoal×1                      | 1/0                                              |
| atlassianUserGoalsAndProjects            | 34   | 2     | 0                   | 0          | 727  | AtlassianGoal×18 AtlassianProject×16 |                                                  |
| atlassianGoalUpdates                     | 1    | 1     | 0                   | 0          | 258  | AtlassianGoalUpdate×1                |                                                  |
| atlassianUserInTeams                     | 21   | 1     | 0                   | 0          | 201  | AtlassianTeam×21                     |                                                  |
| atlassianTeamsBySpace (Jira space)       | 1    | 1     | 0                   | 0          | 276  | AtlassianTeam×1                      |                                                  |
| atlassianTeamMembers                     | 151  | 21    | 0                   | 0          | 2892 | AtlassianUser×151                    | 1/10/10/10/10/10/10/4/4/4/4/10/8/7/7/7/7/7/7/7/7 |
| spacesByAtlassianTeam                    | 2    | 21    | 0                   | 0          | 2162 | JiraSpace×1 ConfluenceSpace×1        | 2/0/…/0 (21 teams)                               |
| atlassianTeamsBySpace (Confluence space) | 1    | 1     | 0                   | 0          | 167  | AtlassianTeam×1                      |                                                  |
| confluencePageCreator                    | 1    | 1     | 0                   | 0          | 139  | AtlassianUser×1                      |                                                  |
| confluencePageContributors               | 1    | 1     | 0                   | 0          | 204  | AtlassianUser×1                      |                                                  |
| confluencePageOwners                     | 1    | 1     | 0                   | 0          | 105  | AtlassianUser×1                      |                                                  |

No query returned an error.

## Results

| Query                              | Works? | Rows                      | Paging OK?                         | Scopes                                                  | Notes                                                                                                                                              | Fallback if broken                                                                                             |
| ---------------------------------- | ------ | ------------------------- | ---------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| confluencePageCreator              | ✅     | 1                         | Single page                        | `page:confluence`, `user:atlassian`                     |                                                                                                                                                    | `GET /wiki/api/v2/pages/{id}` (`authorId`) · `read:page:confluence`                                            |
| confluencePageContributors         | ✅     | 1                         | Single page                        | `page:confluence`, `user:atlassian`                     | Only one contributor exists so far; multi-contributor pages untested until the Step 1B seed.                                                       | `GET /wiki/api/v2/pages/{id}/versions` (author per version) · `read:page:confluence`                           |
| confluencePageOwners               | ✅     | 1                         | Single page                        | `page:confluence`, `user:atlassian`                     | The reported null-user-node bug **did not reproduce** (0 null nodes). The client still counts null nodes.                                          | Creator + contributors (above), or `ownerId` from `GET /wiki/api/v2/pages/{id}`                                |
| atlassianUserAssignedJiraWorkItems | ✅     | 2                         | Single page                        | `user:atlassian`, `issue:jira`                          |                                                                                                                                                    | `POST /rest/api/3/search/jql` with `assignee = <id>` · `read:jira-work`                                        |
| atlassianUserReportedJiraWorkItems | ✅     | 2                         | Single page                        | `user:atlassian`, `issue:jira`                          |                                                                                                                                                    | Same, with `reporter = <id>` · `read:jira-work`                                                                |
| jiraSpaceWorkItems                 | ✅     | 2                         | Single page                        | `project:jira`, `issue:jira`                            | Most recently updated first.                                                                                                                       | Same, with `project = <key>` · `read:jira-work`                                                                |
| jiraWorkItemComments               | ✅     | 1 + 1                     | Single page each                   | `issue:jira`, `issue-comment:jira`                      | `since` **is a parameter** (default `P30D`), and `P3650D` was accepted. Our comments are from today, so old-comment retention is still unverified. | `GET /rest/api/3/issue/{issueIdOrKey}/comment` · `read:jira-work`. Keep it as a safety net, not the main path. |
| jiraWorkItemGoals                  | ✅     | 1 + 0                     | Single page each                   | `issue:jira`, `goal:atlassian`                          | Correct: only `USPK-2` is linked to the goal.                                                                                                      | No Forge-callable Goals REST API found in the docs → sample snapshot                                           |
| atlassianGoalUpdates               | ✅     | 1                         | Single page                        | `goal:atlassian`, `goal-update:atlassian`               |                                                                                                                                                    | Sample snapshot                                                                                                |
| atlassianUserGoalsAndProjects      | ✅     | 34                        | **Yes, 2 pages (25 + 9)**          | `user:atlassian`, `goal:atlassian`, `project:atlassian` | The only live multi-page result. Includes the bot's sample goals and projects.                                                                     | Sample snapshot                                                                                                |
| atlassianTeamMembers               | ✅     | 151 over 21 teams         | Single page per team (≤10 members) | `team:atlassian`, `user:atlassian`                      | 21 pages = 21 inputs, not one paged team.                                                                                                          | No Forge-callable Teams REST API found in the docs → sample snapshot                                           |
| atlassianUserInTeams               | ✅     | 21                        | Single page                        | `user:atlassian`, `team:atlassian`                      | The admin account is in 20 bot-provisioned teams plus ours.                                                                                        | Sample snapshot                                                                                                |
| atlassianTeamsBySpace              | ✅     | 1 (Jira) + 1 (Confluence) | Single page                        | `project:jira`, `space:confluence`, `team:atlassian`    | Works from both Jira and Confluence space ARIs.                                                                                                    | Sample snapshot                                                                                                |
| spacesByAtlassianTeam              | ✅     | 2                         | Single page per team               | `team:atlassian`, `project:jira`, `space:confluence`    | Returned our two spaces; the bot's teams have no linked spaces.                                                                                    | Sample snapshot                                                                                                |

All scopes above have the `read:graph:` prefix. `tests/curated.test.ts` checks in CI that every
one of them is declared in `manifest.yml`.

**What was and wasn't proven about paging**

- **Proven live.** A single input over 25 rows was paged with `after` and stopped correctly at
  `hasNextPage: false` (`atlassianUserGoalsAndProjects`).
- **Not seen live.** A short page with `hasNextPage: true` never occurred (0 in every row). The
  client handles it, and unit tests in `tests/twg.test.ts` cover it.

## Other observations

- **UI Kit text field drops characters.** The page-URL field in the spike (a controlled
  `Textfield` with `value` + `onChange`) lost characters while typing, so we entered the bare page
  id. Not fixed in the spike, which is throwaway. Product UI will be Custom UI with ADS components
  ([quality bar](quality-bar.md)).
- **Upgrading after a scope change** needs the major-version approval:
  `forge deploy -e development --approve MAJOR_VERSION_RULE`, then `forge install --upgrade`.
- **Demo site sample data.** The site has 21 teams and 151 users from the provisioning bot.
  - Content created by the bot (`provision-fy26-5-bot`) must stay out of scoring and out of our
    seed.
  - The real users in those teams could be useful members of the Step 1B seed teams.
- **Which accounts are bots.** The `AtlassianUser` fields for telling bots apart were not
  queried. The Jira user API exposes `accountType` (`GET /rest/api/3/user`, `read:jira-user`).
  Pick one source in Step 2.

## Implications for the engine

1. **The Teamwork Graph is the primary source, as the user.** Every query we need works. The
   scan is user-triggered and cached; the scheduled job refreshes only app-readable REST data
   ([D1](decisions.md)).
2. **Fan out in parallel, with a limit.**
   - Single queries took 100–800 ms. Fanning out over 21 teams took about 2–3 s sequentially.
   - A scan should run inputs concurrently, with a small concurrency limit, and show progress.
   - Invocation limits are 1,200 per user per minute and 300 per install per second
     ([limits](https://developer.atlassian.com/platform/forge/limits-invocation/)).
3. **Split work across invocations.** Keep each resolver call well inside 25 s, as the spike
   does: one query × one input.
4. **Scope by our spaces, not by the user.** `atlassianUserInTeams` and
   `atlassianUserGoalsAndProjects` return bot sample data. Start traversal from the spaces under
   analysis (`jiraSpaceWorkItems`, `atlassianTeamsBySpace`), and filter out bot accounts and
   bot-created items before scoring.
5. **Use a long comment window.** Pass an explicit `since` (e.g. `P3650D`) on
   `jiraWorkItemComments`, with REST as a fallback.
6. **Use a GraphSource port.**
   - Adapters: Teamwork Graph, REST, and a sample-snapshot fixture.
   - Goals and Teams have no REST fallback we could find, so the fixture adapter is their
     fallback.
7. **Treat an empty result as "unknown", not "zero".** Missing scopes fail silently. The engine
   should report "no data / possibly not granted" rather than claim a bus factor of 0.

## Step 1B: Northwind check and indexing lag

**What runs.** The spike page's **Northwind check** button runs the queries the engine will rely
on against the seeded Northwind data. It compares each answer with the ground truth:

| Queries                                                                   | Input                      |
| ------------------------------------------------------------------------- | -------------------------- |
| `jiraSpaceWorkItems`                                                      | The current space          |
| `atlassianTeamsBySpace` → `atlassianTeamMembers`, `spacesByAtlassianTeam` | Both Northwind teams       |
| `atlassianUserAssignedJiraWorkItems`                                      | Each of the six seed users |
| `jiraWorkItemComments` (`since: P3650D`)                                  | PAY-1                      |
| `confluencePageCreator` / `Contributors` / `Owners`                       | "Retry backoff design"     |
| `jiraWorkItemGoals`                                                       | PAY-1 and PAY-5            |

**How it compares.**

- The expected values are generated from the fixture and the seed record
  (`npm run check:build`), and a test keeps them in sync with the YAML.
- Every input is derived from the page context. There are no text fields.
- Users and teams are found through the graph itself (space → team → members), so a missing
  team shows up as FAIL further down, never as a silent pass.

**How lag is measured.**

- Content (Jira and Confluence) was written by seed run 2, which ended
  **2026-12-03 17:45:20 UTC**.
- Teams, the goal and the goal links were finished by hand at **2026-12-03 17:57 UTC**.
- Each check prints the minutes since both. A check where everything passes gives an **upper
  bound** on the indexing lag. If anything fails, it is re-run later until it passes.

**Results (app v3.2.0, run as the admin account): 17/17 PASS in both spaces.**

| Run (UTC)           | Space  | Result         | Min. since seed (17:45:20) | Min. since manual steps (17:57) |
| ------------------- | ------ | -------------- | -------------------------- | ------------------------------- |
| 2026-12-03 18:27:00 | NWPLAT | 17 PASS 0 FAIL | 42                         | 30                              |
| 2026-12-03 18:27:46 | PAY    | 17 PASS 0 FAIL | 42                         | 31                              |

What the graph returned, matching the ground truth exactly:

- **Work items:** NWPLAT has 12 and PAY has 40.
- **Teams:**
  - Northwind Payments = Ali Haddad, Lena Novak, Priya Raman, Sam Okafor, linked to NWP and PAY.
  - Northwind Platform = Mei Lin, Omar Farouk, linked to NWP and NWPLAT.
  - The admin is not a member of either team.
- **Assigned work items (any status):** Priya 14, Sam 10, Ali 16, Mei 6 (NWPLAT-1, 5, 6, 7, 9,
  11), Omar 6 (NWPLAT-2, 3, 4, 8, 10, 12), Lena none.
- **Comments on PAY-1:** 3, with `since: P3650D`.
- **"Retry backoff design":** creator, contributors and owners are all Priya Raman.
  - **Lena's two footer comments do not make her a contributor.** This confirms the R1/R2
    expectation directly from the graph.
- **Goals:** PAY-1 and PAY-5 each have exactly "Q1 2027: cut failed payments 30%".

**Indexing lag.** The first full check ran at about 18:15 UTC, after the `spacesByAtlassianTeam`
alias fix. Every signal was already queryable by then:

- **≤ 30 min** after the seed content was written,
- **≤ 19 min** after the manual steps (teams, goal, links).

These are upper bounds: no earlier check was run, so the real lag may be much shorter. The
engine therefore needs no special waiting period after a seed. A "data may still be indexing"
note is enough for content edited in the last ~30 minutes.

**Bug found and fixed on the way.**

- **Symptom:** `spacesByAtlassianTeam` failed GraphQL validation when one query selected `key`
  on both `JiraSpace` (`String!`) and `ConfluenceSpace` (`String`).
- **Fix:** labels are now selected under per-type aliases (`label_<Type>`), with a test.
- **Lesson for the engine:** fields with the same name but different nullability on sibling
  types need aliases.

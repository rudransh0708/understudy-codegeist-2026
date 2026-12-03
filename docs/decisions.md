# Decisions

Short records of decisions that shape the design. Newest last.

## D1 — The Teamwork Graph scan runs as the user; the scheduled job only refreshes REST data

**Date:** 2026-12-02 · **Status:** accepted

**Context.** The Teamwork Graph API can only be called on behalf of the current user: "Calls
always run as the current user; Forge apps can't call the Teamwork Graph API as the app"
([requestTeamworkGraph](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/)).
`asUser()` needs a user in context, so it is not available in `scheduledTrigger` or `webtrigger`
functions (Forge backend guide, "asApp versus asUser"). A nightly scheduled scan therefore cannot
read the graph.

**Decision.**

- The full graph scan runs **as the user** and is started by a user action: opening the
  Resilience page, pressing **Rescan**, or a Rovo agent / MCP action. Results are cached.
- The weekly `scheduledTrigger` refreshes only what the Jira and Confluence REST APIs can read
  **as the app**. Graph-derived scores are then labelled **"stale since <date>"** until the next
  user-triggered scan.

**Options considered.**

| Option                                                       | Outcome                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scheduled scan calling the graph `asUser()`                  | Not possible: no user in context.                                                                                                                                                                                                                                                                                                                                                                           |
| Offline user impersonation                                   | Rejected. The documented flow exchanges an app system token on a **Forge Remote** (off-platform backend) ([docs](https://developer.atlassian.com/platform/forge/remote/calling-product-apis/)). That adds infrastructure and conflicts with the Teamwork Graph "Runs on Atlassian" recommendation ([limitations](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/)). |
| User-triggered scan + cache, scheduled REST refresh (chosen) | Works within Forge limits, and every scan respects the viewer's permissions.                                                                                                                                                                                                                                                                                                                                |

**Consequences.**

- Each scan only sees what the triggering user can see. This is good for privacy. It also means
  a cached result must never be shown to a viewer who could not see the underlying items. Key
  the cache by viewer, or filter cached items by the viewer's access, when the cache is built
  (Step 2).
- Resolver invocations are limited to 25 s
  ([invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)), so a
  large scan has to be split. Whether an async-event consumer pushed from a user invocation can
  still call `asUser()` is **not confirmed by the docs**; test it in Step 2 before relying on it.
- Caching needs Forge storage (`storage:app` scope), to be added when the cache is built.

## D2 — Curated Teamwork Graph queries only

**Date:** 2026-12-02 · **Status:** accepted

Use only curated queries
([docs](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/)). Raw
`cypherQuery` is unavailable to new apps. Persisted Cypher needs a registration endpoint that
developers report returning 502. Anything curated queries can't answer comes from Jira or
Confluence REST, or from the sample snapshot. See
[spike-teamwork-graph.md](spike-teamwork-graph.md) for which queries work.

## D3 — Graph first; every REST fallback is logged and counted

**Date:** 2026-12-03 · **Status:** accepted

The Teamwork Graph (curated queries, as the user) is the primary source for every signal the
README or submission attributes to it. A Jira/Confluence REST call happens only when:

- a curated query is missing for that signal,
- a curated query fails, or
- a curated query is known to be incomplete.

The documented cases are in [spike-teamwork-graph.md](spike-teamwork-graph.md).

**Consequences.**

- Each signal the engine stores carries its source: `teamwork-graph`, `rest` or `fixture`.
- Every fallback call is logged with the reason.
- Each scan reports the share of signals that came from the graph. The submission quotes that
  number, not a claim.
- Space roles, permissions, followers and watchers are never signals from any source (rule R8 in
  [northwind.md](northwind.md)).

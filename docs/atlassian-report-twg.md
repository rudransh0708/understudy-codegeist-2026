# Draft report: intermittent Teamwork Graph "not permitted" errors after a major upgrade

Draft for the Atlassian developer community (Forge, Teamwork Graph), or a DEVHELP ticket.
Not yet posted.

---

**Title:** Teamwork Graph: `requestTeamworkGraph` (asUser) fails intermittently with "User is
not permitted to query this organization" since a major version upgrade

**App:** `ari:cloud:ecosystem::app/68fd3d25-70ea-4c28-a1f5-6d51ef8290f0`. Development
environment, Jira, one site. `@forge/api` 8.5.1, `nodejs24.x`.

**What happens.** Since we deployed and upgraded to major version 5 (2026-12-04, about
10:35Z), most curated-query calls from the app fail, at random per request:

```
User is not permitted to query this organization; The field at path '/graphStore/cypherQueryV2'
was declared as a non null type, but the code involved in retrieving data has wrongly returned
a null value.
```

The HTTP status is 200 with 0 rows. The same request, a few seconds apart, sometimes succeeds.
Roughly 70–95% fail. It happens in resolver functions and in Rovo action functions. On major
versions 3 and 4 (2026-12-03) the same queries never failed: 17/17 checks passed, and a
151-request scan had 0 errors.

**Example query** (curated, called with `api.asUser().requestTeamworkGraph`):

```graphql
query understudy_jiraWorkItemComments_P3650D(
  $input: ID!
  $first: Int
  $after: String
  $since: String!
) {
  jiraWorkItemComments(id: $input, first: $first, after: $after, since: $since) {
    edges {
      node {
        __typename
        ... on JiraWorkItemComment {
          id
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
```

**What we ruled out:**

- **Query context:** the runtime `contextAri` is the Jira site ARI. Sending
  `X-Query-Context: ari:cloud:jira::site/<cloudId>` and `operationName` explicitly makes no
  difference.
- **User access:** the same query run as the same user in the browser, against
  `/gateway/api/graphql/twg`, always succeeds.
- **Admin grants:** in Connected apps → the app → Authorization, all 10 "Read … via Teamwork
  Graph" permissions are on, and nothing is pending. Toggling one off and on did not help.
- **Rovo modules:** removing `rovo:mcp` and `app.rovo` (a minor version) did not help.
- **Incidents:** status.atlassian.com reported all systems operational.

**What changed in major version 5:** added the scopes `read:jira-work` and `read:jira-user`, a
`rovo:agent` with two `action`s, `rovo:mcp`, `app.rovo` metadata and an `llm` module. The CLI
upgrade (`forge install --upgrade`) was approved by an org admin. `forge eligibility`: eligible.

**Request ids:**

- Failing: `request_id` 5b73cc09-0c81-43f7-a7a4-76d886fc4d4c, `atl-traceid`
  6f992ceae29641a08ca01694e56a8665 (2026-12-04 ~12:22Z).
- Succeeding, same query, same minute: `request_id` 864c10a9-e044-4016-971d-2738913262e0.

**Questions:**

1. Is this a known issue with the org-level authorization of Forge installations after a major
   upgrade, or with apps that declare `llm` or Rovo modules?
2. Is there anything an admin or developer should re-grant, short of uninstalling and
   reinstalling?

For a private DEVHELP ticket, also give the site URL and cloudId. They are left out of this
public draft.

---

## Follow-up, 9 Dec 2026: "Permission checks are temporarily unavailable"

A second kind of failure, on the same app and site, with no change on our side. Curated
queries run as the user (`requestTeamworkGraph`, asUser) return HTTP 200 with:

```
Permission checks are temporarily unavailable. Please retry after a short delay.; The field at
path '/graphStore/cypherQueryV2' was declared as a non null type, but the code involved in
retrieving data has wrongly returned a null value.
```

It affects every query we use (work items, teams, members, comments, page contributors and
owners, goals), not one in particular. The response has no `Retry-After` header and no delay
in the text.

**What the app now does (v6.5.x).** The app treats this as transient, like a 429. It backs off
up to 3 times per call (2 s, 5 s, 10 s, or the server's delay if one is given). When the wait
doesn't fit the invocation's budget, it pauses the scan and resumes it ("Atlassian is busy,
retrying in N s…"). A scan is marked degraded only if the error persists after that.

**Occurrences and request ids (from `forge logs`, development environment):**

- **2026-12-09 08:54Z (12:54 Abu Dhabi).** All 9 graph calls the app logged in that minute failed:

  | Time (UTC)   | Query                      | `request_id`                         | `atl-traceid`                    |
  | ------------ | -------------------------- | ------------------------------------ | -------------------------------- |
  | 08:54:15.951 | jiraSpaceWorkItems         | 329b9b72-b824-4f43-8bb0-74d533b6b8b0 | f5a48718c6b44c14be96172a15262a44 |
  | 08:54:16.665 | jiraSpaceWorkItems         | e3900e49-9e72-4ca0-9eb3-ddd4c03e3695 | b257fc1c1951469eaa4e101c6cc85977 |
  | 08:54:17.964 | atlassianTeamsBySpace      | 08c9e208-ae7f-481b-bbf6-1d8690de03c3 | 2f6abc2ca3194a538da24135726c35c6 |
  | 08:54:18.886 | atlassianTeamMembers       | f0cc250d-1abe-49c9-b068-72cbf08afe06 | 569c5fdd99904e7f8629dc5b8aedc8ba |
  | 08:54:19.490 | spacesByAtlassianTeam      | b32c6762-4945-407c-8cb7-22b433a096f0 | 9e6c29c603ab4da59ba2c80a505d24bc |
  | 08:54:20.081 | jiraWorkItemComments       | a3abcb75-aa67-4568-8f03-9ccdad72669c | e05ff92cc92242a386d9bb1a0c0ab9a4 |
  | 08:54:22.899 | confluencePageContributors | 0f1d6154-b314-4a71-b1a4-cbf942a10975 | 546e590aa1d24f6092d30d130313c75d |
  | 08:54:23.460 | confluencePageOwners       | d0021e3b-9f06-4535-a463-e7cf846dd566 | dba776e0a59b4fd680060efa2ea6a7d4 |
  | 08:54:24.948 | jiraWorkItemGoals          | 59eb9b25-5366-499c-b110-e6a4d26d6255 | 3a36710e0c994243bd845ea99ba331c4 |

- **2026-12-09 ≈15:45Z (≈19:45 Abu Dhabi), PAY rescan on v6.5.0.** The scan warning showed
  `atlassianUserWorkQuery failed: Permission checks are temporarily unavailable…`. Request
  ids: _not yet recorded_. At 15:57Z, `forge logs` (development and production, `--since 1d`)
  had no entries after 09:59Z, so these ids still need to be copied in from the logs.

**Question.** Is "Permission checks are temporarily unavailable" a known, transient condition
of the Teamwork Graph permission service? If so, is there a recommended retry delay, or a
header we should read?

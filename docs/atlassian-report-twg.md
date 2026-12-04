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

// GraphQL documents for the scan: curated queries only (D2), with the fields each step needs.
// Every field is in the object-type reference:
//   https://developer.atlassian.com/platform/teamwork-graph/curated-queries/
//   https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItem/
//   https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItemComment/
//   https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/ConfluencePage/
//   https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraSpace/
//   https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/ConfluenceSpace/
// Union fragments alias same-named fields per type (jiraKey / confluenceKey): JiraSpace.key is
// String! and ConfluenceSpace.key is String, and GraphQL can't merge the two (Step 1A).
// AtlassianUser.email is never selected.

const connection = (
  field: string,
  arg: string,
  extraVars: string,
  extraArgs: string,
  node: string,
) =>
  `query understudy_${field}($input: ID!, $first: Int, $after: String${extraVars}) {
  ${field}(${arg}: $input, first: $first, after: $after${extraArgs}) {
    edges { node { __typename ${node} } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const USER = '__typename ... on AtlassianUser { id name }';

export interface Query {
  document: string;
  /** The connection field in `data`. */
  field: string;
  variables?: Record<string, unknown>;
}

const q = (field: string, arg: string, node: string, since = false): Query => ({
  document: connection(
    field,
    arg,
    since ? ', $since: String!' : '',
    since ? ', since: $since' : '',
    node,
  ),
  field,
  ...(since && { variables: { since: 'P3650D' } }),
});

export const QUERIES = {
  teamsBySpace: q('atlassianTeamsBySpace', 'spaceAri', '... on AtlassianTeam { id displayName }'),
  teamMembers: q('atlassianTeamMembers', 'teamAri', '... on AtlassianUser { id name }'),
  spacesByTeam: q(
    'spacesByAtlassianTeam',
    'teamAri',
    '... on JiraSpace { id jiraKey: key jiraName: name } ' +
      '... on ConfluenceSpace { id confluenceKey: key confluenceName: name }',
  ),
  spaceWorkItems: q(
    'jiraSpaceWorkItems',
    'spaceAri',
    '... on JiraWorkItem { id key summary dueAt createdAt issueType { name } ' +
      `status { statusCategory { key } } assignee { ${USER} } reporter { ${USER} } }`,
  ),
  // `since` defaults to P30D; ten years keeps every comment (Step 1A).
  workItemComments: q(
    'jiraWorkItemComments',
    'id',
    `... on JiraWorkItemComment { id content createdAt author { ${USER} } }`,
    true,
  ),
  workItemGoals: q('jiraWorkItemGoals', 'id', '... on AtlassianGoal { id name }'),
  pageContributors: q('confluencePageContributors', 'id', '... on AtlassianUser { id name }'),
  // Pages a person worked on. No curated query lists a space's pages, so pages are discovered
  // through the work of the team's members.
  // Workload (R3, D10): open assigned work items per person, site-wide.
  userAssigned: q(
    'atlassianUserAssignedJiraWorkItems',
    'userId',
    '... on JiraWorkItem { id status { statusCategory { key } } }',
  ),
  userWork: q(
    'atlassianUserWorkQuery',
    'userId',
    '... on ConfluencePage { id pageId title createdAt lastUpdatedAt space { id } ' +
      `author { ${USER} } owner { ${USER} } content { atlasDocFormat { value } } }`,
  ),
} as const;

export const ari = {
  jiraProject: (cloudId: string, projectId: string) =>
    `ari:cloud:jira:${cloudId}:project/${projectId}`,
  confluenceSpace: (cloudId: string, spaceId: string) =>
    `ari:cloud:confluence:${cloudId}:space/${spaceId}`,
  issue: (cloudId: string, issueId: string) => `ari:cloud:jira:${cloudId}:issue/${issueId}`,
  page: (cloudId: string, pageId: string) => `ari:cloud:confluence:${cloudId}:page/${pageId}`,
  user: (accountId: string) => `ari:cloud:identity::user/${accountId}`,
};

/** The last path segment of an ARI: the account id, issue id, page id, project id… */
export const tail = (id: string) => id.slice(id.lastIndexOf('/') + 1);

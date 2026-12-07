// Catalog of the Teamwork Graph curated queries under test.
// Names, arguments and pagination: https://developer.atlassian.com/platform/teamwork-graph/curated-queries/
// Scope per object type:            https://developer.atlassian.com/platform/teamwork-graph/scopes/
//
// A curated query needs a scope for the object type it starts from AND every type it returns.
// A missing scope is not an error: the rows are silently dropped, so keep `scopes` accurate and
// make sure each one is declared in manifest.yml (tests/curated.test.ts checks this).

/** Which kind of ARI a query takes as its single required argument. */
export type InputKind =
  'user' | 'jiraSpace' | 'confluenceSpace' | 'workItem' | 'page' | 'goal' | 'team';

export interface CuratedQuery {
  /** Unique key for this test case (a field may be tested with different arguments). */
  key: string;
  /** GraphQL field name, exactly as in the docs' curated-query table. */
  field: string;
  /** GraphQL argument name for the input ARI, as listed in the docs. */
  argName: 'userId' | 'id' | 'teamAri' | 'spaceAri' | 'goalId';
  input: InputKind;
  /** Concrete node types we select with inline fragments (the edge node is a union). */
  nodeTypes: string[];
  scopes: string[];
  /** Optional ISO-8601 duration for fields that take a `since` window. */
  since?: string;
}

const S = {
  user: 'read:graph:user:atlassian',
  page: 'read:graph:page:confluence',
  confluenceSpace: 'read:graph:space:confluence',
  issue: 'read:graph:issue:jira',
  issueComment: 'read:graph:issue-comment:jira',
  jiraSpace: 'read:graph:project:jira',
  goal: 'read:graph:goal:atlassian',
  goalUpdate: 'read:graph:goal-update:atlassian',
  atlassianProject: 'read:graph:project:atlassian',
  team: 'read:graph:team:atlassian',
} as const;

/** Listed in dependency order: earlier queries discover the ARIs later ones need. */
export const CURATED_QUERIES: readonly CuratedQuery[] = [
  {
    key: 'atlassianUserAssignedJiraWorkItems',
    field: 'atlassianUserAssignedJiraWorkItems',
    argName: 'userId',
    input: 'user',
    nodeTypes: ['JiraWorkItem'],
    scopes: [S.user, S.issue],
  },
  {
    key: 'atlassianUserReportedJiraWorkItems',
    field: 'atlassianUserReportedJiraWorkItems',
    argName: 'userId',
    input: 'user',
    nodeTypes: ['JiraWorkItem'],
    scopes: [S.user, S.issue],
  },
  {
    key: 'jiraSpaceWorkItems',
    field: 'jiraSpaceWorkItems',
    argName: 'spaceAri',
    input: 'jiraSpace',
    nodeTypes: ['JiraWorkItem'],
    scopes: [S.jiraSpace, S.issue],
  },
  {
    key: 'jiraWorkItemComments',
    field: 'jiraWorkItemComments',
    argName: 'id',
    input: 'workItem',
    nodeTypes: ['JiraWorkItemComment'],
    scopes: [S.issue, S.issueComment],
  },
  {
    // Same field with a 10-year window: checks that `since` overrides the P30D default.
    key: 'jiraWorkItemComments_P3650D',
    field: 'jiraWorkItemComments',
    argName: 'id',
    input: 'workItem',
    nodeTypes: ['JiraWorkItemComment'],
    scopes: [S.issue, S.issueComment],
    since: 'P3650D',
  },
  {
    key: 'jiraWorkItemGoals',
    field: 'jiraWorkItemGoals',
    argName: 'id',
    input: 'workItem',
    nodeTypes: ['AtlassianGoal'],
    scopes: [S.issue, S.goal],
  },
  {
    key: 'atlassianUserGoalsAndProjects',
    field: 'atlassianUserGoalsAndProjects',
    argName: 'userId',
    input: 'user',
    nodeTypes: ['AtlassianGoal', 'AtlassianProject'],
    scopes: [S.user, S.goal, S.atlassianProject],
  },
  {
    key: 'atlassianGoalUpdates',
    field: 'atlassianGoalUpdates',
    argName: 'goalId',
    input: 'goal',
    nodeTypes: ['AtlassianGoalUpdate'],
    scopes: [S.goal, S.goalUpdate],
  },
  {
    key: 'atlassianUserInTeams',
    field: 'atlassianUserInTeams',
    argName: 'userId',
    input: 'user',
    nodeTypes: ['AtlassianTeam'],
    scopes: [S.user, S.team],
  },
  {
    key: 'atlassianTeamsBySpace',
    field: 'atlassianTeamsBySpace',
    argName: 'spaceAri',
    input: 'jiraSpace',
    nodeTypes: ['AtlassianTeam'],
    scopes: [S.jiraSpace, S.confluenceSpace, S.team],
  },
  {
    key: 'atlassianTeamMembers',
    field: 'atlassianTeamMembers',
    argName: 'teamAri',
    input: 'team',
    nodeTypes: ['AtlassianUser'],
    scopes: [S.team, S.user],
  },
  {
    key: 'spacesByAtlassianTeam',
    field: 'spacesByAtlassianTeam',
    argName: 'teamAri',
    input: 'team',
    nodeTypes: ['JiraSpace', 'ConfluenceSpace'],
    scopes: [S.team, S.jiraSpace, S.confluenceSpace],
  },
  {
    // Same field started from the Confluence space that spacesByAtlassianTeam discovers.
    key: 'atlassianTeamsBySpace_confluence',
    field: 'atlassianTeamsBySpace',
    argName: 'spaceAri',
    input: 'confluenceSpace',
    nodeTypes: ['AtlassianTeam'],
    scopes: [S.confluenceSpace, S.team],
  },
  {
    key: 'confluencePageCreator',
    field: 'confluencePageCreator',
    argName: 'id',
    input: 'page',
    nodeTypes: ['AtlassianUser'],
    scopes: [S.page, S.user],
  },
  {
    key: 'confluencePageContributors',
    field: 'confluencePageContributors',
    argName: 'id',
    input: 'page',
    nodeTypes: ['AtlassianUser'],
    scopes: [S.page, S.user],
  },
  {
    key: 'confluencePageOwners',
    field: 'confluencePageOwners',
    argName: 'id',
    input: 'page',
    nodeTypes: ['AtlassianUser'],
    scopes: [S.page, S.user],
  },
  // Step 2 finds a team's pages through its members' work: no curated query lists a space's
  // pages. It returns many types; the scan selects pages only (and their space).
  {
    key: 'atlassianUserWorkQuery',
    field: 'atlassianUserWorkQuery',
    argName: 'userId',
    input: 'user',
    nodeTypes: ['ConfluencePage'],
    scopes: [S.user, S.page, S.confluenceSpace],
  },
];

export function findCuratedQuery(key: string): CuratedQuery | undefined {
  return CURATED_QUERIES.find((q) => q.key === key);
}

/** Builds the GraphQL document for one page of a curated query. */
/**
 * The display field selected per node type, so results can be matched against the ground truth.
 * Field names are from the object-type reference, e.g.
 * https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItem/
 * AtlassianUser.email exists but is deliberately never selected.
 */
export const LABEL_FIELDS: Readonly<Record<string, string>> = {
  JiraWorkItem: 'key',
  AtlassianUser: 'name',
  AtlassianTeam: 'displayName',
  JiraSpace: 'key',
  ConfluenceSpace: 'key',
  AtlassianGoal: 'name',
};

/**
 * Each type's label gets its own alias (label_<Type>). GraphQL cannot merge same-named fields of
 * different types in one selection, and JiraSpace.key is `String!` while ConfluenceSpace.key is
 * `String`, so an unaliased `key` on both made spacesByAtlassianTeam fail validation.
 * https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraSpace/
 * https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/ConfluenceSpace/
 */
export const labelAlias = (type: string) => `label_${type}`;

export function buildQueryDocument(q: CuratedQuery): string {
  const fragments = q.nodeTypes
    .map((t) => {
      const field = LABEL_FIELDS[t];
      return `... on ${t} { id${field ? ` ${labelAlias(t)}: ${field}` : ''} }`;
    })
    .join(' ');
  const sinceVar = q.since ? ', $since: String!' : '';
  const sinceArg = q.since ? ', since: $since' : '';
  return `query understudy_${q.key}($input: ID!, $first: Int, $after: String${sinceVar}) {
  ${q.field}(${q.argName}: $input, first: $first, after: $after${sinceArg}) {
    edges { node { __typename ${fragments} } }
    pageInfo { hasNextPage endCursor }
  }
}`;
}

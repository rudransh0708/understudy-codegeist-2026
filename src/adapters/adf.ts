// Finds the Jira work items a Confluence page links to: browse URLs in text, links and smart
// cards, anywhere in the page body (ADF JSON or plain text).
const BROWSE = /\/browse\/([A-Z][A-Z0-9_]+-\d+)/g;

export function linkedIssueKeys(body: string): string[] {
  return [...new Set([...body.matchAll(BROWSE)].map((m) => m[1] as string))].sort();
}

// Atlassian Document Format builders for descriptions, comments and page bodies.
// https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/

export interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  text?: string;
}

export const text = (t: string): AdfNode => ({ type: 'text', text: t });
export const paragraph = (t: string): AdfNode => ({ type: 'paragraph', content: [text(t)] });
export const heading = (t: string, level = 2): AdfNode => ({
  type: 'heading',
  attrs: { level },
  content: [text(t)],
});
export const doc = (...content: AdfNode[]): AdfNode & { version: 1 } => ({
  type: 'doc',
  version: 1,
  content,
});

/** A Confluence decision (ADF decisionList with one DECIDED item). localId must be stable. */
export const decision = (localId: string, t: string): AdfNode => ({
  type: 'decisionList',
  attrs: { localId: `${localId}-list` },
  content: [{ type: 'decisionItem', attrs: { localId, state: 'DECIDED' }, content: [text(t)] }],
});

/** Plain text of an ADF tree (used to match existing comments on a re-run). */
export function plainText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as AdfNode;
  return (n.text ?? '') + (n.content ?? []).map(plainText).join('');
}

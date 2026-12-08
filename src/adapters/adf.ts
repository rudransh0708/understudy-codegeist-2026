// Finds the Jira work items a Confluence page links to: browse URLs in text, links and smart
// cards, anywhere in the page body (ADF JSON or plain text).
const BROWSE = /\/browse\/([A-Z][A-Z0-9_]+-\d+)/g;

export function linkedIssueKeys(body: string): string[] {
  return [...new Set([...body.matchAll(BROWSE)].map((m) => m[1] as string))].sort();
}

/** Plain text from Atlassian Document Format (descriptions and REST comment bodies). */
export function adfToText(node: unknown): string {
  if (!node || typeof node !== 'object') return typeof node === 'string' ? node : '';
  const n = node as { type?: string; text?: string; content?: unknown[] };
  if (n.type === 'text') return n.text ?? '';
  const inner = (n.content ?? []).map(adfToText).join(n.type === 'doc' ? '\n' : '');
  return n.type === 'paragraph' || n.type === 'heading' || n.type === 'listItem'
    ? `${inner}\n`
    : inner;
}

/**
 * A page's citable blocks, in order: paragraphs, each decision item and each list item.
 * Headings are left out (a title alone supports nothing). A brief cites one block, not the
 * whole page, so the ≥ 30% overlap check stays as strict as it is for one comment.
 */
export function adfBlocks(doc: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const n = node as { type?: string; content?: unknown[] };
    if (n.type === 'heading') return;
    if (
      n.type === 'paragraph' ||
      n.type === 'decisionItem' ||
      n.type === 'taskItem' ||
      n.type === 'listItem' ||
      n.type === 'codeBlock'
    ) {
      const text = adfToText(n).replace(/\s+/g, ' ').trim();
      if (text) out.push(text);
      return;
    }
    for (const c of n.content ?? []) walk(c);
  };
  walk(doc);
  return out;
}

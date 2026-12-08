// Splits brief text on "[comment <id>]" markers (the form the prompt shows the model), so the UI
// can link each one to its comment. Pure: shared by the UI and tests.
export type CitedPart = { kind: 'text'; text: string } | { kind: 'cite'; id: string };

const MARKER = /\[comment ([^\]\s]+)\]/g;

export function splitCitations(text: string): CitedPart[] {
  const parts: CitedPart[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKER)) {
    const before = text.slice(last, m.index).trim();
    if (before) parts.push({ kind: 'text', text: before });
    parts.push({ kind: 'cite', id: m[1] as string });
    last = (m.index ?? 0) + m[0].length;
  }
  const rest = text.slice(last).trim();
  if (rest || !parts.length) parts.push({ kind: 'text', text: rest });
  return parts;
}

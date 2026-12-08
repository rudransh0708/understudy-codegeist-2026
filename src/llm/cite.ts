// Splits brief text on comment markers, so the UI can link each one to its comment. The model
// writes the form the prompt shows ("[comment 84921]") but also lists several in one bracket
// ("[comment 84903, comment 84904]", live 8 Dec). Pure: shared by the UI and tests.
// Page sections are cited the same way: "[page 123#3]".
export type CitedPart = { kind: 'text'; text: string } | { kind: 'cite'; id: string };

const MARKER = /\[(?:comments?|pages?) ([^\]]+)\]/g;
const ID = /^[\w:.#-]+$/;

/** "84903, comment 84904" → ['84903', '84904']; null if anything in it isn't an id. */
function idsIn(inner: string): string[] | null {
  const ids = inner
    .split(/\s*(?:,|;|\band\b)\s*/)
    .map((s) => s.replace(/^(?:comments?|pages?)\s+/, '').trim())
    .filter(Boolean);
  return ids.length && ids.every((id) => ID.test(id)) ? ids : null;
}

export function splitCitations(text: string): CitedPart[] {
  const parts: CitedPart[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKER)) {
    const ids = idsIn(m[1] as string);
    if (!ids) continue; // Not a citation list: leave it in the text.
    const before = text.slice(last, m.index).trim();
    if (before) parts.push({ kind: 'text', text: before });
    for (const id of ids) parts.push({ kind: 'cite', id });
    last = (m.index ?? 0) + m[0].length;
  }
  const rest = text.slice(last).trim();
  if (rest || !parts.length) parts.push({ kind: 'text', text: rest });
  return parts;
}

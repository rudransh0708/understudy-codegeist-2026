// Retrieval for the brief: the unit's item, its children and every comment on them, from the
// scan's snapshot (graph first, D3), plus each linked Confluence page: its body (read as the
// user at brief time, read:page:confluence) and its comments (from the scan). The description
// comes from Jira REST at brief time (it is not a graph field the scan keeps). Pure.
import { buildUnits } from '../engine/scope';
import type { Snapshot } from '../engine/types';
import { adfBlocks } from '../adapters/adf';
import type { BriefInput } from './brief';

/** A linked page's body as fetched for the brief, or why it could not be read. */
export type PageText =
  | {
      id: string;
      title: string;
      adf: unknown;
      /** The page's comments read live at brief time (id → text), over the scan's copy. */
      comments?: { id: string; text: string }[];
    }
  | { id: string; error: string };

const STATUS = { todo: 'to do', in_progress: 'in progress', done: 'done' } as const;

/**
 * Where a citation points: a Jira comment's item key (/browse/KEY?focusedCommentId=ID), or
 * "page:<pageId>" for a page section or a page comment.
 */
export type CitationTargets = Record<string, string>;

export function briefInputFrom(
  s: Snapshot,
  unitId: string,
  description: string,
  pageTexts: readonly PageText[] = [],
): { input: BriefInput; citations: CitationTargets } {
  const { units } = buildUnits(s);
  const unit = units.find((u) => u.id === unitId);
  if (!unit || unit.kind === 'page')
    throw new Error('A brief is written for a work item or an epic, not a page');
  const items = new Map(s.workItems.map((w) => [w.id, w]));
  const names = new Map(s.people.map((p) => [p.id, p.name]));
  const keyOf = (id: string) => items.get(id)?.key ?? items.get(id)?.title ?? id;
  const root = items.get(unitId);
  if (!root) throw new Error(`unknown item ${unitId}`);
  const assignee = (id: string) =>
    s.edges.find((e) => e.type === 'assigned' && e.targetId === id)?.personId;
  const children = unit.itemIds
    .filter((id) => id !== unitId)
    .map((id) => items.get(id))
    .filter((w): w is NonNullable<typeof w> => !!w)
    .sort((a, b) => keyOf(a.id).localeCompare(keyOf(b.id), undefined, { numeric: true }));
  const inUnit = new Set(unit.itemIds);
  const docs = s.pages.filter((p) => p.documents.some((d) => inUnit.has(d)));
  const pageTitle = new Map(docs.map((p) => [p.id, p.title]));
  // Comments on the item, its children and its linked pages.
  const fetched = new Map(pageTexts.map((p) => [p.id, p]));
  // A page comment's text read live wins over the scan's copy (scans before 9 Dec kept none).
  const liveText = new Map(
    pageTexts.flatMap((p) =>
      ('comments' in p ? (p.comments ?? []) : []).map((c) => [c.id, c.text]),
    ),
  );
  const all = s.comments
    .filter((c) => inUnit.has(c.targetId) || pageTitle.has(c.targetId))
    .map((c) => ({ ...c, text: (liveText.get(c.id) ?? c.text).trim() }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  // A comment with no text can support nothing: named as not included, never sent as empty.
  const comments = all.filter((c) => c.text);
  const blank = all.filter((c) => !c.text);
  const pages = docs.flatMap((p) => {
    const t = fetched.get(p.id);
    if (!t || 'error' in t) return [];
    const blocks = adfBlocks(t.adf).map((text, i) => ({ id: `${p.id}#${i + 1}`, text }));
    const authors = [
      ...new Set(
        s.edges
          .filter((e) => e.targetId === p.id && (e.type === 'created' || e.type === 'edited'))
          .map((e) => names.get(e.personId))
          .filter((n): n is string => !!n),
      ),
    ];
    return blocks.length ? [{ id: p.id, title: p.title, authors, blocks }] : [];
  });
  const read = new Set(pages.map((p) => p.id));
  const where = (id: string) => (pageTitle.has(id) ? `'${pageTitle.get(id)}'` : keyOf(id));
  return {
    input: {
      item: {
        key: keyOf(unitId),
        title: root.title,
        status: STATUS[root.status],
        due: root.due,
        description,
      },
      children: children.map((c) => {
        const a = assignee(c.id);
        return {
          key: keyOf(c.id),
          title: c.title,
          status: STATUS[c.status],
          assignee: a ? (names.get(a) ?? null) : null,
        };
      }),
      comments: comments.map((c) => ({
        id: c.id,
        itemKey: where(c.targetId),
        author: names.get(c.authorId) ?? 'someone',
        text: c.text,
      })),
      pages,
      team: s.people.filter((p) => p.accountType === 'atlassian').map((p) => p.name),
      // Stated by the app, never left to the model: a page that could not be read.
      missing: [
        ...docs
          .filter((p) => !read.has(p.id))
          .map((p) => {
            const t = fetched.get(p.id);
            const why = t && 'error' in t ? t.error : 'not fetched';
            return `the linked Confluence page '${p.title}' (could not be read: ${why})`;
          }),
        ...(blank.length
          ? [
              `${blank.length} comment${blank.length > 1 ? 's' : ''} whose text could not be read (on ${[
                ...new Set(blank.map((c) => where(c.targetId))),
              ].join(', ')})`,
            ]
          : []),
      ],
    },
    citations: Object.fromEntries([
      ...comments.map((c) => [
        c.id,
        pageTitle.has(c.targetId) ? `page:${c.targetId}` : keyOf(c.targetId),
      ]),
      ...pages.flatMap((p) => p.blocks.map((b) => [b.id, `page:${p.id}`])),
    ]),
  };
}

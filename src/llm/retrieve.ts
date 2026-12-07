// Retrieval for the brief: the unit's item, its children and every comment on them, from the
// scan's snapshot (graph first, D3). The description comes from Jira REST at brief time (it is
// not a graph field the scan keeps). Pure.
import { buildUnits } from '../engine/scope';
import type { Snapshot } from '../engine/types';
import type { BriefInput } from './brief';

const STATUS = { todo: 'to do', in_progress: 'in progress', done: 'done' } as const;

/** Where a citation points: the comment's item key, for /browse/KEY?focusedCommentId=ID. */
export type CitationTargets = Record<string, string>;

export function briefInputFrom(
  s: Snapshot,
  unitId: string,
  description: string,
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
  const comments = s.comments
    .filter((c) => inUnit.has(c.targetId))
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const docs = s.pages.filter((p) => p.documents.some((d) => inUnit.has(d)));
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
        itemKey: keyOf(c.targetId),
        author: names.get(c.authorId) ?? 'someone',
        text: c.text,
      })),
      // Page content needs read:page:confluence, which joins Step 4's single major upgrade.
      missing: docs.map(
        (p) => `the linked Confluence page '${p.title}' (page content arrives in Step 4)`,
      ),
    },
    citations: Object.fromEntries(comments.map((c) => [c.id, keyOf(c.targetId)])),
  };
}

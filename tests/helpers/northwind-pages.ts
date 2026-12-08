// Northwind page bodies as the seed writes them (seed/seed.ts pageBody): the body paragraph,
// "Related work: <epic>", then the decision under a "Decisions" heading. Read from the spec,
// never changed. The fixture has no page bodies; briefs in tests and the eval read these.
import { decision, doc, heading, paragraph } from '../../seed/lib/adf';
import { loadSpec } from '../../seed/lib/spec';

const spec = loadSpec();

/** The page's title and ADF, by fixture id ("nw:item:retry-backoff-design"). */
export function northwindPage(id: string): { title: string; adf: unknown } {
  const p = spec.pages.find((x) => `nw:item:${x.id}` === id);
  if (!p) throw new Error(`no Northwind page ${id}`);
  const epic = p.relatesTo ? spec.epics.find((e) => e.id === p.relatesTo) : undefined;
  const d = p.decision ? spec.decisions.find((x) => x.id === p.decision) : undefined;
  return {
    title: p.title,
    adf: doc(
      paragraph(p.body),
      ...(epic ? [paragraph(`Related work: ${epic.title}`)] : []),
      ...(d ? [heading('Decisions'), decision(`nw-${d.id}`, `${d.what} Why: ${d.why}`)] : []),
    ),
  };
}

/** Every page a unit's brief would read, as retrieval expects them. */
export const northwindPages = (ids: readonly string[]) =>
  ids.map((id) => ({ id, ...northwindPage(id) }));

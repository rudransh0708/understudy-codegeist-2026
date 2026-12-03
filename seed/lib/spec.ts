// Types and loader for seed/northwind.yaml, the single source of truth for Northwind.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

export const SPEC_PATH = fileURLToPath(new URL('../northwind.yaml', import.meta.url));

export type Fragility = 'high' | 'medium' | 'low';
export type Status = 'todo' | 'in_progress' | 'done';

export interface Person {
  key: string;
  env: number;
  name: string;
  role: string;
  team: string;
}
export interface Comment {
  author: string;
  text: string;
}
export interface Expected {
  fragility: Fragility;
  knowers: string[];
  understudy: string | null;
  tests: string;
  reason: string;
}
export interface Epic {
  id: string;
  space: string;
  title: string;
  creator: string;
  assignee: string;
  status: Status;
  /** Relative due date, e.g. '+9d' (resolved against the seed date). */
  due?: string;
  goalLinked?: boolean;
  links?: { type: string; to: string }[];
  description: string;
  comments?: Comment[];
  expected: Expected;
}
export interface Item {
  id: string;
  epic?: string;
  /** Jira space for standalone items; children inherit their epic's space. */
  space?: string;
  title: string;
  creator: string;
  assignee: string;
  status: Status;
  comments?: Comment[];
}
export interface Page {
  id: string;
  title: string;
  creator: string;
  editors: string[];
  /** What each editor adds in their page version (required for every editor). */
  editNotes?: Record<string, string>;
  relatesTo?: string;
  body: string;
  decision?: string;
  comments?: Comment[];
  expected: Expected;
}
export interface Decision {
  id: string;
  item: string;
  page?: string;
  workItem?: string;
  source: 'confluence-decision' | 'jira-comment';
  author: string;
  what: string;
  why: string;
}
export interface Absence {
  id: string;
  out: string[];
  /** Relative window, e.g. '+12d..+28d'. */
  window: string;
  stalls: string[];
  understudies?: Record<string, string>;
  noCoverInsideTeam?: string[];
  crossTeam?: Record<string, string>;
  reason: string;
}
export interface Settings {
  overloadCap: number;
  criticalDueDays: number;
  importanceWeights: { base: number; goalLinked: number; dueSoon: number };
}
export interface Spec {
  version: number;
  settings: Settings;
  seedLabel: string;
  idLabelPrefix: string;
  people: Person[];
  teams: { key: string; name: string; spaces: string[] }[];
  spaces: {
    jira: { key: string; name: string; team: string }[];
    confluence: { key: string; name: string }[];
  };
  goal: {
    id: string;
    name: string;
    owner: string;
    target: string;
    linkedEpics: string[];
    update: { author: string; status: string; text: string };
  };
  rules: { id: string; text: string }[];
  busFactors: { team: string; value: number; reason: string }[];
  absences: Absence[];
  decisions: Decision[];
  epics: Epic[];
  items: Item[];
  pages: Page[];
}

const OFFSET = /^([+-]\d+)d$/;

/** '+9d' → 9, '-3d' → -3. Every spec date is an offset in days from a reference date. */
export function parseOffset(value: string): number {
  const m = OFFSET.exec(value);
  if (!m?.[1]) throw new Error(`not a day offset: "${value}" (expected e.g. '+9d')`);
  return Number(m[1]);
}

/** '+12d..+28d' → { fromOffsetDays: 12, toOffsetDays: 28 } */
export function parseWindow(value: string): { fromOffsetDays: number; toOffsetDays: number } {
  const [from, to, extra] = value.split('..');
  if (!from || !to || extra !== undefined) throw new Error(`not a window: "${value}"`);
  const w = { fromOffsetDays: parseOffset(from), toOffsetDays: parseOffset(to) };
  if (w.toOffsetDays < w.fromOffsetDays) throw new Error(`window ends before it starts: ${value}`);
  return w;
}

/** The Jira space of an epic or work item. */
export function spaceOf(spec: Spec, item: { epic?: string; space?: string }): string {
  const space = item.epic ? spec.epics.find((e) => e.id === item.epic)?.space : item.space;
  if (!space) throw new Error('item has no space');
  return space;
}

/** Parses the spec and checks every cross-reference, so later stages can trust it. */
export function loadSpec(path = SPEC_PATH): Spec {
  // YAML dates (2027-03-31) stay strings so the output is byte-stable.
  const spec = parse(readFileSync(path, 'utf8'), { schema: 'core' }) as Spec;
  checkSpec(spec);
  return spec;
}

export function checkSpec(spec: Spec): void {
  const errors: string[] = [];
  const people = new Set(spec.people.map((p) => p.key));
  const teams = new Set(spec.teams.map((t) => t.key));
  const jiraSpaces = new Set(spec.spaces.jira.map((s) => s.key));
  const epics = new Set(spec.epics.map((e) => e.id));
  const items = new Set(spec.items.map((i) => i.id));
  const tracked = new Set([...epics, ...spec.pages.map((p) => p.id)]);
  const decisions = new Set(spec.decisions.map((d) => d.id));

  const all = [...spec.epics, ...spec.items, ...spec.pages].map((x) => x.id);
  const dupes = all.filter((id, i) => all.indexOf(id) !== i);
  if (dupes.length) errors.push(`duplicate ids: ${dupes.join(', ')}`);
  // Jira labels can't contain spaces; keep ids label-safe.
  for (const id of all) if (!/^[a-z0-9-]+$/.test(id)) errors.push(`id not label-safe: ${id}`);

  const person = (key: string, where: string) => {
    if (!people.has(key)) errors.push(`${where}: unknown person "${key}"`);
  };
  spec.people.forEach((p) => {
    if (!teams.has(p.team)) errors.push(`person ${p.key}: unknown team ${p.team}`);
  });
  const envs = spec.people.map((p) => p.env).sort();
  if (envs.join() !== '1,2,3,4,5,6') errors.push(`people env must be 1..6, got ${envs.join()}`);

  const tryParse = (where: string, f: () => unknown) => {
    try {
      f();
    } catch (err) {
      errors.push(`${where}: ${(err as Error).message}`);
    }
  };
  for (const e of spec.epics) {
    if (e.due !== undefined) tryParse(`epic ${e.id}`, () => parseOffset(e.due ?? ''));
    if (!jiraSpaces.has(e.space)) errors.push(`epic ${e.id}: unknown space ${e.space}`);
    person(e.creator, `epic ${e.id}`);
    person(e.assignee, `epic ${e.id}`);
    e.comments?.forEach((c) => person(c.author, `epic ${e.id} comment`));
    e.links?.forEach((l) => {
      if (!epics.has(l.to) && !items.has(l.to)) errors.push(`epic ${e.id}: bad link ${l.to}`);
    });
    checkExpected(e.id, e.expected);
  }
  for (const i of spec.items) {
    if (i.epic && !epics.has(i.epic)) errors.push(`item ${i.id}: unknown epic ${i.epic}`);
    if (!i.epic && !jiraSpaces.has(i.space ?? ''))
      errors.push(`item ${i.id}: standalone needs a space`);
    if (i.epic && i.space) errors.push(`item ${i.id}: children take their epic's space`);
    person(i.creator, `item ${i.id}`);
    person(i.assignee, `item ${i.id}`);
    i.comments?.forEach((c) => person(c.author, `item ${i.id} comment`));
  }
  for (const p of spec.pages) {
    person(p.creator, `page ${p.id}`);
    p.editors.forEach((k) => {
      person(k, `page ${p.id} editor`);
      if (!p.editNotes?.[k]) errors.push(`page ${p.id}: editor ${k} needs an editNotes entry`);
    });
    p.comments?.forEach((c) => person(c.author, `page ${p.id} comment`));
    if (p.relatesTo && !epics.has(p.relatesTo)) errors.push(`page ${p.id}: bad relatesTo`);
    if (p.decision && !decisions.has(p.decision)) errors.push(`page ${p.id}: bad decision`);
    checkExpected(p.id, p.expected);
  }
  for (const d of spec.decisions) {
    if (!tracked.has(d.item)) errors.push(`decision ${d.id}: unknown item ${d.item}`);
    if (d.workItem && !items.has(d.workItem)) errors.push(`decision ${d.id}: bad workItem`);
    person(d.author, `decision ${d.id}`);
  }
  spec.goal.linkedEpics.forEach((id) => {
    if (!epics.has(id)) errors.push(`goal: unknown epic ${id}`);
  });
  person(spec.goal.owner, 'goal owner');
  for (const a of spec.absences) {
    tryParse(`absence ${a.id}`, () => parseWindow(a.window));
    a.out.forEach((k) => person(k, `absence ${a.id}`));
    a.stalls.forEach((id) => {
      if (!tracked.has(id)) errors.push(`absence ${a.id}: unknown item ${id}`);
    });
  }
  for (const b of spec.busFactors) {
    if (!teams.has(b.team)) errors.push(`bus factor: unknown team ${b.team}`);
  }

  function checkExpected(id: string, x: Expected) {
    if (!x.reason?.trim()) errors.push(`${id}: expected.reason is required`);
    x.knowers.forEach((k) => person(k, `${id} knower`));
    if (x.understudy !== null) person(x.understudy, `${id} understudy`);
  }

  if (errors.length) throw new Error(`northwind.yaml is invalid:\n- ${errors.join('\n- ')}`);
}

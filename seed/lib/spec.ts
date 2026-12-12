// Types and loader for the seed specs: seed/northwind.yaml (the default, Northwind's single
// source of truth) and the fresh-site specs picked with `--spec <name>` (seed/<name>.yaml).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

export const SPEC_PATH = fileURLToPath(new URL('../northwind.yaml', import.meta.url));

/** `--spec orbit` → 'orbit'; no flag → null (Northwind). */
export function specNameOf(argv: readonly string[] = process.argv): string | null {
  const i = argv.indexOf('--spec');
  if (i < 0) return null;
  const name = argv[i + 1]?.trim() ?? '';
  if (!/^[a-z0-9-]{1,32}$/.test(name))
    throw new Error('A spec name is lowercase letters, digits and dashes, e.g. --spec orbit');
  return name === 'northwind' ? null : name;
}

/** The spec file the scripts read: seed/<name>.yaml for `--spec <name>`, else Northwind. */
export function specPathOf(argv: readonly string[] = process.argv): string {
  const name = specNameOf(argv);
  return name ? fileURLToPath(new URL(`../${name}.yaml`, import.meta.url)) : SPEC_PATH;
}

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
  /** null: an unassigned epic (knowledge from creating it; no open-item count). */
  assignee: string | null;
  status: Status;
  /** Relative due date, e.g. '+9d' (resolved against the seed date). */
  due?: string;
  goalLinked?: boolean;
  links?: { type: string; to: string }[];
  description: string;
  comments?: Comment[];
  /** Absent only in a spec with `groundTruth: false` (checked by checkSpec). */
  expected: Expected;
}
export interface Item {
  id: string;
  epic?: string;
  /** Jira space for standalone items; children inherit their epic's space. */
  space?: string;
  title: string;
  creator: string;
  /** null: left unassigned (a creator-only touch, no open-item count). */
  assignee: string | null;
  status: Status;
  /**
   * Who moves the item to its status, when not its assignee (or creator): an approver. A
   * transition is not a knowledge signal (R8), so this never makes a knower.
   */
  transitionBy?: string;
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
  /** Absent only in a spec with `groundTruth: false` (checked by checkSpec). */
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
  /** false for a replay with no ground truth: `expected` blocks are then optional. */
  groundTruth?: boolean;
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
export function loadSpec(path = specPathOf()): Spec {
  // YAML dates (2027-03-31) stay strings so the output is byte-stable.
  const spec = parse(readFileSync(path, 'utf8'), { schema: 'core' }) as Spec;
  checkSpec(spec, basename(path));
  return spec;
}

export function checkSpec(spec: Spec, file = 'northwind.yaml'): void {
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
    if (e.assignee !== null) person(e.assignee, `epic ${e.id}`);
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
    if (i.assignee !== null) person(i.assignee, `item ${i.id}`);
    if (i.transitionBy) person(i.transitionBy, `item ${i.id} transitionBy`);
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

  function checkExpected(id: string, x: Expected | undefined) {
    if (!x) {
      if (spec.groundTruth !== false) errors.push(`${id}: expected is required`);
      return;
    }
    if (!x.reason?.trim()) errors.push(`${id}: expected.reason is required`);
    x.knowers.forEach((k) => person(k, `${id} knower`));
    if (x.understudy !== null) person(x.understudy, `${id} understudy`);
  }

  if (errors.length) throw new Error(`${file} is invalid:\n- ${errors.join('\n- ')}`);
}

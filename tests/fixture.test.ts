import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildFixture } from '../seed/lib/fixture';
import { loadSpec } from '../seed/lib/spec';
import { serialize, type GroundTruth } from '../seed/lib/truth';
import { EDGE_TYPES, offsetToDate, resolveSnapshot, type GraphSnapshot } from '../src/engine/graph';

const committed = readFileSync('tests/fixtures/northwind.graph.json', 'utf8');
const fixture = JSON.parse(committed) as GraphSnapshot;
const truth = JSON.parse(readFileSync('seed/ground-truth.json', 'utf8')) as GroundTruth;
const key = (id: string) => id.split(':').pop() ?? id;

/**
 * Knowers straight from the fixture's edges, independent of the spec code: an epic aggregates
 * its children; comment-only people who touch at least half the tracked items are dampened.
 */
function fixtureKnowers(snapshot: GraphSnapshot): Map<string, string[]> {
  const tracked = snapshot.items.filter((i) => i.kind === 'epic' || i.kind === 'page');
  const scope = (t: { id: string }) =>
    new Set([t.id, ...snapshot.items.filter((i) => i.parentId === t.id).map((i) => i.id)]);
  const touchers = new Map(
    tracked.map((t) => {
      const s = scope(t);
      return [t.id, snapshot.edges.filter((e) => s.has(e.itemId) && e.type !== 'owns')];
    }),
  );
  const doers = new Set(
    snapshot.edges.filter((e) => e.type !== 'commented').map((e) => e.personId),
  );
  const broadcasters = snapshot.people
    .map((p) => p.id)
    .filter((p) => !doers.has(p))
    .filter(
      (p) =>
        [...touchers.values()].filter((es) => es.some((e) => e.personId === p)).length >=
        tracked.length / 2,
    );
  return new Map(
    [...touchers].map(([id, es]) => [
      key(id),
      [
        ...new Set(
          es
            // R2: a comment never makes a knower.
            .filter((e) => e.type !== 'commented')
            .map((e) => e.personId)
            .filter((p) => !broadcasters.includes(p))
            .map(key),
        ),
      ].sort(),
    ]),
  );
}

describe('northwind fixture', () => {
  it('matches the committed file byte for byte and is deterministic', () => {
    expect(serialize(buildFixture(loadSpec()))).toBe(committed);
    expect(serialize(buildFixture(loadSpec()))).toBe(serialize(buildFixture(loadSpec())));
  });

  it('agrees with the ground truth on every tracked item', () => {
    const knowers = fixtureKnowers(fixture);
    for (const item of truth.items) expect(knowers.get(item.id), item.id).toEqual(item.knowers);
  });

  it('gives every expected-high item exactly one designed knower', () => {
    const knowers = fixtureKnowers(fixture);
    for (const item of truth.items.filter((i) => i.fragility === 'high'))
      expect(knowers.get(item.id), item.id).toHaveLength(1);
  });

  it('has real items in both Jira spaces', () => {
    const inSpace = (k: string) => fixture.items.filter((i) => i.spaceId === `nw:space:${k}`);
    expect(inSpace('PAY').length).toBeGreaterThan(25);
    expect(inSpace('NWPLAT').length).toBeGreaterThanOrEqual(12);
    expect(inSpace('NWPLAT').map((i) => key(i.id))).toContain('tr-2');
  });

  it('only contains human accounts, with references that resolve', () => {
    expect(fixture.people.every((p) => p.accountType === 'atlassian')).toBe(true);
    const people = new Set(fixture.people.map((p) => p.id));
    const items = new Set(fixture.items.map((i) => i.id));
    for (const e of fixture.edges) {
      expect(people.has(e.personId)).toBe(true);
      expect(items.has(e.itemId)).toBe(true);
    }
    for (const l of fixture.links) expect(items.has(l.fromId) && items.has(l.toId)).toBe(true);
  });

  it('uses only knowledge edge types: never roles, permissions, followers or watchers (R8)', () => {
    // Access and attention are not understanding.
    for (const notASignal of [
      'role',
      'permission',
      'lead',
      'follows',
      'watches',
      'viewed',
      'updatedGoal',
    ])
      expect(EDGE_TYPES as readonly string[]).not.toContain(notASignal);
    for (const e of fixture.edges) expect(EDGE_TYPES).toContain(e.type);
  });

  it('keeps offsets and resolves them against any reference date', () => {
    const epic = fixture.items.find((i) => i.id === 'nw:item:billing-retries');
    expect(epic?.dueOffsetDays).toBe(9);
    const january = resolveSnapshot(fixture, new Date('2027-01-12T15:00:00Z'));
    expect(january.referenceDate).toBe('2027-01-12');
    expect(january.items.find((i) => i.id === 'nw:item:billing-retries')?.dueDate).toBe(
      '2027-01-21',
    );
    expect(offsetToDate(-1, new Date('2027-01-01T00:30:00Z'))).toBe('2026-12-31');
  });
});

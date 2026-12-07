import { describe, expect, it } from 'vitest';
import { analyzeTeam, fragility, labelOf } from '../src/engine/analyze';
import { classicTruckFactor, criticalBusFactor, type BusUnit } from '../src/engine/busfactor';
import { daysUntil, dueText, dueValue } from '../src/engine/importance';
import { ageDays, knowledgeOf } from '../src/engine/knowledge';
import { addFallback, emptyLog, mergeLogs } from '../src/engine/ports';
import { displayNames } from '../src/engine/reasons';
import { buildScope } from '../src/engine/scope';
import { DEFAULT_SETTINGS, withDefaults } from '../src/engine/settings';
import { assembleSnapshot } from '../src/engine/snapshot';
import { countSources, EDGE_TYPES } from '../src/engine/types';
import { edge, item, page, person, REF, snapshot } from './helpers/build';

const S = DEFAULT_SETTINGS;
const ctx = { settings: S, referenceDate: REF, broadcasters: new Set<string>() };

describe('knowledge: shares, K and knowers', () => {
  it('gives K = 1 for one person and K = 2 for two equal people', () => {
    expect(knowledgeOf('x', [edge('created', 'a', 'x')], ctx).K).toBeCloseTo(1);
    const two = knowledgeOf('x', [edge('created', 'a', 'x'), edge('created', 'b', 'x')], ctx);
    expect(two.K).toBeCloseTo(2);
    expect(two.knowerIds).toEqual(['a', 'b']);
  });

  it('gives K = 0 and no knowers when nobody touched the item', () => {
    expect(knowledgeOf('x', [], ctx)).toMatchObject({ K: 0, knowerIds: [], total: 0 });
  });

  it('never lets comments raise K or make a knower (R2), however many there are', () => {
    const k = knowledgeOf(
      'x',
      [edge('assigned', 'a', 'x'), ...[1, 2, 3].map(() => edge('commented', 'b', 'x'))],
      ctx,
    );
    expect(k.K).toBe(1);
    expect(k.knowerIds).toEqual(['a']);
    // The commenter is still listed, as context for the reason.
    expect(k.contributions[1]).toMatchObject({
      personId: 'b',
      weight: 0,
      share: 0,
      commentOnly: true,
    });
    expect(k.contributions[1]?.edges.commented).toBe(3);
  });

  it('gives K = 0 and no knower when only comments touched an item', () => {
    const k = knowledgeOf('x', [edge('commented', 'b', 'x', '2026-12-05')], ctx);
    expect(k).toMatchObject({ K: 0, total: 0, knowerIds: [] });
    expect(k.contributions[0]?.lastAt).toBe('2026-12-05');
  });

  it('decays old edges with τ = 45 days', () => {
    const k = knowledgeOf(
      'x',
      [edge('created', 'old', 'x', '2026-10-19'), edge('created', 'new', 'x', REF)],
      ctx,
    );
    const old = k.contributions.find((c) => c.personId === 'old');
    expect(old?.weight).toBeCloseTo(0.9 * Math.exp(-45 / 45));
    expect(ageDays('2026-12-10', REF)).toBe(0);
  });

  it('weighs owners, goal owners and contributors as specified', () => {
    const k = knowledgeOf(
      'g',
      [edge('owns', 'a', 'g'), edge('owns', 'b', 'p'), edge('edited', 'c', 'p')],
      { ...ctx, goalIds: new Set(['g']) },
    );
    const w = Object.fromEntries(k.contributions.map((c) => [c.personId, c.weight]));
    expect(w).toEqual({ a: 0.7, b: 1, c: 0.6 });
  });

  it('never makes a broadcaster a knower, even with an edit', () => {
    const k = knowledgeOf('x', [edge('edited', 'b', 'x'), edge('created', 'a', 'x')], {
      ...ctx,
      broadcasters: new Set(['b']),
    });
    expect(k.knowerIds).toEqual(['a']);
  });
});

describe('importance', () => {
  it('scores due dates: 1 inside 14 days or overdue, linear to 0 at 42', () => {
    expect(dueValue(null, 14)).toBe(0);
    expect(dueValue(-3, 14)).toBe(1);
    expect(dueValue(14, 14)).toBe(1);
    expect(dueValue(28, 14)).toBe(0.5);
    expect(dueValue(42, 14)).toBe(0);
    expect(daysUntil('2026-12-12', REF)).toBe(9);
    expect([dueText(-1), dueText(-2), dueText(0), dueText(1)]).toEqual([
      'overdue by 1 day',
      'overdue by 2 days',
      'due today',
      'due in 1 day',
    ]);
  });

  it('adds priority, blocking and scope, and says so in the reason', () => {
    const snap = snapshot({
      people: [person('a', 'Ana Ito')],
      workItems: [
        item('e', { priority: 'highest', links: [{ type: 'blocks', targetId: 'f' }] }),
        item('c', { kind: 'workItem', parentId: 'e' }),
        item('f', { title: 'Other epic' }),
      ],
      edges: [edge('created', 'a', 'e'), edge('created', 'a', 'f')],
    });
    const e = analyzeTeam(snap).ranked.find((s) => s.id === 'e');
    // 0.10 priority + 0.15 × 1/5 scope + 0.10 blocking
    expect(e?.I).toBeCloseTo(0.1 + 0.03 + 0.1);
    expect(e?.reason).toContain('priority Highest');
    expect(e?.reason).toContain("blocks 'Other epic'");
    expect(e?.reason).toContain('1 open child item');
    expect(e?.critical).toBe(false);
  });

  it('treats overdue live work as critical and says it is overdue', () => {
    const snap = snapshot({
      people: [person('a', 'Ana Ito')],
      workItems: [item('e', { due: '2026-11-30' })],
      edges: [edge('created', 'a', 'e')],
    });
    const r = analyzeTeam(snap);
    expect(r.ranked[0]).toMatchObject({ critical: true });
    expect(r.ranked[0]?.reason).toContain('overdue by 3 days');
    expect(r.critical.value).toBe(1);
  });
});

describe('fragility and labels', () => {
  it('follows F = I · min(1, max(0, 2 − K))', () => {
    expect(fragility(0.8, 1)).toBeCloseTo(0.8);
    expect(fragility(0.8, 1.5)).toBeCloseTo(0.4);
    expect(fragility(0.8, 2)).toBe(0);
    expect(fragility(0.8, 3)).toBe(0);
    expect(fragility(0.8, 0)).toBeCloseTo(0.8);
    expect([labelOf(0.3, S), labelOf(0.07, S), labelOf(0.01, S)]).toEqual([
      'high',
      'medium',
      'low',
    ]);
  });

  it('breaks ties deterministically and ignores input order', () => {
    const items = ['b', 'a', 'c'].map((id) => item(id));
    const edges = items.map((i) => edge('created', 'p', i.id));
    const one = analyzeTeam(snapshot({ people: [person('p')], workItems: items, edges }));
    const two = analyzeTeam(
      snapshot({
        people: [person('p')],
        workItems: [...items].reverse(),
        edges: [...edges].reverse(),
      }),
    );
    expect(one.ranked.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(two.ranked.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('says so when nobody has touched an item, instead of inventing a knower', () => {
    const r = analyzeTeam(snapshot({ people: [person('p')], workItems: [item('x')], edges: [] }));
    expect(r.ranked[0]?.reason).toBe('No recorded activity from anyone in the team');
  });

  it('names the main knower when someone else made a small edit', () => {
    const r = analyzeTeam(
      snapshot({
        people: [person('a', 'Ana Ito'), person('b', 'Bo Li')],
        pages: [page('w')],
        edges: [
          edge('created', 'a', 'w'),
          edge('edited', 'a', 'w'),
          edge('owns', 'a', 'w'),
          edge('reported', 'b', 'w'),
        ],
      }),
    );
    expect(r.ranked[0]?.reason).toMatch(/^Ana holds 9\d% of the knowledge/);
  });

  it('says when no one holds a knower’s share', () => {
    const r = analyzeTeam(
      snapshot({
        people: [person('a'), person('b'), person('c'), person('d'), person('e'), person('f')],
        workItems: [item('x')],
        edges: ['a', 'b', 'c', 'd', 'e', 'f'].map((p) => edge('reported', p, 'x')),
      }),
    );
    expect(r.ranked[0]?.knowers).toEqual([]);
    expect(r.ranked[0]?.reason).toMatch(/^Nobody holds a knower’s share/);
  });

  it('attaches a documenting page to its item and ranks the row by the riskier of the two', () => {
    const snap = snapshot({
      people: [person('a'), person('b')],
      workItems: [item('e', { due: '2026-12-10' })],
      pages: [page('doc', { documents: ['e'] }), page('lone')],
      edges: [
        edge('created', 'a', 'e'),
        edge('created', 'b', 'e'),
        edge('created', 'a', 'doc'),
        edge('created', 'b', 'lone'),
      ],
    });
    const r = analyzeTeam(snap);
    const row = r.ranked.find((s) => s.id === 'e');
    expect(r.ranked.map((s) => s.id).sort()).toEqual(['e', 'lone']);
    expect(row?.docs.map((d) => d.id)).toEqual(['doc']);
    expect(row?.ownF).toBe(0);
    expect(row?.F).toBe(row?.docs[0]?.F);
    expect(row?.reason).toMatch(/linked doc 'doc': known only by a \(the doc is the riskier part/);
  });

  it('ranks a standalone work item (no epic) as its own unit', () => {
    const snap = snapshot({
      people: [person('a')],
      workItems: [item('t', { kind: 'workItem', due: '2026-12-10' })],
      edges: [edge('created', 'a', 't')],
    });
    const [only] = analyzeTeam(snap).ranked;
    expect(only).toMatchObject({ id: 't', kind: 'workItem', K: 1, label: 'high' });
    expect(only?.reason).toMatch(/^Only a has worked on this/);
    expect(analyzeTeam(snap, { ...S, rankStandaloneItems: false }).ranked).toEqual([]);
  });

  it('keeps standalone items out of R6/R7 unless the setting says otherwise', () => {
    const snap = snapshot({
      people: [person('a'), person('b')],
      workItems: [item('t', { kind: 'workItem', due: '2026-12-10' }), item('e')],
      edges: [edge('created', 'a', 't'), edge('created', 'b', 'e')],
    });
    expect(analyzeTeam(snap).critical.criticalUnits).toBe(0);
    const on = analyzeTeam(snap, { ...S, busFactorStandaloneItems: true });
    expect(on.critical).toMatchObject({ value: 1, criticalUnits: 1 });
  });

  it('counts a knower from another team linked to the space as coverage, but never removes them', () => {
    const teams = [
      { id: 't1', name: 'One', memberIds: ['a'], spaceIds: ['S'] },
      { id: 't2', name: 'Two', memberIds: ['b'], spaceIds: ['S'] },
    ];
    const snap = snapshot({
      people: [
        { ...person('a'), teamIds: ['t1'] },
        { ...person('b'), teamIds: ['t2'] },
      ],
      workItems: [item('e', { due: '2026-12-10' })],
      edges: [edge('created', 'a', 'e'), edge('assigned', 'b', 'e')],
      teams,
    });
    const r = analyzeTeam(snap);
    expect(r.ranked[0]?.knowers.map((k) => k.id).sort()).toEqual(['a', 'b']);
    // Losing a (the only member) leaves b as cover: no group of members stalls the item.
    expect(r.critical.value).toBeNull();
    expect(r.classic.removed.map((m) => m.id)).not.toContain('b');
  });
});

describe('scope and exclusions', () => {
  it('drops bots, apps and people outside the teams linked to the space', () => {
    const snap = snapshot({
      people: [person('a'), person('bot', 'Automation', 'app'), person('admin')],
      workItems: [item('x')],
      edges: [
        edge('created', 'a', 'x'),
        edge('created', 'bot', 'x'),
        edge('created', 'admin', 'x'),
      ],
      teams: [{ id: 't', name: 'T', memberIds: ['a', 'bot'], spaceIds: ['S'] }],
    });
    const scope = buildScope(snap);
    expect(scope.members.map((m) => m.id)).toEqual(['a']);
    expect(scope.edges.map((e) => e.personId)).toEqual(['a']);
    expect(scope.excludedEdges).toBe(2);
  });

  it('gives a page in a shared space to the team of the work it documents, else its creator', () => {
    const teams = [
      { id: 't1', name: 'One', memberIds: ['a'], spaceIds: ['S', 'W'] },
      { id: 't2', name: 'Two', memberIds: ['b'], spaceIds: ['T', 'W'] },
    ];
    const snap = snapshot({
      people: [
        { ...person('a'), teamIds: ['t1'] },
        { ...person('b'), teamIds: ['t2'] },
      ],
      workItems: [item('e')],
      pages: [page('doc', { documents: ['e'] }), page('note')],
      edges: [edge('created', 'a', 'e'), edge('created', 'b', 'doc'), edge('created', 'b', 'note')],
      teams,
    });
    expect(buildScope(snap).units.map((u) => u.id)).toEqual(['e', 'doc']);
    expect(buildScope({ ...snap, scope: { teamId: 't2' } }).units.map((u) => u.id)).toEqual([
      'note',
    ]);
    expect(() => buildScope({ ...snap, scope: { teamId: 'nope' } })).toThrow(/not in the snapshot/);
  });

  it('keeps R8: roles, permissions, followers and watchers are not edge types', () => {
    for (const notASignal of ['role', 'permission', 'lead', 'follows', 'watches', 'viewed'])
      expect(EDGE_TYPES as readonly string[]).not.toContain(notASignal);
  });
});

describe('bus factors', () => {
  const m = (id: string) => ({ id, name: id });
  const u = (id: string, knowerIds: string[], critical = true, w = 1): BusUnit => ({
    id,
    title: id,
    knowerIds,
    critical,
    importance: w,
    classicWeight: w,
  });

  it('R6 finds the smallest group exactly, not greedily', () => {
    const r = criticalBusFactor([m('a'), m('b'), m('c')], [u('x', ['a', 'b']), u('y', ['b', 'c'])]);
    expect(r.value).toBe(2);
    expect(r.groups.map((g) => g.people.map((p) => p.id))).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ]);
  });

  it('R6 is null when no group in range stalls critical work, and flags uncovered items', () => {
    const none = criticalBusFactor([m('a')], [u('x', ['a', 'z'])]);
    expect(none.value).toBeNull();
    expect(criticalBusFactor([m('a')], [u('x', [])]).alreadyUncovered).toEqual([
      { id: 'x', title: 'x' },
    ]);
    const r = analyzeTeam(
      snapshot({ people: [person('a')], workItems: [item('x', { due: REF })], edges: [] }),
    );
    expect(r.critical.sentence).toMatch(/already have no knower/);
  });

  it('R7 removes the biggest knower first until more than half the weight is orphaned', () => {
    const r = classicTruckFactor(
      [m('a'), m('b'), m('c')],
      [u('x', ['a'], false, 3), u('y', ['b'], false, 2), u('z', ['c'], false, 1)],
    );
    expect(r).toMatchObject({ value: 2, orphanedShare: 0.833, totalWeight: 6 });
    expect(r.removed.map((p) => p.id)).toEqual(['a', 'b']);
    expect(classicTruckFactor([m('a')], [])).toMatchObject({ value: 0, orphanedShare: 0 });
  });

  it('has no contrast sentence when the two factors agree', () => {
    const r = analyzeTeam(
      snapshot({
        people: [person('a')],
        workItems: [item('x', { due: REF })],
        edges: [edge('created', 'a', 'x')],
      }),
    );
    expect(r.critical.value).toBe(1);
    expect(r.classic.value).toBe(1);
    expect(r.contrast).toBeNull();
  });
});

describe('plumbing', () => {
  it('uses first names only when they are unambiguous', () => {
    const n = displayNames([
      { id: '1', name: 'Priya Raman' },
      { id: '2', name: 'Sam Okafor' },
      { id: '3', name: 'Sam Lee' },
    ]);
    expect([...n.values()]).toEqual(['Priya', 'Sam Okafor', 'Sam Lee']);
  });

  it('merges fallbacks by signal and reason, and counts sources', () => {
    const a = emptyLog();
    addFallback(a, 'comments', 'graph failed');
    addFallback(a, 'comments', 'graph failed', 2);
    const merged = mergeLogs([a, { ...emptyLog(), requests: 3, failedRequestIds: ['r1'] }]);
    expect(merged).toMatchObject({ requests: 3, failedRequestIds: ['r1'] });
    expect(merged.fallbacks).toEqual([
      { kind: 'fallback', signal: 'comments', reason: 'graph failed', count: 3 },
    ]);
    expect(
      countSources([edge('created', 'a', 'x'), { ...edge('created', 'a', 'x'), source: 'twg' }]),
    ).toEqual({
      twg: 1,
      rest: 0,
      fixture: 1,
      consent: 0,
    });
  });

  it('assembles batches, merging goal and page links and dropping duplicate edges', () => {
    const base = snapshot({
      people: [person('a')],
      workItems: [item('x')],
      pages: [page('w')],
      edges: [],
    });
    const batch = {
      people: [],
      edges: [edge('commented', 'a', 'x'), edge('commented', 'a', 'x')],
      comments: [],
      goals: [{ id: 'g', name: 'Goal' }],
      goalLinks: { x: ['g'] },
      documents: { w: ['x'] },
      done: ['x', 'w'],
      log: emptyLog(),
    };
    const snap = assembleSnapshot({ ...base, teamId: 't', log: emptyLog() }, [batch, batch], {
      fetchedAt: 'now',
      referenceDate: REF,
    });
    expect(snap.edges).toHaveLength(1);
    expect(snap.workItems[0]?.goalIds).toEqual(['g']);
    expect(snap.pages[0]?.documents).toEqual(['x']);
  });

  it('validates the stored overload cap and falls back to 15', () => {
    expect(withDefaults().overloadCap).toBe(15);
    expect(withDefaults({ overloadCap: 10 }).overloadCap).toBe(10);
    expect(withDefaults({ overloadCap: 0 }).overloadCap).toBe(15);
    expect(withDefaults({ overloadCap: '12' }).overloadCap).toBe(15);
  });
});

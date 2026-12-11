// Validation in CI (docs/validation.md): repeatability, and counterfactuals that change exactly
// one input of the committed Harbor fixture and assert the direction of the change.
import { describe, expect, it } from 'vitest';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { allScores, analyzeTeam } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import { pickUnderstudies } from '../src/engine/pick';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { collectSnapshot } from '../src/scan/collect';
import { engineHash, loadOrgs, REFERENCE } from '../eval/validation';
import { HARBOR_TEAMS, harborLogistics, hi } from './fixtures/harbor/org';

const NOW = REFERENCE.toISOString();
const person = (k: string) => `hb:person:${k}`;

async function route(graph: GraphSnapshot) {
  const src = new FixtureGraphSource(graph, REFERENCE);
  const snap = await collectSnapshot(
    src,
    { teamId: HARBOR_TEAMS.route },
    { fetchedAt: NOW, referenceDate: src.referenceDate },
  );
  const report = analyzeTeam(snap, DEFAULT_SETTINGS);
  const row = (k: string) => allScores(report).find((r) => r.id === hi(k));
  return { snap, report, row };
}

/** One changed input: a fresh Harbor with `change` applied. */
const harborWith = (change: (g: GraphSnapshot) => void) => {
  const g = harborLogistics();
  change(g);
  return g;
};

describe('repeatability', () => {
  it('the full engine gives byte-identical output 5 times on each fixture', async () => {
    for (const org of await loadOrgs()) {
      const runs = Array.from({ length: 5 }, () => engineHash(org));
      expect(new Set(runs).size, org.name).toBe(1);
    }
  });
});

describe('counterfactuals (one input changed, direction asserted)', () => {
  it('a later due date lowers fragility', async () => {
    const base = (await route(harborLogistics())).row('route-optimizer');
    const later = (
      await route(
        harborWith((g) => {
          const it = g.items.find((i) => i.id === hi('route-optimizer'));
          if (it) it.dueOffsetDays = 60;
        }),
      )
    ).row('route-optimizer');
    expect(later?.I).toBeLessThan(base?.I ?? 0);
    expect(later?.F).toBeLessThan(base?.F ?? 0);
  });

  it('removing the goal link lowers fragility', async () => {
    const base = (await route(harborLogistics())).row('route-optimizer');
    const noGoal = (
      await route(
        harborWith((g) => {
          g.links = g.links.filter(
            (l) => !(l.type === 'contributesTo' && l.fromId === hi('route-optimizer')),
          );
        }),
      )
    ).row('route-optimizer');
    expect(noGoal?.F).toBeLessThan(base?.F ?? 0);
  });

  it('a done item leaves the ranking (R4)', async () => {
    const done = await route(
      harborWith((g) => {
        const it = g.items.find((i) => i.id === hi('route-optimizer'));
        if (it) it.status = 'done';
      }),
    );
    expect(done.row('route-optimizer')).toBeUndefined();
  });

  it("removing one of two knowers' work raises fragility", async () => {
    const base = (await route(harborLogistics())).row('carrier-rates');
    const alone = (
      await route(
        harborWith((g) => {
          g.edges = g.edges.filter(
            (e) => !(e.personId === person('dev') && e.itemId === hi('carrier-rates')),
          );
        }),
      )
    ).row('carrier-rates');
    expect(alone?.K).toBeLessThan(base?.K ?? 0);
    expect(alone?.F).toBeGreaterThan(base?.F ?? 0);
  });

  it('a second person doing the work lowers fragility', async () => {
    const base = (await route(harborLogistics())).row('route-optimizer');
    const shared = (
      await route(
        harborWith((g) => {
          g.edges.push(
            {
              type: 'assigned',
              personId: person('carmen'),
              itemId: hi('route-optimizer'),
              atOffsetDays: -1,
            },
            {
              type: 'edited',
              personId: person('carmen'),
              itemId: hi('route-optimizer'),
              atOffsetDays: -1,
            },
          );
        }),
      )
    ).row('route-optimizer');
    expect(shared?.K).toBeGreaterThan(base?.K ?? 0);
    expect(shared?.F).toBeLessThan(base?.F ?? 0);
  });

  it("more open items lower the suggested candidate's score; at the cap they are no longer suggested", async () => {
    const { snap, row } = await route(harborLogistics());
    const r = row('route-optimizer');
    if (!r) throw new Error('route-optimizer not ranked');
    const knowers = r.knowers.map((k) => k.id);
    const pick = (workload?: Record<string, number>) =>
      pickUnderstudies(snap, r.id, knowers, {
        settings: DEFAULT_SETTINGS,
        now: NOW,
        top: 100,
        ...(workload ? { workload } : {}),
      });
    const base = pick();
    const first = base.candidates.find((c) => c.status === 'eligible');
    if (!first) throw new Error('no eligible candidate');
    const of = (p: typeof base) => p.candidates.find((c) => c.id === first.id);
    expect(of(pick({ [first.id]: (first.open ?? 0) + 5 }))?.score).toBeLessThan(first.score);
    const full = pick({ [first.id]: DEFAULT_SETTINGS.overloadCap });
    expect(of(full)?.status).toBe('over capacity');
    expect(full.candidates.find((c) => c.status === 'eligible')?.id).not.toBe(first.id);
  });

  it('a decline suppresses that candidate for the unit, and the next one is suggested', async () => {
    const { snap, row } = await route(harborLogistics());
    const r = row('route-optimizer');
    if (!r) throw new Error('route-optimizer not ranked');
    const knowers = r.knowers.map((k) => k.id);
    const opts = { settings: DEFAULT_SETTINGS, now: NOW, top: 100 };
    const first = pickUnderstudies(snap, r.id, knowers, opts).candidates.find(
      (c) => c.status === 'eligible',
    );
    if (!first) throw new Error('no eligible candidate');
    const after = pickUnderstudies(snap, r.id, knowers, {
      ...opts,
      consents: [{ unitId: r.id, personId: first.id, state: 'declined', at: NOW }],
    });
    expect(after.candidates.find((c) => c.id === first.id)?.status).toBe('declined');
    const next = after.candidates.find((c) => c.status === 'eligible');
    expect(next).toBeDefined();
    expect(next?.id).not.toBe(first.id);
  });
});

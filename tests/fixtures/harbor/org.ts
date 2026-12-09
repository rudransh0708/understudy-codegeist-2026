// Harbor Logistics: the evaluation's second org (Step 5, correction 3). Freight routing and a
// warehouse, nothing like Northwind's payments or Orbit's mobile apps. Its expected answers
// (ground-truth.json, next to this file) were written from this design and the documented rules
// (docs/northwind.md, src/engine/settings.ts) and committed BEFORE the engine ever ran on it:
// see the git history. Never edit either file to match the engine's output.
import type { GraphSnapshot } from '../../../src/engine/graph';
import { Org } from '../synthetic';

const h = (k: string) => `hb:person:${k}`;
export const hi = (k: string) => `hb:item:${k}`;
export const HARBOR_TEAMS = { route: 'hb:team:route', ware: 'hb:team:ware' };

export function harborLogistics(): GraphSnapshot {
  const g = new Org();
  const ROUTE = HARBOR_TEAMS.route;
  const WARE = HARBOR_TEAMS.ware;
  const person = (k: string, name: string, team: string) =>
    g.people.push({ id: h(k), name, accountType: 'atlassian', teamIds: [team] });
  person('bao', 'Bao Tran', ROUTE);
  person('carmen', 'Carmen Vidal', ROUTE);
  person('dev', 'Dev Malhotra', ROUTE);
  person('elif', 'Elif Aydın', ROUTE);
  person('kai', 'Kai Lindqvist', ROUTE);
  person('greta', 'Greta Holm', WARE);
  person('hamid', 'Hamid Rahimi', WARE);
  person('ivy', 'Ivy Chen', WARE);
  person('jonas', 'Jonas Weber', WARE);
  g.people.push({ id: h('harbor-bot'), name: 'Harbor Bot', accountType: 'app', teamIds: [] });
  const RTE = 'hb:space:RTE';
  const WMS = 'hb:space:WMS';
  const DOCS = 'hb:space:HBD';
  g.spaces.push(
    { id: RTE, key: 'RTE', name: 'Routing', product: 'jira' },
    { id: WMS, key: 'WMS', name: 'Warehouse', product: 'jira' },
    { id: DOCS, key: 'HBD', name: 'Harbor Docs', product: 'confluence' },
  );
  g.teams.push(
    {
      id: ROUTE,
      name: 'Harbor Routing',
      memberIds: ['bao', 'carmen', 'dev', 'elif', 'kai'].map(h),
      spaceIds: [RTE, DOCS],
    },
    {
      id: WARE,
      name: 'Harbor Warehouse',
      memberIds: ['greta', 'hamid', 'ivy', 'jonas'].map(h),
      spaceIds: [WMS, DOCS],
    },
  );
  g.item(hi('goal-ontime'), { kind: 'goal', title: 'On-time delivery 98%', spaceId: null });
  g.item(hi('goal-sameday'), { kind: 'goal', title: 'Same-day dispatch', spaceId: null });
  const children = (parent: string, space: string, owner: string, titles: string[]) =>
    titles.map((title, n) => {
      const id = g.item(`${parent}-${n + 1}`, {
        kind: 'workItem',
        title,
        spaceId: space,
        parentId: parent,
        status: 'todo',
      });
      g.own(h(owner), id, 1, 1);
      return id;
    });

  // ROUTING
  // 1. Route optimizer: Bao alone; goal-linked, due in 5 days. Carmen edited one child once and
  //    commented twice. It relates to Greta's dock-scheduling API (other team), which Greta
  //    touched most recently of anyone. The bot edits it a lot (never counted).
  const opt = g.item(hi('route-optimizer'), {
    title: 'Route optimizer v2',
    spaceId: RTE,
    dueOffsetDays: 5,
  });
  g.own(h('bao'), opt, 3, 3);
  g.links.push({ type: 'contributesTo', fromId: opt, toId: hi('goal-ontime') });
  const [opt1] = children(opt, RTE, 'bao', [
    'Time-window constraints',
    'Driver break rules',
    'Re-route on traffic',
  ]);
  g.touch('edited', h('carmen'), opt1 ?? '', -3);
  g.touch('commented', h('carmen'), opt1 ?? '', -3);
  g.touch('commented', h('carmen'), opt, -4);
  for (let i = 0; i < 10; i++) g.touch('edited', h('harbor-bot'), opt, -i);

  // 2. ETA predictions: Elif alone, due in 10 days. Bao edited a child and commented twice.
  //    Dev edited its design page, but Dev is over the overload cap (16 open items, below).
  const eta = g.item(hi('eta-predictions'), {
    title: 'ETA predictions',
    spaceId: RTE,
    dueOffsetDays: 10,
  });
  g.own(h('elif'), eta, 2, 2);
  const [eta1] = children(eta, RTE, 'elif', ['Port congestion feature', 'Model drift alerts']);
  g.touch('edited', h('bao'), eta1 ?? '', -2);
  g.touch('commented', h('bao'), eta1 ?? '', -2);
  g.touch('commented', h('bao'), eta, -5);
  const etaDoc = g.item(hi('eta-model-notes'), {
    kind: 'page',
    title: 'ETA model notes',
    spaceId: DOCS,
  });
  g.touch('created', h('elif'), etaDoc, -12);
  g.touch('edited', h('dev'), etaDoc, -2);
  g.links.push({ type: 'documents', fromId: etaDoc, toId: eta });

  // 3. Carrier rates: Carmen created the epic and its 16 tasks; Dev is assigned all of them.
  //    Shared knowledge (low fragility), and Dev has 16 open items: over the cap of 15.
  const rates = g.item(hi('carrier-rates'), { title: 'Carrier rate cards', spaceId: RTE });
  g.touch('created', h('carmen'), rates, -20);
  g.touch('assigned', h('dev'), rates, -19);
  g.touch('edited', h('carmen'), rates, -3);
  g.touch('edited', h('dev'), rates, -2);
  for (let n = 1; n <= 16; n++) {
    const id = g.item(`${rates}-${n}`, {
      kind: 'workItem',
      title: `Rate card: carrier ${n}`,
      spaceId: RTE,
      parentId: rates,
      status: 'todo',
    });
    g.touch('created', h('carmen'), id, -15);
    g.touch('assigned', h('dev'), id, -14);
  }

  // Kai, the routing lead, comments on every live routing epic and does nothing else: a
  // broadcaster, never a knower or a backup.
  for (const id of [opt, eta, rates]) g.touch('commented', h('kai'), id, -1);

  // WAREHOUSE
  // 4. Pick-path: Hamid alone; goal-linked, due in 7 days. Ivy edited two children and
  //    commented. Jonas never touched it but is the most active person in the warehouse.
  const pick = g.item(hi('pick-path'), {
    title: 'Pick-path optimisation',
    spaceId: WMS,
    dueOffsetDays: 7,
  });
  g.own(h('hamid'), pick, 2, 2);
  g.links.push({ type: 'contributesTo', fromId: pick, toId: hi('goal-sameday') });
  const [pick1, pick2] = children(pick, WMS, 'hamid', [
    'Zone batching',
    'Cart capacity rules',
    'Handheld route display',
  ]);
  g.touch('edited', h('ivy'), pick1 ?? '', -2);
  g.touch('edited', h('ivy'), pick2 ?? '', -1);
  g.touch('commented', h('ivy'), pick, -1);

  // 5. Cycle counts: Jonas alone, due in 4 days, lots of activity. Greta edited its runbook and
  //    commented on a child.
  const counts = g.item(hi('cycle-counts'), {
    title: 'Cycle count automation',
    spaceId: WMS,
    dueOffsetDays: 4,
  });
  g.own(h('jonas'), counts, 10, 6);
  const [count1] = children(counts, WMS, 'jonas', ['Variance thresholds', 'Recount workflow']);
  g.touch('commented', h('greta'), count1 ?? '', -2);
  const runbook = g.item(hi('cycle-count-runbook'), {
    kind: 'page',
    title: 'Cycle count runbook',
    spaceId: DOCS,
  });
  g.touch('created', h('jonas'), runbook, -10);
  g.touch('edited', h('greta'), runbook, -3);
  g.links.push({ type: 'documents', fromId: runbook, toId: counts });

  // 6. Label printing: a standalone task, Ivy alone, due in 2 days. Hamid commented on it and
  //    edited it once.
  const labels = g.item(hi('label-printing'), {
    kind: 'workItem',
    title: 'Fix label printing for oversize parcels',
    spaceId: WMS,
    dueOffsetDays: 2,
  });
  g.own(h('ivy'), labels, 2, 1);
  g.touch('edited', h('hamid'), labels, -1);
  g.touch('commented', h('hamid'), labels, -1);

  // 7. Dock scheduling API: Greta's, in the warehouse; the route optimizer relates to it.
  const dock = g.item(hi('dock-scheduling-api'), {
    title: 'Dock scheduling API',
    spaceId: WMS,
    dueOffsetDays: 40,
  });
  g.own(h('greta'), dock, 2, 1, -1);
  g.touch('edited', h('hamid'), dock, -6);
  g.links.push({ type: 'relates', fromId: opt, toId: dock });

  // Done work: never ranked.
  const old = g.item(hi('barcode-migration'), {
    title: 'Barcode migration',
    spaceId: WMS,
    status: 'done',
  });
  g.own(h('greta'), old, 2, 1, -60);
  return g.snapshot();
}

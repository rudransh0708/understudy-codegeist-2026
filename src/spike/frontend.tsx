import React, { useState } from 'react';
import ForgeReconciler, {
  Button,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { Defs } from './contract';
import { CURATED_QUERIES, type CuratedQuery, type InputKind } from '../adapters/twg/curated';
import {
  discover,
  initialInputs,
  inputAris,
  mergeRuns,
  toMarkdown,
  type CaseResult,
  type Inputs,
  type SpikeContext,
} from './runner';
import { checkToMarkdown, runNorthwindCheck, type CheckRow } from './northwind';
import { NORTHWIND_EXPECTED } from './northwind-expected';

const invoke = makeInvoke<Defs>();

// Inputs are derived, never typed: UI Kit text fields dropped keystrokes in Step 1A.
const INPUT_LABELS: Record<InputKind, string> = {
  user: 'User (you)',
  jiraSpace: 'Jira space (this space)',
  confluenceSpace: 'Confluence space (discovered from the team)',
  workItem: 'Work items (discovered)',
  page: `Confluence page ("${NORTHWIND_EXPECTED.page.title}")`,
  goal: 'Goal (discovered)',
  team: 'Team (discovered)',
};

const STATUS_APPEARANCE = { PASS: 'success', FAIL: 'removed', INFO: 'default' } as const;

/** Runs one query over every ARI in its input field, one resolver call per ARI. */
async function runCase(q: CuratedQuery, inputs: Inputs, cloudId?: string): Promise<CaseResult> {
  const aris = inputAris(q, inputs, cloudId);
  if (!aris.length) return { ...mergeRuns(q.key, []), error: `No ${q.input} input` };
  const runs = [];
  for (const ari of aris) {
    runs.push({ ari, result: await invoke('runQuery', { key: q.key, inputAri: ari }) });
  }
  return mergeRuns(q.key, runs);
}

/** Waits for the product context, then mounts the spike with ARIs seeded from it. */
const App = () => {
  const context = useProductContext();
  if (!context) return <Text>Loading context…</Text>;
  const ctx: SpikeContext = {
    accountId: context.accountId,
    cloudId: context.cloudId,
    projectId: context.extension?.project?.id,
  };
  const spaceKey: string = context.extension?.project?.key ?? 'unknown space';
  return (
    <Stack space="space.400">
      <Step1C />
      <NorthwindCheck ctx={ctx} spaceKey={spaceKey} />
      <Spike ctx={ctx} />
    </Stack>
  );
};

type SpikeAction =
  | 'timedScan'
  | 'pushAsync'
  | 'async'
  | 'heartbeat'
  | 'storageTest'
  | 'scan'
  | 'lifecycle'
  | 'rovo'
  | 'spikePlans'
  | 'llmTest'
  | 'llm'
  | 'twgProbe';

const STEP_1C: { action: SpikeAction; label: string }[] = [
  { action: 'timedScan', label: 'Timed scan (S1)' },
  { action: 'pushAsync', label: 'Push async event (S2)' },
  { action: 'async', label: 'Check async result (S2)' },
  { action: 'heartbeat', label: 'Check heartbeat (S3)' },
  { action: 'storageTest', label: 'Storage test: KVS vs SQL (S4)' },
  { action: 'scan', label: 'Check stored scans (S4)' },
  { action: 'lifecycle', label: 'Check lifecycle events (S6)' },
  { action: 'rovo', label: 'Check Rovo action log (S7–S9)' },
  { action: 'spikePlans', label: 'Check spike plans (S8)' },
  { action: 'llmTest', label: 'Run LLM test (S10)' },
  { action: 'llm', label: 'Check LLM runs (S10)' },
  { action: 'twgProbe', label: 'Graph query-context probe (blocker)' },
];

const callSpike = (action: SpikeAction): Promise<unknown> => {
  if (action === 'timedScan') return invoke('timedScan');
  if (action === 'pushAsync') return invoke('pushAsync');
  if (action === 'storageTest') return invoke('storageTest');
  if (action === 'spikePlans') return invoke('spikePlans');
  if (action === 'llmTest') return invoke('llmTest');
  if (action === 'twgProbe') return invoke('twgProbe');
  return invoke('readSpike', { prefix: action });
};

/** Calls one spike action and times the browser round trip. */
async function timedCall(action: SpikeAction) {
  const t = Date.now();
  try {
    const result = await callSpike(action);
    return { action, clientMs: Date.now() - t, json: JSON.stringify(result, null, 2) };
  } catch (err) {
    return { action, clientMs: Date.now() - t, json: `Error: ${String(err)}` };
  }
}

/** Step 1C spike buttons. Output is JSON to copy into docs/spike-1c.md. */
const Step1C = () => {
  const [running, setRunning] = useState<SpikeAction | null>(null);
  const [out, setOut] = useState<{ action: SpikeAction; clientMs: number; json: string } | null>(
    null,
  );
  const run = async (action: SpikeAction) => {
    setRunning(action);
    setOut(await timedCall(action));
    setRunning(null);
  };
  return (
    <Stack space="space.200">
      <Heading size="medium">Step 1C spikes</Heading>
      <Inline space="space.100" shouldWrap>
        {STEP_1C.map(({ action, label }) => (
          <LoadingButton
            key={action}
            isLoading={running === action}
            isDisabled={running !== null && running !== action}
            onClick={() => void run(action)}
          >
            {label}
          </LoadingButton>
        ))}
      </Inline>
      {out && (
        <Stack space="space.100">
          <Text>{`${out.action}: browser round trip ${out.clientMs} ms. Copy the JSON below.`}</Text>
          <CodeBlock language="json" text={out.json} />
        </Stack>
      )}
    </Stack>
  );
};

/** One button: runs the ground-truth comparison with inputs derived from context + seed. */
const NorthwindCheck = ({ ctx, spaceKey }: { ctx: SpikeContext; spaceKey: string }) => {
  const [rows, setRows] = useState<CheckRow[]>([]);
  const [ranAt, setRanAt] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    if (!ctx.cloudId) return setError('No cloudId in the product context');
    setRunning(true);
    setError(null);
    setRows([]);
    try {
      await runNorthwindCheck(
        (key, inputAri) => invoke('runQuery', { key, inputAri }),
        { cloudId: ctx.cloudId, projectId: ctx.projectId },
        NORTHWIND_EXPECTED,
        (row) => setRows((prev) => [...prev, row]),
      );
      setRanAt(new Date().toISOString());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setRunning(false);
  };

  const head = {
    cells: ['Check', 'Query', 'Expected', 'Found', 'Status', 'Note'].map((content, i) => ({
      key: `h${i}`,
      content,
    })),
  };
  const tableRows = rows.map((r, i) => ({
    key: `r${i}`,
    cells: [
      { key: 'c', content: r.check },
      { key: 'q', content: r.query },
      { key: 'e', content: r.expected },
      { key: 'f', content: r.found },
      { key: 's', content: <Lozenge appearance={STATUS_APPEARANCE[r.status]}>{r.status}</Lozenge> },
      { key: 'n', content: r.note },
    ],
  }));

  return (
    <Stack space="space.200">
      <Heading size="medium">Northwind check</Heading>
      <Text>
        Compares Teamwork Graph answers (as you) with seed/ground-truth.json. Inputs come from this
        space and the seed record: nothing to type.
      </Text>
      <Inline space="space.100">
        <LoadingButton appearance="primary" isLoading={running} onClick={start}>
          Northwind check
        </LoadingButton>
      </Inline>
      {error && (
        <SectionMessage appearance="error" title="Check stopped">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {rows.length > 0 && <DynamicTable caption="Expected vs found" head={head} rows={tableRows} />}
      {ranAt && (
        <Stack space="space.100">
          <Heading size="small">Copy as Markdown</Heading>
          <CodeBlock
            language="markdown"
            text={checkToMarkdown(rows, NORTHWIND_EXPECTED, ranAt, spaceKey)}
          />
        </Stack>
      )}
    </Stack>
  );
};

const Spike = ({ ctx }: { ctx: SpikeContext }) => {
  const { cloudId } = ctx;
  const [inputs, setInputs] = useState<Inputs>(() => ({
    ...initialInputs(ctx),
    page: NORTHWIND_EXPECTED.page.id,
  }));
  const [results, setResults] = useState<Record<string, CaseResult>>({});
  const [running, setRunning] = useState<string | null>(null);

  const run = async (list: readonly CuratedQuery[]) => {
    // Carry inputs through the loop locally: React state updates land after the loop ends.
    let current = inputs;
    for (const q of list) {
      setRunning(q.key);
      const result = await runCase(q, current, cloudId);
      setResults((prev) => ({ ...prev, [q.key]: result }));
      current = discover(current, result);
      setInputs(current);
    }
    setRunning(null);
  };

  const head = {
    cells: [
      'Query',
      'Rows',
      'Pages',
      'Short pages w/ more',
      'Null nodes',
      'ms',
      'Scopes',
      'Error',
      '',
    ].map((content, i) => ({ key: `h${i}`, content })),
  };
  const rows = CURATED_QUERIES.map((q) => {
    const r = results[q.key];
    return {
      key: q.key,
      cells: [
        { key: 'q', content: q.key },
        {
          key: 'rows',
          content: r ? (
            <Lozenge appearance={r.error ? 'removed' : r.rows ? 'success' : 'moved'}>
              {`${r.rows}${r.truncated ? '+' : ''}${r.perInput.length > 1 ? ` (${r.perInput.map((p) => p.rows).join('/')})` : ''}`}
            </Lozenge>
          ) : (
            '—'
          ),
        },
        { key: 'pages', content: r ? String(r.pages) : '' },
        { key: 'short', content: r ? String(r.shortPagesWithMore) : '' },
        { key: 'null', content: r ? String(r.nullNodes) : '' },
        { key: 'ms', content: r ? String(r.ms) : '' },
        { key: 'scopes', content: q.scopes.join(', ') },
        { key: 'err', content: r?.error ?? '' },
        {
          key: 'run',
          content: (
            <LoadingButton
              spacing="compact"
              isLoading={running === q.key}
              isDisabled={running !== null}
              onClick={() => run([q])}
            >
              Run
            </LoadingButton>
          ),
        },
      ],
    };
  });

  return (
    <Stack space="space.200">
      <SectionMessage appearance="information" title="Teamwork Graph curated-query spike">
        <Text>
          Each query runs as you (asUser) and pages until hasNextPage is false. Zero rows can mean
          "no data" or "scope not granted": the API does not tell them apart.
        </Text>
      </SectionMessage>

      <Stack space="space.100">
        <Heading size="small">Inputs</Heading>
        {(Object.keys(INPUT_LABELS) as InputKind[]).map((kind) => (
          <Text key={kind}>
            {`${INPUT_LABELS[kind]}: ${inputs[kind] || '(not yet discovered)'}`}
          </Text>
        ))}
      </Stack>

      <Inline space="space.100">
        <LoadingButton
          appearance="primary"
          isLoading={running !== null}
          onClick={() => run(CURATED_QUERIES)}
        >
          Run all
        </LoadingButton>
        <Button isDisabled={running !== null} onClick={() => setResults({})}>
          Clear results
        </Button>
      </Inline>

      <DynamicTable caption="Curated query results" head={head} rows={rows} />

      <Heading size="small">Results as Markdown</Heading>
      <CodeBlock language="markdown" text={toMarkdown(CURATED_QUERIES, results)} />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

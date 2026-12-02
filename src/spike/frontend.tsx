import React, { useState } from 'react';
import ForgeReconciler, {
  Button,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Textfield,
  useProductContext,
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { Defs } from './contract';
import { CURATED_QUERIES, type CuratedQuery, type InputKind } from './curated';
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

const invoke = makeInvoke<Defs>();

const INPUT_LABELS: Record<InputKind, string> = {
  user: 'User ARI (you)',
  jiraSpace: 'Jira space ARI (this space)',
  confluenceSpace: 'Confluence space ARI (discovered from the team)',
  workItem: 'Work item ARIs (discovered; comma-separated)',
  page: 'Confluence page URL, id or ARI',
  goal: 'Goal ARI (discovered)',
  team: 'Team ARI (discovered)',
};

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
  return <Spike ctx={ctx} />;
};

const Spike = ({ ctx }: { ctx: SpikeContext }) => {
  const { cloudId } = ctx;
  const [inputs, setInputs] = useState<Inputs>(() => initialInputs(ctx));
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
          <Stack key={kind} space="space.050">
            <Label labelFor={`in-${kind}`}>{INPUT_LABELS[kind]}</Label>
            <Textfield
              id={`in-${kind}`}
              isCompact
              isMonospaced
              value={inputs[kind]}
              onChange={(e) => setInputs({ ...inputs, [kind]: e.target.value })}
            />
          </Stack>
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

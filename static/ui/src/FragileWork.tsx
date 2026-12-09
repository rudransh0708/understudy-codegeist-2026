// "Fragile work": scan with progress, the ranked table, R6 vs R7, and where the data came from.
// Each fragile row opens its understudies (PICK) and brief (DRAFT); backup requests sit on top.
// Scores work, never people (principle 1): people appear only as an item's knowers.
import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import { makeInvoke } from '@forge/bridge';
import { useCallback, useEffect, useState } from 'react';
import type { Defs, Progress, Results } from '../../../src/app/contract';
import { restUseLine, sourcesLine } from '../../../src/app/sources';
import type { ItemScore, TeamReport } from '../../../src/engine/analyze';
import { BackupRequests } from './Requests';
import { ItemPanel } from './Understudies';

const invoke = makeInvoke<Defs>();

const panel = xcss({
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  flex: '1 1 0',
});

// Keeps the label chip and the number on one line, whatever the column width.
const noWrap = xcss({ whiteSpace: 'nowrap', minWidth: '7.5rem' });

const LABEL = { high: 'removed', medium: 'moved', low: 'default' } as const;

const docLine = (d: ItemScore) =>
  `+ linked doc · ${d.title} · ${
    d.knowers.length === 1
      ? `only ${d.knowers[0]?.name}`
      : d.knowers.map((k) => k.name).join(', ') || 'no knower'
  } · F ${d.F.toFixed(2)}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function BusFactors({ report }: { report: TeamReport }) {
  const { critical, classic, contrast } = report;
  return (
    <Stack space="space.150">
      <Inline space="space.200" shouldWrap>
        <Box xcss={panel}>
          <Stack space="space.100">
            <Text weight="bold">Critical bus factor (R6): {critical.value ?? 'none found'}</Text>
            <Text>{critical.sentence}</Text>
          </Stack>
        </Box>
        <Box xcss={panel}>
          <Stack space="space.100">
            <Text weight="bold">Classic truck factor (R7): {classic.value}</Text>
            <Text color="color.text.subtle">
              Removing {classic.removed.map((m) => m.name).join(', ') || 'nobody'} leaves{' '}
              {pct(classic.orphanedShare)} of the weighted work without a knower.
            </Text>
          </Stack>
        </Box>
      </Inline>
      {contrast && <SectionMessage appearance="warning">{contrast}</SectionMessage>}
    </Stack>
  );
}

function Sources({ report, reused }: { report: TeamReport; reused: number }) {
  const { fallbacks, requests, failedRequestIds } = report.meta;
  return (
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">
        Data sources: {sourcesLine(report.meta)} · {requests} requests
        {reused ? ` · ${reused} items reused from the previous scan` : ''}
        {failedRequestIds.length ? ` · ${failedRequestIds.length} failed graph calls logged` : ''}
      </Text>
      {fallbacks.map((f) => (
        <Text key={f.kind + f.signal + f.reason} size="small" color="color.text.subtle">
          {restUseLine(f)}
        </Text>
      ))}
    </Stack>
  );
}

const head = {
  cells: [
    { key: 'item', content: 'Item', width: 22 },
    { key: 'f', content: 'Fragility F', width: 12 },
    { key: 'k', content: 'K', width: 5 },
    { key: 'knowers', content: 'Knowers', width: 10 },
    { key: 'i', content: 'Importance', width: 8 },
    { key: 'reason', content: 'Why', width: 43 },
  ],
};

const row = (s: ItemScore, open: (id: string) => void) => ({
  key: s.id,
  cells: [
    {
      key: 'item',
      content: (
        <Stack space="space.050">
          <Text weight="medium">{s.key ? `${s.key} · ${s.title}` : s.title}</Text>
          {s.docs.map((d) => (
            <Text key={d.id} size="small" color="color.text.subtle">
              {docLine(d)}
            </Text>
          ))}
          {s.pick && (
            <Box>
              <Button spacing="compact" onClick={() => open(s.id)}>
                Understudies{s.pick.candidates[0] ? `: ${s.pick.candidates[0].name}` : ''}
              </Button>
            </Box>
          )}
        </Stack>
      ),
    },
    {
      key: 'f',
      content: (
        <Box xcss={noWrap}>
          <Inline space="space.075" alignBlock="center">
            <Lozenge appearance={LABEL[s.label]} maxWidth="none">
              {s.label}
            </Lozenge>
            <Text>{s.F.toFixed(2)}</Text>
          </Inline>
          {s.before && s.before.F.toFixed(2) !== s.F.toFixed(2) && (
            <Text size="small" color="color.text.subtle">
              was {s.before.F.toFixed(2)}
            </Text>
          )}
        </Box>
      ),
    },
    { key: 'k', content: s.K.toFixed(2) },
    { key: 'knowers', content: s.knowers.map((k) => k.name).join(', ') || 'nobody' },
    { key: 'i', content: s.I.toFixed(2) },
    { key: 'reason', content: s.reason },
  ],
});

export function FragileWork() {
  const [results, setResults] = useState<Results | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openUnit, setOpenUnit] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await invoke('getResults', {});
    setResults(r);
    return r;
  }, []);

  const [waiting, setWaiting] = useState<number | null>(null);

  /** Waits `ms`, showing "resuming in N s" each second. */
  const pause = useCallback(async (ms: number) => {
    for (let left = Math.ceil(ms / 1000); left > 0; left--) {
      setWaiting(left);
      await new Promise((r) => setTimeout(r, 1000));
    }
    setWaiting(null);
  }, []);

  // Phase 2 runs as one resolver call per batch, so each stays inside the limits (D1). When
  // Atlassian rate-limits us, the scan pauses for as long as the server asks, then resumes.
  const drive = useCallback(
    async (kind: 'startScan' | 'rescan' | 'scanBatch') => {
      let p = await invoke(kind);
      // Rate-limited before the scan could start: try again, a few times.
      for (let tries = 0; p.status === 'failed' && p.resumeInMs && tries < 5; tries++) {
        await pause(p.resumeInMs);
        p = await invoke(kind);
      }
      setProgress(p);
      while (p.status === 'details') {
        if (p.resumeInMs) await pause(p.resumeInMs);
        p = await invoke('scanBatch');
        setProgress(p);
      }
      if (p.status === 'failed') setError(p.error ?? 'The scan didn’t finish. Try again.');
      await load();
    },
    [load, pause],
  );

  const run = (kind: 'startScan' | 'rescan' | 'scanBatch') => async () => {
    setBusy(true);
    setError(null);
    try {
      await drive(kind);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setWaiting(null);
    }
  };

  useEffect(() => {
    invoke('getResults', {}).then(setResults, (e: unknown) => setError(message(e)));
  }, []);

  const report = results?.report;
  const unfinished = !busy && results?.progress?.status === 'details';
  const shown = busy ? progress : null;

  return (
    <Box>
      <Stack space="space.300">
        <Stack space="space.100">
          <Heading size="large">Fragile work</Heading>
          <Text color="color.text.subtle">
            Work only one person understands, most fragile first. F = I · min(1, max(0, 2 − K)): I
            is how much the item matters, K how many people effectively know it.
          </Text>
        </Stack>

        <Inline space="space.100" alignBlock="center">
          <Button appearance="primary" isDisabled={busy} onClick={() => void run('startScan')()}>
            {results?.report && !results.sample
              ? 'Full rescan'
              : `Scan ${results?.project.key ?? ''}`}
          </Button>
          {results?.report && !results.sample && (
            <Button isDisabled={busy} onClick={() => void run('rescan')()}>
              Rescan changes
            </Button>
          )}
          {unfinished && (
            <Button isDisabled={busy} onClick={() => void run('scanBatch')()}>
              Resume scan
            </Button>
          )}
        </Inline>

        <BackupRequests onAnswered={() => void load()} />

        {shown && (
          <Stack space="space.075">
            <ProgressBar
              ariaLabel="Scan progress"
              value={shown.total ? shown.done / shown.total : 0}
              isIndeterminate={shown.batches === 0 && shown.done === 0}
            />
            <Text size="small" color="color.text.subtle">
              {shown.done} of {shown.total} items · batch {shown.batches} · {shown.requests}{' '}
              requests
            </Text>
            {waiting !== null && (
              <Text size="small" color="color.text.warning">
                Atlassian is rate-limiting us, resuming in {waiting} s… Your last scan stays below
                meanwhile.
              </Text>
            )}
          </Stack>
        )}

        {error && (
          <SectionMessage appearance="warning" title="The scan didn’t finish">
            {error}
          </SectionMessage>
        )}
        {results?.sample && (
          <SectionMessage title="Sample data">
            This is the bundled Northwind sample team. Scan {results.project.key} to see your own
            work, read as you from the Teamwork Graph.
          </SectionMessage>
        )}
        {results?.health?.degraded && (
          <SectionMessage
            appearance="warning"
            title="Degraded scan: Teamwork Graph unavailable, scores may be understated"
            actions={[
              <SectionMessageAction key="retry" onClick={() => void run('startScan')()}>
                Retry
              </SectionMessageAction>,
            ]}
          >
            {results.health.why}. Without the graph, goal links, linked pages and some contributions
            are missing, so fragility can look lower than it is. Changes since an earlier scan are
            not shown.
          </SectionMessage>
        )}
        {results?.degradedRun && (
          <SectionMessage
            appearance="warning"
            title={`The scan on ${results.degradedRun.finishedAt.slice(0, 10)} was degraded and not used`}
            actions={[
              <SectionMessageAction key="retry" onClick={() => void run('startScan')()}>
                Retry
              </SectionMessageAction>,
            ]}
          >
            {results.degradedRun.health.why}. Showing your last good scan, scored{' '}
            {results.report?.referenceDate}, so scores are only compared like with like.
          </SectionMessage>
        )}
        {results?.staleSince && (
          <SectionMessage appearance="warning" title={`Stale since ${results.staleSince}`}>
            These scores come from a scan more than a week old. Rescan to refresh them.
          </SectionMessage>
        )}

        {report && (
          <>
            <Text weight="bold">
              {report.team.name} · scored {report.referenceDate}
            </Text>
            <BusFactors report={report} />
            <DynamicTable
              caption="Ranked work"
              head={head}
              rows={report.ranked.map((s) => row(s, setOpenUnit))}
              isLoading={busy && !results}
              emptyView={<Text>No live epics or pages found for this team.</Text>}
            />
            {openUnit && (
              <ItemPanel key={openUnit} unitId={openUnit} onClose={() => setOpenUnit(null)} />
            )}
            <Sources report={report} reused={results?.reused ?? 0} />
          </>
        )}
        {!report && results && !busy && (
          <Text>No scan yet. Press Scan to find the work only one person understands.</Text>
        )}
      </Stack>
    </Box>
  );
}

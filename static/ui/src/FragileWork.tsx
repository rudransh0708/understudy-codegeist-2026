// "Fragile work" (FIND): the ranked list, the team-wide absence numbers, the scan with progress
// and where the data came from. A fragile row opens its backups (PICK) and brief (DRAFT) in a
// modal. Plain words first; the method's letters (R6, R7, K, I) only on hover.
// Scores work, never people (principle 1): people appear only as who knows an item.
import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import ModalDialog, { ModalBody, ModalTransition } from '@atlaskit/modal-dialog';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Tooltip from '@atlaskit/tooltip';
import { makeInvoke } from '@forge/bridge';
import { useCallback, useEffect, useState } from 'react';
import type { Defs, Progress, Results } from '../../../src/app/contract';
import { estimateLeftMs, etaText } from '../../../src/app/eta';
import { restUseLine, sourcesLine } from '../../../src/app/sources';
import type { ItemScore, TeamReport } from '../../../src/engine/analyze';
import { ErrorNote } from './ErrorNote';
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

/** One chip scheme everywhere: high red, medium yellow, low grey. */
export const LABEL = { high: 'removed', medium: 'moved', low: 'default' } as const;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const who = (s: Pick<ItemScore, 'knowers'>) =>
  s.knowers.length === 1
    ? `only ${s.knowers[0]?.name}`
    : s.knowers.map((k) => k.name).join(', ') || 'nobody yet';

function AbsenceNumbers({ report }: { report: TeamReport }) {
  const { critical, classic, contrast } = report;
  if (report.readiness?.hideTeamFactors) return null;
  return (
    <Stack space="space.150">
      <Inline space="space.200" shouldWrap>
        <Box xcss={panel}>
          <Stack space="space.100">
            <Tooltip content="Critical bus factor (R6): the fewest people whose absence leaves goal-linked or soon-due work with nobody who knows it.">
              <Text weight="bold">One absence stalls work: {critical.value ?? 'no'}</Text>
            </Tooltip>
            <Text>{critical.sentence}</Text>
          </Stack>
        </Box>
        <Box xcss={panel}>
          <Stack space="space.100">
            <Tooltip content="Classic truck factor (R7, Avelino et al. 2016): how many people can leave before more than half of the weighted work has nobody who knows it.">
              <Text weight="bold">Classic truck factor: {classic.value}</Text>
            </Tooltip>
            <Text color="color.text.subtle">
              Losing {classic.removed.map((m) => m.name).join(', ') || 'nobody'} leaves{' '}
              {pct(classic.orphanedShare)} of the weighted work without anyone who knows it.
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
    { key: 'item', content: 'Work', width: 30 },
    { key: 'f', content: 'Fragility', width: 14 },
    { key: 'knowers', content: 'People who really know this', width: 16 },
    { key: 'reason', content: 'Why', width: 40 },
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
              + linked doc · {d.title} · {who(d)}
            </Text>
          ))}
          {s.pick && (
            <Box>
              <Button
                spacing="compact"
                onClick={() => open(s.id)}
                aria-label={`Backup and handover for ${s.title}`}
              >
                {s.pick.candidates[0] ? `Backup: ${s.pick.candidates[0].name} →` : 'Backup →'}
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
          <Tooltip
            content={`Fragility ${s.F.toFixed(2)} = importance ${s.I.toFixed(2)} × how much it rests on one person (effective knowers K = ${s.K.toFixed(2)}).`}
          >
            <Inline space="space.075" alignBlock="center">
              <Lozenge appearance={LABEL[s.label]} maxWidth="none">
                {s.label}
              </Lozenge>
              <Text>{s.F.toFixed(2)}</Text>
            </Inline>
          </Tooltip>
          {s.before && s.before.F.toFixed(2) !== s.F.toFixed(2) && (
            <Text size="small" color="color.text.subtle">
              was {s.before.F.toFixed(2)}
            </Text>
          )}
        </Box>
      ),
    },
    { key: 'knowers', content: who(s) },
    { key: 'reason', content: s.reason },
  ],
});

/** Banners that say whose data this is: the sample, a colleague's scan, readiness notes. */
function Whose({
  results,
  onScan,
  onSample,
}: {
  results: Results;
  onScan: () => void;
  onSample: (on: boolean) => void;
}) {
  const key = results.project.key;
  if (results.sample)
    return (
      <SectionMessage
        appearance="discovery"
        title="Sample team: Northwind Payments"
        actions={[
          <SectionMessageAction key="scan" onClick={onScan}>
            Scan your own team →
          </SectionMessageAction>,
          ...(results.hasScan
            ? [
                <SectionMessageAction key="back" onClick={() => onSample(false)}>
                  Back to {key}’s scan
                </SectionMessageAction>,
              ]
            : []),
        ]}
      >
        You’re exploring a made-up team, not your site. Everything works except asking people and
        creating Jira tasks: scan your own team to do those.
      </SectionMessage>
    );
  const notes = results.report?.readiness?.notes ?? [];
  return (
    <Stack space="space.100">
      {results.source === 'shared' && (
        <SectionMessage title="Your team’s latest scan, as you can see it">
          A colleague scanned {key} on {results.report?.meta.fetchedAt.slice(0, 10)}. You see the
          work you can open
          {results.hiddenItems
            ? `; it also includes ${results.hiddenItems} ${results.hiddenItems === 1 ? 'item' : 'items'} you can’t open, left out here`
            : ''}
          . Rescan to see it as you.
        </SectionMessage>
      )}
      {notes.length > 0 && (
        <SectionMessage title="About this data">
          <Stack space="space.050">
            {notes.map((n) => (
              <Text key={n}>{n}</Text>
            ))}
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
}

export function FragileWork({ onResults }: { onResults?: (r: Results) => void }) {
  const [results, setResults] = useState<Results | null>(null);
  const [viewSample, setViewSample] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [openUnit, setOpenUnit] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<number | null>(null);
  const [eta, setEta] = useState<string | null>(null);
  /** Progress and "about N minutes left", from the pace so far. */
  const track = useCallback((p: Progress) => {
    setProgress(p);
    setEta(etaText(estimateLeftMs(p, Date.now())));
  }, []);

  const load = useCallback(
    async (sample = viewSample) => {
      const r = await invoke('getResults', { sample });
      setResults(r);
      onResults?.(r);
      return r;
    },
    [viewSample, onResults],
  );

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
      track(p);
      while (p.status === 'details') {
        if (p.resumeInMs) await pause(p.resumeInMs);
        p = await invoke('scanBatch');
        track(p);
      }
      if (p.status === 'failed') setError(new Error(p.error ?? 'The scan didn’t finish.'));
      setViewSample(false);
      await load(false);
    },
    [load, pause, track],
  );

  const run = (kind: 'startScan' | 'rescan' | 'scanBatch') => async () => {
    setBusy(true);
    setError(null);
    try {
      await drive(kind);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setWaiting(null);
    }
  };

  const switchSample = (on: boolean) => {
    setViewSample(on);
    setOpenUnit(null);
    void load(on).catch(setError);
  };

  useEffect(() => {
    invoke('getResults', { sample: false }).then(
      (r) => {
        setResults(r);
        onResults?.(r);
      },
      (e: unknown) => setError(e),
    );
  }, [onResults]);

  const report = results?.report;
  const real = results && !results.sample;
  const unfinished = !busy && results?.progress?.status === 'details';
  const shown = busy ? progress : null;
  const title = report?.ranked.find((r) => r.id === openUnit)?.title;

  return (
    <Box>
      <Stack space="space.300">
        <Stack space="space.100">
          <Heading size="large">Fragile work</Heading>
          <Text color="color.text.subtle">
            Work only one person really knows, most fragile first. Fragility is high when the work
            matters (a goal, a close due date) and rests on one person.
          </Text>
        </Stack>

        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button appearance="primary" isDisabled={busy} onClick={() => void run('startScan')()}>
            {real ? 'Full rescan' : `Scan your own team (${results?.project.key ?? '…'}) →`}
          </Button>
          {real && results.source === 'own' && (
            <Button isDisabled={busy} onClick={() => void run('rescan')()}>
              Rescan changes
            </Button>
          )}
          {unfinished && (
            <Button isDisabled={busy} onClick={() => void run('scanBatch')()}>
              Resume scan
            </Button>
          )}
          {real && (
            <Button appearance="subtle" isDisabled={busy} onClick={() => switchSample(true)}>
              View sample
            </Button>
          )}
        </Inline>

        <BackupRequests onAnswered={() => void load()} />

        {shown && (
          <Box role="status" aria-live="polite">
            <Stack space="space.075">
              <ProgressBar
                ariaLabel="Scan progress"
                value={shown.total ? shown.done / shown.total : 0}
                isIndeterminate={shown.batches === 0 && shown.done === 0}
              />
              <Text size="small" color="color.text.subtle">
                {shown.batches === 0 && shown.done === 0
                  ? 'Finding your team’s work…'
                  : `${shown.done} of ${shown.total} items${eta ? ` · ${eta}` : ''}`}
              </Text>
              {waiting !== null && (
                <Text size="small" color="color.text.warning">
                  Atlassian is rate-limiting us, resuming in {waiting} s… Your last scan stays below
                  meanwhile.
                </Text>
              )}
            </Stack>
          </Box>
        )}

        {error !== null && <ErrorNote error={error} title="The scan didn’t finish" />}
        {results && (
          <Whose results={results} onScan={() => void run('startScan')()} onSample={switchSample} />
        )}
        {results?.health?.degraded && (
          <SectionMessage
            appearance="warning"
            title="The Teamwork Graph didn’t answer: scores may be too low"
            actions={[
              <SectionMessageAction key="retry" onClick={() => void run('startScan')()}>
                Retry
              </SectionMessageAction>,
            ]}
          >
            {results.health.why}. Without the graph, goal links, linked pages and some contributions
            are missing, so work can look less fragile than it is. Changes since an earlier scan are
            not shown.
          </SectionMessage>
        )}
        {results?.degradedRun && (
          <SectionMessage
            appearance="warning"
            title={`The scan on ${results.degradedRun.finishedAt.slice(0, 10)} was incomplete and not used`}
            actions={[
              <SectionMessageAction key="retry" onClick={() => void run('startScan')()}>
                Retry
              </SectionMessageAction>,
            ]}
          >
            {results.degradedRun.health.why}. Showing the last complete scan, scored{' '}
            {results.report?.referenceDate}, so changes are only compared like with like.
          </SectionMessage>
        )}
        {results?.staleSince && (
          <SectionMessage appearance="warning" title={`Out of date since ${results.staleSince}`}>
            These scores come from a scan more than a week old. Rescan to refresh them.
          </SectionMessage>
        )}

        {!results && error === null && <ProgressBar ariaLabel="Loading" isIndeterminate />}

        {report && (
          <>
            <Text weight="bold">
              {report.team.name} · scored {report.referenceDate}
            </Text>
            <AbsenceNumbers report={report} />
            <DynamicTable
              caption="Ranked work"
              head={head}
              rows={report.ranked.map((s) => row(s, setOpenUnit))}
              emptyView={
                <Text>
                  Nothing to rank yet: no live epics, work items or linked pages in this team’s
                  spaces.
                </Text>
              }
            />
            <Sources report={report} reused={results?.reused ?? 0} />
          </>
        )}
      </Stack>
      <ModalTransition>
        {openUnit && (
          <ModalDialog onClose={() => setOpenUnit(null)} width="x-large" label={title}>
            <ModalBody>
              <ItemPanel key={openUnit} unitId={openUnit} onClose={() => setOpenUnit(null)} />
            </ModalBody>
          </ModalDialog>
        )}
      </ModalTransition>
    </Box>
  );
}

// "Fragile work" (FIND): the ranked list, the team-wide absence numbers, the scan with progress
// and where the data came from. A fragile row opens its backups (PICK) and brief (DRAFT) in a
// modal. Plain words first; the method's letters (R6, R7, K, I) only on hover.
// Scores work, never people (principle 1): people appear only as who knows an item.
import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import ModalDialog, { ModalBody, ModalTransition } from '@atlaskit/modal-dialog';
import { Box, Inline, Pressable, Stack, Text, xcss } from '@atlaskit/primitives';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import Tooltip from '@atlaskit/tooltip';
import { makeInvoke } from '@forge/bridge';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LEFT_OUT, type Defs, type Progress, type Results } from '../../../src/app/contract';
import { estimateLeftMs, etaText } from '../../../src/app/eta';
import { scanCall } from '../../../src/app/watchdog';
import { restUseLine, scanCost, sourcesLine } from '../../../src/app/sources';
import type { ItemScore, TeamReport } from '../../../src/engine/analyze';
import { classicMeasured, classicText } from '../../../src/app/classic-line';
import {
  CLASSIC_DEFINITION,
  ONE_ABSENCE_DEFINITION,
  WHY_THEY_DIFFER,
} from '../../../src/engine/wording';
import { ErrorNote } from './ErrorNote';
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
            <Tooltip content={ONE_ABSENCE_DEFINITION}>
              <Text weight="bold">One absence stalls work: {critical.value ?? 'no'}</Text>
            </Tooltip>
            <Text>{critical.sentence}</Text>
          </Stack>
        </Box>
        <Box xcss={panel}>
          <Stack space="space.100">
            <Tooltip content={`${CLASSIC_DEFINITION} ${WHY_THEY_DIFFER}`}>
              <Text weight="bold">{classicText(classic, report.readiness?.liveItems)}</Text>
            </Tooltip>
            {classicMeasured(classic) && (
              <Text color="color.text.subtle">
                Losing {classic.removed.map((m) => m.name).join(', ')} leaves{' '}
                {pct(classic.orphanedShare)} of the weighted work without anyone who knows it.
              </Text>
            )}
          </Stack>
        </Box>
      </Inline>
      {contrast && <SectionMessage appearance="warning">{contrast}</SectionMessage>}
    </Stack>
  );
}

function Sources({ report, reused }: { report: TeamReport; reused: number }) {
  const { fallbacks, failedRequestIds } = report.meta;
  // The source mix stays visible (D3); call-level reasons are for support, behind Details.
  const details = [
    scanCost(report.meta),
    ...(reused ? [`${reused} items reused from the previous scan`] : []),
    ...(failedRequestIds.length ? [`${failedRequestIds.length} failed graph calls logged`] : []),
    ...fallbacks.map(restUseLine),
  ].join(' · ');
  return (
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">
        Data sources: {sourcesLine(report.meta)}
      </Text>
      <Details text={details} />
    </Stack>
  );
}

/** D15: is the team getting ready before anyone is out? Read-only, from stored data. */
function CoverageLine({ sample, scored }: { sample: boolean; scored: string }) {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    invoke('getCoverage', { sample }).then(
      (c) => setLine(c.sentence),
      () => setLine(null),
    );
  }, [sample, scored]);
  if (!line) return null;
  return (
    <Box xcss={coverageBox} role="note" aria-label="Team coverage">
      <Text>
        <Text weight="bold">Team coverage: </Text>
        {line}
      </Text>
    </Box>
  );
}

const coverageBox = xcss({
  padding: 'space.150',
  borderRadius: 'radius.medium',
  backgroundColor: 'color.background.neutral',
});

/** Raw, technical text for support: hidden until asked for. */
export function Details({ text }: { text: string | null | undefined }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <Box>
      <Button
        appearance="subtle"
        spacing="compact"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? 'Hide details' : 'Details'}
      </Button>
      {open && (
        <Text size="small" color="color.text.subtle">
          {text}
        </Text>
      )}
    </Box>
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

// The item's title opens its panel: a real button (Tab, Enter, Space), styled as a link.
const titleLink = xcss({
  padding: 'space.0',
  backgroundColor: 'color.background.neutral.subtle',
  color: 'color.link',
  textAlign: 'start',
  fontWeight: 'font.weight.medium',
  ':hover': { textDecoration: 'underline' },
});

const rowId = (id: string) => `understudy-row-${id}`;

/** The page's shape while the first answer loads: buttons, two cards, a few rows. */
function LoadingSkeleton() {
  return (
    <Stack space="space.200" aria-busy="true" aria-label="Loading your team’s work">
      <Skeleton width="16rem" height="2rem" borderRadius="var(--ds-radius-small)" isShimmering />
      <Inline space="space.200">
        <Skeleton width="20rem" height="5rem" borderRadius="var(--ds-radius-medium)" isShimmering />
        <Skeleton width="20rem" height="5rem" borderRadius="var(--ds-radius-medium)" isShimmering />
      </Inline>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton
          key={i}
          width="100%"
          height="2.5rem"
          borderRadius="var(--ds-radius-small)"
          isShimmering
        />
      ))}
    </Stack>
  );
}

const row = (s: ItemScore, open: (id: string) => void) => ({
  key: s.id,
  // A click anywhere on the row opens the item too; the title is the keyboard path.
  onClick: () => open(s.id),
  cells: [
    {
      key: 'item',
      content: (
        <Stack space="space.050">
          <Pressable
            id={rowId(s.id)}
            xcss={titleLink}
            onClick={() => open(s.id)}
            aria-label={`Open ${s.key ? `${s.key} ` : ''}${s.title}: backup and handover`}
          >
            {s.key ? `${s.key} · ${s.title}` : s.title}
          </Pressable>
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
          work you can open. {results.someHidden ? `${LEFT_OUT} ` : ''}Rescan to see it as you.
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

/** A welcome-strip step to show: the top item's row, its panel, or its brief. */
export interface Focus {
  step: 'find' | 'pick' | 'draft';
  /** Bumped on every click, so the same step works twice. */
  n: number;
}

export function FragileWork({
  onResults,
  focus,
}: {
  onResults?: (r: Results) => void;
  focus?: Focus | null;
}) {
  const [results, setResults] = useState<Results | null>(null);
  const [viewSample, setViewSample] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [openUnit, setOpenUnit] = useState<string | null>(null);
  const [closedStep, setClosedStep] = useState<number | null>(null);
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
  /** The current run: an answer that arrives after the watchdog gave up on it is ignored. */
  const runId = useRef(0);
  const drive = useCallback(
    async (kind: 'startScan' | 'rescan' | 'scanBatch', id: number) => {
      // Every call has a deadline (watchdog.ts, live 12 Dec: a silent 2-minute hang).
      const call = (lastTry = false) =>
        scanCall(kind === 'scanBatch' ? invoke('scanBatch') : invoke(kind, { lastTry }));
      const current = () => runId.current === id;
      let p = await call();
      // Atlassian was busy before the scan could start: try again, a few times. The last try
      // finishes on REST where the graph still fails (a degraded scan, flagged) rather than wait.
      for (let tries = 0; p.status === 'failed' && p.resumeInMs && tries < 5; tries++) {
        await pause(p.resumeInMs);
        if (!current()) return;
        p = await call(tries === 4);
      }
      if (!current()) return;
      track(p);
      while (p.status === 'details') {
        if (p.resumeInMs) await pause(p.resumeInMs);
        if (!current()) return;
        p = await scanCall(invoke('scanBatch'));
        if (!current()) return;
        track(p);
      }
      if (p.status === 'failed') setError(new Error(p.error ?? 'The scan didn’t finish.'));
      setViewSample(false);
      await load(false);
    },
    [load, pause, track],
  );

  const run = (kind: 'startScan' | 'rescan' | 'scanBatch') => async () => {
    const id = ++runId.current;
    setBusy(true);
    setError(null);
    // The bar shows at once, before the first call answers (it can take ~20 s on a cold start).
    setEta(null);
    setProgress({
      scanId: '',
      status: 'details',
      total: 0,
      done: 0,
      reused: 0,
      batches: 0,
      requests: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
    });
    try {
      await drive(kind, id);
    } catch (e) {
      if (runId.current === id) setError(e);
    } finally {
      if (runId.current === id) {
        setBusy(false);
        setWaiting(null);
      }
    }
  };

  const switchSample = (on: boolean) => {
    setViewSample(on);
    setOpenUnit(null);
    if (focus) setClosedStep(focus.n);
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

  // The welcome strip's steps: Find shows the top item, Pick opens it, Draft opens its brief.
  // Derived from `focus` (no state set in an effect); closing marks that click as handled.
  const top = report?.ranked[0]?.id;
  useEffect(() => {
    if (focus?.step !== 'find' || !top) return;
    const el = document.getElementById(rowId(top));
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus({ preventScroll: true });
  }, [focus, top]);
  const fromStep = focus && focus.step !== 'find' && closedStep !== focus.n && top ? top : null;
  const shownUnit = openUnit ?? fromStep;
  const title = report?.ranked.find((r) => r.id === shownUnit)?.title;
  const briefFocus = !openUnit && focus?.step === 'draft';
  const close = () => {
    setOpenUnit(null);
    if (focus) setClosedStep(focus.n);
  };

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

        {results?.report && (
          <CoverageLine
            sample={results.sample}
            scored={`${results.report.referenceDate}:${results.report.meta.fetchedAt}`}
          />
        )}

        {/* Until we know whether this project has a scan, a skeleton: never a "Scan your own
            team" that flips to a scan a moment later. */}
        {!results && error === null && <LoadingSkeleton />}
        {results && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Button appearance="primary" isDisabled={busy} onClick={() => void run('startScan')()}>
              {results.hasScan ? 'Full rescan' : `Scan your own team (${results.project.key}) →`}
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
        )}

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
                  Atlassian is busy, retrying in {waiting} s… Your last scan stays below meanwhile.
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
            title="Part of this scan is missing"
            actions={[
              <SectionMessageAction key="retry" onClick={() => void run('startScan')()}>
                Scan again
              </SectionMessageAction>,
            ]}
          >
            <Stack space="space.100">
              <Text>
                {results.health.summary} Goal links, linked pages and some contributions may be
                missing, so work can look less fragile than it is, and changes since your last scan
                aren’t shown. Scan again in a few minutes.
              </Text>
              <Details text={results.health.why} />
            </Stack>
          </SectionMessage>
        )}
        {results?.health?.note && !results.health.degraded && (
          <Text size="small" color="color.text.subtle">
            {results.health.note}
          </Text>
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
            <Stack space="space.100">
              <Text>
                Atlassian’s Teamwork Graph was temporarily unavailable, so that scan was incomplete.
                You’re seeing your last complete scan, from {results.report?.referenceDate}. Scan
                again in a few minutes to refresh it.
              </Text>
              <Details text={results.degradedRun.health.why} />
            </Stack>
          </SectionMessage>
        )}
        {results?.staleSince && (
          <SectionMessage appearance="warning" title={`Out of date since ${results.staleSince}`}>
            These scores come from a scan more than a week old. Rescan to refresh them.
          </SectionMessage>
        )}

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
        {shownUnit && (
          <ModalDialog onClose={close} width="x-large" label={title}>
            <ModalBody>
              <ItemPanel
                key={shownUnit}
                unitId={shownUnit}
                onClose={close}
                focusBrief={briefFocus}
              />
            </ModalBody>
          </ModalDialog>
        )}
      </ModalTransition>
    </Box>
  );
}

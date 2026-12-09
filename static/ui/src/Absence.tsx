// The absence simulator (Step 4, Part B): pick people and dates, see what stalls on the last
// good scan, and ask each stalled item's backup. Read-only except "Ask to be backup".
import Button from '@atlaskit/button/new';
import { DatePicker } from '@atlaskit/datetime-picker';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Spinner from '@atlaskit/spinner';
import { makeInvoke } from '@forge/bridge';
import { useEffect, useState } from 'react';
import type { AbsenceRequest, AbsenceView, Defs } from '../../../src/app/contract';
import { AskSomeoneElse } from './AskSomeoneElse';
import { ErrorNote } from './ErrorNote';
import Tooltip from '@atlaskit/tooltip';
import { WRITES_OFF } from './Understudies';

const invoke = makeInvoke<Defs>();

const card = xcss({
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

const CONSENT = {
  requested: 'inprogress',
  pledged: 'success',
  trained: 'success',
  declined: 'removed',
  expired: 'default',
} as const;

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

type Stalled = AbsenceView['stalled'][number];

function StalledCard({
  s,
  docs,
  sample,
  onAsk,
  busy,
  absence,
  onAskedElse,
}: {
  s: Stalled;
  /** Pages folded under this item ("+ linked doc"), as in the ranked list. */
  docs: Stalled[];
  sample: boolean;
  onAsk: (s: Stalled) => void;
  busy: boolean;
  /** The absence, so "Ask someone else" never offers the people out. */
  absence: AbsenceRequest;
  onAskedElse: (name: string, s: Stalled) => Promise<void>;
}) {
  const u = s.understudy;
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text weight="bold">
            {s.key ? `${s.key} · ` : ''}
            {s.title}
          </Text>
          <Tooltip content={`Fragility score F ${s.F.toFixed(2)}`}>
            <Lozenge appearance={s.label === 'high' ? 'removed' : 'moved'}>{s.label}</Lozenge>
          </Tooltip>
          {s.kind === 'page' && <Lozenge>page</Lozenge>}
          {s.dueInWindow.map((d) => (
            <Lozenge key={d.id} appearance="removed" isBold>
              {d.key ?? d.title} due {day(d.due)}
            </Lozenge>
          ))}
        </Inline>
        <Text size="small" color="color.text.subtle">
          Known only by {s.knowers.join(' and ')}
          {s.goals.length ? ' · goal-linked' : ''}
        </Text>
        {docs.map((d) => (
          <Inline key={d.id} space="space.100" alignBlock="center" shouldWrap>
            <Text size="small">+ linked doc: {d.title}</Text>
            <Tooltip content={`Fragility score F ${d.F.toFixed(2)}`}>
              <Lozenge appearance={d.label === 'high' ? 'removed' : 'moved'}>{d.label}</Lozenge>
            </Tooltip>
            <Text size="small" color="color.text.subtle">
              known only by {d.knowers.join(' and ')}
              {d.understudy && d.understudy.id !== s.understudy?.id
                ? ` · backup ${d.understudy.name}`
                : ''}
            </Text>
          </Inline>
        ))}
        {u ? (
          <Inline space="space.150" alignBlock="center" spread="space-between" shouldWrap>
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Text>
                  Backup: <Text weight="bold">{u.name}</Text>
                </Text>
                {s.crossTeam && <Lozenge appearance="new">another team</Lozenge>}
                {u.consent && <Lozenge appearance={CONSENT[u.consent]}>{u.consent}</Lozenge>}
              </Inline>
              <Text size="small" color="color.text.subtle">
                {u.reason}
              </Text>
            </Stack>
            {sample && (
              <Tooltip content={WRITES_OFF}>
                <Button isDisabled>Ask to be backup</Button>
              </Tooltip>
            )}
            {!sample && !u.consent && (
              <Button isDisabled={busy} onClick={() => onAsk(s)}>
                Ask to be backup
              </Button>
            )}
          </Inline>
        ) : (
          <Text color="color.text.warning">{s.noSafeBackup ?? 'No safe backup.'}</Text>
        )}
        {!sample && (
          <AskSomeoneElse
            unitId={s.id}
            absence={absence}
            disabled={busy}
            onAsked={(name) => onAskedElse(name, s)}
          />
        )}
      </Stack>
    </Box>
  );
}

export function AbsenceSimulator() {
  const [view, setView] = useState<AbsenceView | null>(null);
  const [people, setPeople] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [asked, setAsked] = useState<string | null>(null);

  const show = (v: AbsenceView) => {
    setView(v);
    setPeople(v.out.map((p) => p.id));
    setFrom(v.from);
    setTo(v.to);
  };

  // Defaults come from the backend: the critical bus factor's group, 15–31 Dec while ahead.
  useEffect(() => {
    invoke('simulateAbsence', {}).then(show, (e: unknown) => setError(e));
  }, []);

  const simulate = async () => {
    setBusy(true);
    setError(null);
    setAsked(null);
    try {
      show(await invoke('simulateAbsence', { people, from, to }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const ask = async (s: Stalled) => {
    if (!s.understudy) return;
    setBusy(true);
    setError(null);
    try {
      await invoke('askBackup', {
        unitId: s.id,
        personId: s.understudy.id,
        absence: { people, from, to },
      });
      setAsked(`Asked ${s.understudy.name} to back up ${s.title}.`);
      show(await invoke('simulateAbsence', { people, from, to }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (!view && !error) return <Spinner label="Loading the simulator" />;
  const options = (view?.members ?? []).map((m) => ({ label: m.name, value: m.id }));

  return (
    <Stack space="space.250">
      <Stack space="space.100">
        <Heading size="medium">Absence simulator</Heading>
        <Text color="color.text.subtle">
          Who is out, and when? Work stalls when everyone who knows it is out. Computed from your
          last good scan; nothing is rescored.
        </Text>
      </Stack>
      <Inline space="space.200" alignBlock="end" shouldWrap>
        <Box xcss={xcss({ minWidth: '280px' })}>
          <Stack space="space.050">
            <Text weight="medium">People out</Text>
            <Select
              inputId="absence-people"
              aria-label="People out"
              isMulti
              options={options}
              value={options.filter((o) => people.includes(o.value))}
              onChange={(v) => setPeople(v.map((o) => o.value))}
            />
          </Stack>
        </Box>
        <Stack space="space.050">
          <Text weight="medium">From</Text>
          <DatePicker label="From" value={from} onChange={setFrom} />
        </Stack>
        <Stack space="space.050">
          <Text weight="medium">To</Text>
          <DatePicker label="To" value={to} minDate={from} onChange={setTo} />
        </Stack>
        <Button
          appearance="primary"
          isDisabled={busy || !people.length || !from || !to}
          onClick={() => void simulate()}
        >
          Simulate
        </Button>
      </Inline>

      {error !== null && <ErrorNote error={error} />}
      {asked && <SectionMessage appearance="success">{asked}</SectionMessage>}
      {view?.sample && (
        <SectionMessage appearance="discovery" title="Sample team: Northwind Payments">
          Priya is out {day(view.from)}–{day(view.to)}: see what stalls and who could cover. Change
          the people or dates to try your own scenario. {WRITES_OFF}
        </SectionMessage>
      )}
      {view?.scan.degradedRun && (
        <SectionMessage appearance="warning">
          A later scan was degraded and is not used: this is your last good scan, scored{' '}
          {view.scan.scoredOn}.
        </SectionMessage>
      )}

      {view && (
        <>
          <Heading size="small">{view.headline}</Heading>
          {view.goalsAtRisk.length > 0 && (
            <SectionMessage appearance="warning" title="Goals at risk">
              <Stack space="space.050">
                {view.goalsAtRisk.map((g) => (
                  <Text key={g.id}>
                    {g.name}: {g.units.join(', ')}
                  </Text>
                ))}
              </Stack>
            </SectionMessage>
          )}
          <Stack space="space.150">
            {view.stalled
              .filter((s) => !s.foldedInto)
              .map((s) => (
                <StalledCard
                  key={s.id}
                  s={s}
                  docs={view.stalled.filter((d) => d.foldedInto === s.id)}
                  sample={view.sample}
                  busy={busy}
                  onAsk={ask}
                  absence={{ people, from, to }}
                  onAskedElse={async (name, x) => {
                    setAsked(`Asked ${name} to back up ${x.title}.`);
                    show(await invoke('simulateAbsence', { people, from, to }));
                  }}
                />
              ))}
          </Stack>
          <Text size="small" color="color.text.subtle">
            Scored {view.scan.scoredOn} · {view.scan.sources}
          </Text>
        </>
      )}
    </Stack>
  );
}

// Handover plans for this space, with the backup's progress (D10). Read-only list.
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import { Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import { makeInvoke } from '@forge/bridge';
import { useEffect, useState } from 'react';
import type { Defs, PlanListing } from '../../../src/app/contract';
import { JiraStatus } from './JiraStatus';
import { ErrorNote } from './ErrorNote';

const invoke = makeInvoke<Defs>();

const STATUS = {
  'waiting for the backup': 'default',
  'in progress': 'inprogress',
  done: 'success',
  'backup stepped back': 'removed',
} as const;

const head = {
  cells: [
    { key: 'item', content: 'Item' },
    { key: 'backup', content: 'Backup' },
    { key: 'status', content: 'Status' },
    { key: 'steps', content: 'Steps' },
    { key: 'jira', content: 'In Jira' },
    { key: 'created', content: 'Created' },
  ],
};

export function Plans() {
  const [plans, setPlans] = useState<PlanListing[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = () =>
    invoke('listPlans').then(setPlans, (e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => {
    void load();
  }, []);

  const retry = async (planId: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await invoke('retryJira', { planId });
      if (r.status === 'error') setError(r.error);
      else setNote(r.status === 'already done' ? r.note : null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.200">
      <Heading size="medium">Handover plans</Heading>
      {error !== null && <ErrorNote error={error} />}
      {note && <SectionMessage appearance="information">{note}</SectionMessage>}
      <DynamicTable
        caption="Plans in this space, newest first"
        head={head}
        isLoading={!plans && !error}
        rows={(plans ?? []).map((p) => ({
          key: p.id,
          cells: [
            { key: 'item', content: p.issueKey },
            { key: 'backup', content: p.backupName },
            {
              key: 'status',
              content: <Lozenge appearance={STATUS[p.status]}>{p.status}</Lozenge>,
            },
            { key: 'steps', content: `${p.steps.length} steps` },
            {
              key: 'jira',
              content: <JiraStatus plan={p} busy={busy} onRetry={() => void retry(p.id)} />,
            },
            { key: 'created', content: p.createdAt.slice(0, 10) },
          ],
        }))}
        emptyView={<Text>No handover plans yet. Create one from an item’s understudies.</Text>}
      />
    </Stack>
  );
}

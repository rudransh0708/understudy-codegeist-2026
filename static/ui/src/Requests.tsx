// "Backup requests for you": the candidate answers their own requests, as themselves (D10).
// Nobody else can see or answer them: the resolver uses the signed-in user's accountId.
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import { makeInvoke } from '@forge/bridge';
import { useCallback, useEffect, useState } from 'react';
import type { ConsentRecord, ConsentState, Defs } from '../../../src/app/contract';

const invoke = makeInvoke<Defs>();

const card = xcss({
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border.discovery',
});

const STATE = {
  requested: 'inprogress',
  pledged: 'success',
  trained: 'success',
  declined: 'removed',
  expired: 'default',
} as const;

export function BackupRequests({
  onAnswered,
  showEmpty = false,
}: {
  onAnswered: () => void;
  /** On its own tab: say so when there is nothing to answer. */
  showEmpty?: boolean;
}) {
  const [requests, setRequests] = useState<ConsentRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => setRequests(await invoke('myRequests')), []);
  useEffect(() => {
    invoke('myRequests').then(setRequests, (e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    );
  }, []);

  const answer = (r: ConsentRecord, to: ConsentState) => async () => {
    setBusy(true);
    setError(null);
    try {
      await invoke('answerRequest', { projectId: r.projectId, unitId: r.unitId, answer: to });
      await load();
      onAnswered();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // Only what still needs an answer: open requests, and pledges until the plan is done.
  const shown = (requests ?? []).filter((r) => r.state === 'requested' || r.state === 'pledged');
  if (!shown.length && !error)
    return showEmpty && requests ? <Text>No backup requests for you right now.</Text> : null;

  return (
    <Box xcss={card}>
      <Stack space="space.150">
        <Heading size="small">Backup requests for you</Heading>
        {error && <SectionMessage appearance="error">{error}</SectionMessage>}
        {shown.map((r) => (
          <Inline
            key={r.projectId + r.unitId}
            space="space.150"
            spread="space-between"
            alignBlock="center"
          >
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Text weight="bold">
                  {r.itemKey ? `${r.itemKey} · ` : ''}
                  {r.itemTitle}
                </Text>
                <Lozenge appearance={STATE[r.state]}>{r.state}</Lozenge>
                {r.newToWork && <Lozenge appearance="new">new to this work</Lozenge>}
              </Inline>
              <Text size="small" color="color.text.subtle">
                {r.projectKey} · asked {r.requestedAt.slice(0, 10)}
                {r.state === 'requested' ? ' · expires 14 days after asking' : ''}
                {r.newToWork
                  ? ' · You haven’t worked on this yet: the plan starts with orientation (the brief, the linked docs, then shadowing).'
                  : ''}
              </Text>
            </Stack>
            <Inline space="space.100">
              {r.state === 'requested' && (
                <>
                  <Button
                    appearance="primary"
                    isDisabled={busy}
                    onClick={() => void answer(r, 'pledged')()}
                  >
                    Accept
                  </Button>
                  <Button isDisabled={busy} onClick={() => void answer(r, 'declined')()}>
                    Decline
                  </Button>
                </>
              )}
              {r.state === 'pledged' && (
                <>
                  <Button isDisabled={busy} onClick={() => void answer(r, 'trained')()}>
                    Mark plan done
                  </Button>
                  <Button
                    appearance="subtle"
                    isDisabled={busy}
                    onClick={() => void answer(r, 'declined')()}
                  >
                    Step back
                  </Button>
                </>
              )}
            </Inline>
          </Inline>
        ))}
        <Text size="small" color="color.text.subtle">
          Accepting adds you as a backup on the next scan and lowers the item’s fragility. Declining
          is fine: you won’t be suggested for it again for 30 days.
        </Text>
      </Stack>
    </Box>
  );
}

// "Ask someone else" (Step 4 Part G): pick anyone in the team (or a team sharing its spaces)
// that PICK didn't suggest, e.g. a new hire with no graph history. The person is evaluated
// honestly first (new to this work, workload, the plan they would get); over capacity needs a
// second confirm. Consent works as for any suggestion: only they can accept or decline.
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import Modal, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import Select from '@atlaskit/select';
import Spinner from '@atlaskit/spinner';
import { makeInvoke } from '@forge/bridge';
import { useState } from 'react';
import type { AbsenceRequest, Candidate, Defs } from '../../../src/app/contract';

const invoke = makeInvoke<Defs>();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const picker = xcss({ minWidth: '200px', maxWidth: '320px' });

export function AskSomeoneElse({
  unitId,
  absence,
  onAsked,
  disabled,
}: {
  unitId: string;
  /** From the simulator: the people out are never offered. */
  absence?: AbsenceRequest;
  onAsked: (name: string) => void | Promise<void>;
  disabled?: boolean;
}) {
  const [options, setOptions] = useState<{ label: string; value: string }[] | null>(null);
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOver, setConfirmOver] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const open = () =>
    void run(async () => {
      const people = await invoke('backupOptions', { unitId, absence });
      setOptions(people.map((p) => ({ label: p.name, value: p.id })));
    });

  const choose = (personId: string) =>
    void run(async () => setPicked(await invoke('evaluateBackup', { unitId, personId, absence })));

  const ask = (acceptOverCapacity: boolean) =>
    void run(async () => {
      if (!picked) return;
      await invoke('askBackup', {
        unitId,
        personId: picked.id,
        absence,
        manual: { acceptOverCapacity },
      });
      const name = picked.name;
      setPicked(null);
      setOptions(null);
      setConfirmOver(false);
      await onAsked(name);
    });

  if (!options)
    return (
      <Box>
        <Button spacing="compact" isDisabled={disabled || busy} onClick={open}>
          Ask someone else
        </Button>
        {error && <SectionMessage appearance="error">{error}</SectionMessage>}
      </Box>
    );

  const over = picked?.status === 'over capacity';
  return (
    <Stack space="space.100">
      <Box xcss={picker}>
        <Select
          inputId={`ask-else-${unitId}`}
          aria-label="Ask someone else"
          placeholder="Choose a person"
          options={options}
          onChange={(o) => o && choose(o.value)}
        />
      </Box>
      {busy && <Spinner size="small" label="Checking" />}
      {error && <SectionMessage appearance="error">{error}</SectionMessage>}
      {picked && (
        <Stack space="space.075">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text weight="bold">{picked.name}</Text>
            {picked.newToWork && <Lozenge appearance="new">new to this work</Lozenge>}
            {over && <Lozenge appearance="moved">over capacity: {picked.open} open items</Lozenge>}
            {picked.consent && <Lozenge>{picked.consent}</Lozenge>}
          </Inline>
          <Text size="small" color="color.text.subtle">
            {picked.reason}
          </Text>
          <Text size="small" weight="medium">
            Their learn-by-doing plan ({picked.plan.length} steps)
          </Text>
          {picked.plan.map((s, i) => (
            <Text key={s} size="small">
              {i + 1}. {s}
            </Text>
          ))}
          {picked.status === 'declined' ? (
            <Text color="color.text.warning">Declined in the last 30 days for this item.</Text>
          ) : (
            <Inline space="space.100">
              <Button
                appearance={over ? 'warning' : 'primary'}
                isDisabled={busy || Boolean(picked.consent && picked.consent !== 'expired')}
                onClick={() => (over ? setConfirmOver(true) : ask(false))}
              >
                Ask {picked.name} to be backup
              </Button>
              <Button appearance="subtle" onClick={() => (setPicked(null), setOptions(null))}>
                Cancel
              </Button>
            </Inline>
          )}
        </Stack>
      )}
      <ModalTransition>
        {confirmOver && picked && (
          <Modal onClose={() => setConfirmOver(false)} width="small">
            <ModalHeader hasCloseButton>
              <ModalTitle appearance="warning">Ask someone over capacity?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Text>
                {picked.name} is over capacity: {picked.open} open items. Backing up this work adds
                to that. Ask anyway?
              </Text>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setConfirmOver(false)}>
                Cancel
              </Button>
              <Button appearance="warning" isDisabled={busy} onClick={() => ask(true)}>
                Ask anyway
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
}

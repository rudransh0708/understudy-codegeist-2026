// A plan's Jira item (Step 4): a link once written, "Not in Jira yet · Create in Jira" for a plan
// saved before the Jira write, or "Jira write failed · Retry". Every Jira write is confirmed
// first, like "Create handover plan". The backend links the open handover for the same item
// and backup if there is one, so a confirmed write never makes a second Jira item.
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import Modal, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import { router } from '@forge/bridge';
import { useState } from 'react';
import type { Plan } from '../../../src/app/contract';

const WHAT = { task: 'child task', subtask: 'sub-task', comment: 'comment' } as const;

export function JiraStatus({
  plan,
  onRetry,
  busy,
}: {
  plan: Plan;
  /** Runs only after the user confirms. */
  onRetry?: () => void;
  busy?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const j = plan.jira;
  if (j?.state === 'created' && j.issueKey) {
    const kind = j.kind;
    return (
      // Relative URLs open without a prompt (router docs):
      // https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/router/
      <Button
        spacing="compact"
        appearance="subtle"
        onClick={() =>
          void router.open(
            kind === 'comment' && j.commentId
              ? `/browse/${j.issueKey}?focusedCommentId=${encodeURIComponent(j.commentId)}`
              : `/browse/${j.issueKey}`,
          )
        }
      >
        {kind === 'comment' ? `Comment on ${j.issueKey}` : `${j.issueKey}`} ·{' '}
        {kind ? WHAT[kind] : 'Jira'}
      </Button>
    );
  }
  const failed = j?.state === 'failed';
  return (
    <>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={failed ? 'removed' : 'default'}>
          {failed ? 'Jira write failed' : 'Not in Jira yet'}
        </Lozenge>
        {onRetry && (
          <Button spacing="compact" isDisabled={busy} onClick={() => setConfirming(true)}>
            {failed ? 'Retry' : 'Create in Jira'}
          </Button>
        )}
      </Inline>
      <ModalTransition>
        {confirming && onRetry && (
          <Modal onClose={() => setConfirming(false)} width="small">
            <ModalHeader hasCloseButton>
              <ModalTitle>Add this plan to Jira?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.100">
                <Text>
                  Writes one Jira item, as you, for {plan.backupName}’s handover of {plan.issueKey}:
                  a child task of an epic, a sub-task of a story or task, or a comment where neither
                  exists. It carries the steps and the brief.
                </Text>
                <Text color="color.text.subtle">
                  If an open Understudy handover for {plan.issueKey} and {plan.backupName} is
                  already in Jira, it is linked instead: never a second one.
                  {failed && j?.error ? ` Last attempt: ${j.error}` : ''}
                </Text>
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                appearance="primary"
                isDisabled={busy}
                onClick={() => {
                  setConfirming(false);
                  onRetry();
                }}
              >
                Add to Jira
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </>
  );
}

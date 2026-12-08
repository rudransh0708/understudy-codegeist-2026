// The Jira issue context panel (Part C): the same item view as the project page, for the open
// issue, from the viewer's last good scan. Unscanned: says so, with "Scan this space".
import Button from '@atlaskit/button/new';
import ProgressBar from '@atlaskit/progress-bar';
import { Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import { makeInvoke } from '@forge/bridge';
import { useCallback, useEffect, useState } from 'react';
import type { Defs, IssueItem, Progress } from '../../../src/app/contract';
import { ItemPanel } from './Understudies';

const invoke = makeInvoke<Defs>();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function IssuePanel() {
  const [item, setItem] = useState<IssueItem | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setItem(await invoke('getIssueItem')), []);
  useEffect(() => {
    invoke('getIssueItem').then(setItem, (e: unknown) => setError(message(e)));
  }, []);

  // The same scan as the project page: phase 1, then one resolver call per batch (D1).
  const scan = async () => {
    setError(null);
    try {
      let p = await invoke('startScan');
      setProgress(p);
      while (p.status === 'details') {
        p = await invoke('scanBatch');
        setProgress(p);
      }
      if (p.status === 'failed') setError(p.error ?? 'The scan failed');
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setProgress(null);
    }
  };

  if (error) return <SectionMessage appearance="error">{error}</SectionMessage>;
  if (!item) return <Spinner label="Loading Understudy" />;
  if (item.status === 'scanned') return <ItemPanel unitId={item.view.item.id} />;
  return (
    <Stack space="space.150">
      <Text>{item.message}</Text>
      {progress ? (
        <Stack space="space.050">
          <ProgressBar
            ariaLabel="Scan progress"
            value={progress.total ? progress.done / progress.total : 0}
            isIndeterminate={progress.done === 0}
          />
          <Text size="small" color="color.text.subtle">
            {progress.done} of {progress.total} items
          </Text>
        </Stack>
      ) : (
        <Button appearance="primary" onClick={() => void scan()}>
          Scan this space
        </Button>
      )}
    </Stack>
  );
}

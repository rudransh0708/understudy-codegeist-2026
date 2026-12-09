// The Confluence byline popup (Part C): who knows this page, the work it documents, and a link
// to that Jira item. Read-only.
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import Tooltip from '@atlaskit/tooltip';
import { Box, Stack, Text } from '@atlaskit/primitives';
import Spinner from '@atlaskit/spinner';
import { makeInvoke, router } from '@forge/bridge';
import { useEffect, useState } from 'react';
import type { Defs, PageBadge } from '../../../src/app/contract';
import { ErrorNote } from './ErrorNote';

const invoke = makeInvoke<Defs>();

export function Byline() {
  const [badge, setBadge] = useState<PageBadge | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    invoke('getPageBadge').then(setBadge, (e: unknown) => setError(e));
  }, []);

  if (error !== null) return <ErrorNote error={error} />;
  if (!badge) return <Spinner label="Loading Understudy" />;
  if (!badge.known)
    return (
      <Box padding="space.200">
        <Text>
          This page is not in your Understudy scans. Scan the Jira space whose work it documents.
        </Text>
      </Box>
    );
  const { page, item, backup } = badge;
  return (
    <Box padding="space.200">
      <Stack space="space.150">
        <Text weight="bold">{badge.line}</Text>
        {page && (
          <Tooltip content={`Fragility score F ${page.F.toFixed(2)}`}>
            <Lozenge appearance={page.label === 'high' ? 'removed' : 'moved'}>
              {page.label} fragility
            </Lozenge>
          </Tooltip>
        )}
        <Text>
          {backup
            ? `Suggested backup: ${backup.name}${backup.consent ? ` (${backup.consent})` : ''}.`
            : 'No suggested backup yet.'}
        </Text>
        {item && (
          // A relative URL: no external-link prompt (router docs).
          // https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/router/
          <Button appearance="primary" onClick={() => void router.navigate(`/browse/${item.key}`)}>
            Open {item.key} in Jira
          </Button>
        )}
        <Text size="small" color="color.text.subtle">
          From your scan scored {badge.scoredOn}. Understudy scores work, never people.
        </Text>
      </Stack>
    </Box>
  );
}

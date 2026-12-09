// Every error on every screen: what happened in plain words, what to do, and the raw text only
// behind "Details" (Step 5 A.2). The mapping is shared with Rovo and MCP (src/app/errors.ts).
import Button from '@atlaskit/button/new';
import { Box, Stack, Text } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import { useState } from 'react';
import { plainError } from '../../../src/app/errors';

export function ErrorNote({
  error,
  title = 'Something didn’t work',
}: {
  error: unknown;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const { summary, details } = plainError(error);
  return (
    <SectionMessage appearance="warning" title={title}>
      <Stack space="space.100">
        <Text>{summary}</Text>
        {details && (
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
                {details}
              </Text>
            )}
          </Box>
        )}
      </Stack>
    </SectionMessage>
  );
}

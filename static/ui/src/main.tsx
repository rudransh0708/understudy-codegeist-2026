// Understudy, Custom UI (D6), themed with view.theme.enable(). One resource serves every module;
// the module type from the extension context picks the screen.
// https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/#theme
// https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/#getcontext
import '@atlaskit/css-reset';
import { Text } from '@atlaskit/primitives';
import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FragileWork } from './FragileWork';

// The issue context panel and the Confluence byline arrive in Step 4 Part C.
const PLACEHOLDER = new Set(['jira:issueContext', 'confluence:contentBylineItem']);

void Promise.all([view.theme.enable(), view.getContext()]).then(([, ctx]) => {
  const root = document.getElementById('root');
  const type = (ctx.extension as { type?: string } | undefined)?.type ?? '';
  if (root)
    createRoot(root).render(
      <StrictMode>
        {PLACEHOLDER.has(type) ? (
          <Text>Understudy: this view is coming soon.</Text>
        ) : (
          <FragileWork />
        )}
      </StrictMode>,
    );
});

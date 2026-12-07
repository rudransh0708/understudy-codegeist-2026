// Understudy, Custom UI inside the one jira:projectPage (D6), themed with view.theme.enable().
// https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/#theme
import '@atlaskit/css-reset';
import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FragileWork } from './FragileWork';

void view.theme.enable().finally(() => {
  const root = document.getElementById('root');
  if (root)
    createRoot(root).render(
      <StrictMode>
        <FragileWork />
      </StrictMode>,
    );
});

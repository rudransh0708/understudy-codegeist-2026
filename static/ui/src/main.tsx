// Understudy, Custom UI (D6), themed with view.theme.enable(). One resource serves every module;
// the module type from the extension context picks the screen.
// https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/#theme
// https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/#getcontext
import '@atlaskit/css-reset';
import { view } from '@forge/bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Byline } from './Byline';
import { IssuePanel } from './IssuePanel';

// One resource, three modules: the module type picks the screen.
const SCREENS: Record<string, () => JSX.Element> = {
  'jira:issueContext': IssuePanel,
  'confluence:contentBylineItem': Byline,
};

void Promise.all([view.theme.enable(), view.getContext()]).then(([, ctx]) => {
  const root = document.getElementById('root');
  const type = (ctx.extension as { type?: string } | undefined)?.type ?? '';
  if (root)
    createRoot(root).render(
      <StrictMode>
        {(() => {
          const Screen = SCREENS[type] ?? App;
          return <Screen />;
        })()}
      </StrictMode>,
    );
});

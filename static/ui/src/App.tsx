// The Understudy project page: one jira:projectPage (forge lint allows one per app), so the
// screens are tabs. Fragile work (FIND) · Absence simulator · Requests for me · Plans (DRAFT).
import { Box } from '@atlaskit/primitives';
import type { ReactNode } from 'react';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import { AbsenceSimulator } from './Absence';
import { FragileWork } from './FragileWork';
import { Plans } from './Plans';
import { BackupRequests } from './Requests';

const panel = (children: ReactNode) => (
  <TabPanel>
    <Box paddingBlock="space.200">{children}</Box>
  </TabPanel>
);

export function App() {
  return (
    <Box padding="space.300">
      {/* shouldUnmountTabPanelOnChange: each tab reloads its data when opened. */}
      <Tabs id="understudy" shouldUnmountTabPanelOnChange>
        <TabList>
          <Tab>Fragile work</Tab>
          <Tab>Absence simulator</Tab>
          <Tab>Requests for me</Tab>
          <Tab>Plans</Tab>
        </TabList>
        {panel(<FragileWork />)}
        {panel(<AbsenceSimulator />)}
        {panel(<BackupRequests onAnswered={() => undefined} showEmpty />)}
        {panel(<Plans />)}
      </Tabs>
    </Box>
  );
}

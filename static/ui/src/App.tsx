// The Understudy project page: one jira:projectPage (forge lint allows one per app), so the
// screens are tabs, each with its count. A welcome strip says what the app does in three steps
// (FIND → PICK → DRAFT); it can be dismissed and reopened with "How it works". Nothing is more
// than two clicks away: a tab, then an item.
import Badge from '@atlaskit/badge';
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import { makeInvoke } from '@forge/bridge';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Defs, Results } from '../../../src/app/contract';
import { AbsenceSimulator } from './Absence';
import { FragileWork, type Focus } from './FragileWork';
import { Plans } from './Plans';
import { BackupRequests } from './Requests';

const invoke = makeInvoke<Defs>();

const panel = (children: ReactNode) => (
  <TabPanel>
    <Box paddingBlock="space.200">{children}</Box>
  </TabPanel>
);

const strip = xcss({
  padding: 'space.200',
  borderRadius: 'radius.large',
  backgroundColor: 'color.background.discovery',
});
const step = xcss({ flex: '1 1 12rem' });

/** Remembered in this browser only: no telemetry, nothing sent anywhere. */
const WELCOME_KEY = 'understudy.welcome.dismissed';
const remembered = () => {
  try {
    return window.localStorage.getItem(WELCOME_KEY) === '1';
  } catch {
    return false;
  }
};
const remember = (dismissed: boolean) => {
  try {
    if (dismissed) window.localStorage.setItem(WELCOME_KEY, '1');
    else window.localStorage.removeItem(WELCOME_KEY);
  } catch {
    // Storage can be blocked in the iframe: the strip just shows again next time.
  }
};

const STEPS: { verb: string; step: Focus['step']; link: string; text: string }[] = [
  {
    verb: '1. Find',
    step: 'find',
    link: 'Show the most fragile item',
    text: 'Fragile work: the items only one person really knows, ranked by how much they matter.',
  },
  {
    verb: '2. Pick',
    step: 'pick',
    link: 'See its backup',
    text: 'A backup for each, from who already works nearby in the Teamwork Graph. They say yes or no.',
  },
  {
    verb: '3. Draft',
    step: 'draft',
    link: 'Read its handover brief',
    text: 'A handover with the decisions made and why, each citing its source. A lead approves one Jira task.',
  },
];

function Welcome({ onClose, onStep }: { onClose: () => void; onStep: (s: Focus['step']) => void }) {
  return (
    <Box xcss={strip} role="region" aria-label="How Understudy works">
      <Stack space="space.150">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="small">If someone’s out tomorrow, who else knows their stuff?</Heading>
          <Button appearance="subtle" spacing="compact" onClick={onClose}>
            Got it
          </Button>
        </Inline>
        <Inline space="space.200" shouldWrap>
          {STEPS.map((s) => (
            <Box key={s.verb} xcss={step}>
              <Stack space="space.050">
                <Text weight="bold">{s.verb}</Text>
                <Text>{s.text}</Text>
                <Box>
                  <Button appearance="subtle" spacing="compact" onClick={() => onStep(s.step)}>
                    {s.link} →
                  </Button>
                </Box>
              </Stack>
            </Box>
          ))}
        </Inline>
      </Stack>
    </Box>
  );
}

const label = (name: string, n: number | null) => (
  <Inline space="space.075" alignBlock="center">
    <span>{name}</span>
    {n !== null && n > 0 && <Badge>{n}</Badge>}
  </Inline>
);

export function App() {
  const [welcome, setWelcome] = useState(() => !remembered());
  const [fragile, setFragile] = useState<number | null>(null);
  const [requests, setRequests] = useState<number | null>(null);
  const [plans, setPlans] = useState<number | null>(null);
  const [tab, setTab] = useState(0);
  const [focus, setFocus] = useState<Focus | null>(null);
  const showStep = (step: Focus['step']) => {
    setTab(0);
    setFocus((f) => ({ step, n: (f?.n ?? 0) + 1 }));
  };

  // Counts for the tab labels; a failed count just shows no badge.
  useEffect(() => {
    invoke('myRequests').then(
      (r) => setRequests(r.filter((x) => x.state === 'requested').length),
      () => undefined,
    );
    invoke('listPlans').then(
      (p) => setPlans(p.length),
      () => undefined,
    );
  }, []);
  const onResults = useCallback((r: Results) => {
    setFragile(r.report?.ranked.filter((s) => s.label !== 'low').length ?? 0);
  }, []);

  return (
    <Box padding="space.300">
      <Stack space="space.200">
        {welcome ? (
          <Welcome
            onStep={showStep}
            onClose={() => {
              remember(true);
              setWelcome(false);
            }}
          />
        ) : (
          <Box>
            <Button
              appearance="subtle"
              spacing="compact"
              onClick={() => {
                remember(false);
                setWelcome(true);
              }}
            >
              How it works
            </Button>
          </Box>
        )}
        {/* shouldUnmountTabPanelOnChange: each tab reloads its data when opened. */}
        <Tabs
          id="understudy"
          shouldUnmountTabPanelOnChange
          selected={tab}
          onChange={(i) => {
            setTab(i);
            setFocus(null);
          }}
        >
          <TabList>
            <Tab>{label('Fragile work', fragile)}</Tab>
            <Tab>Absence simulator</Tab>
            <Tab>{label('Requests for me', requests)}</Tab>
            <Tab>{label('Plans', plans)}</Tab>
          </TabList>
          {panel(<FragileWork onResults={onResults} focus={focus} />)}
          {panel(<AbsenceSimulator />)}
          {panel(<BackupRequests onAnswered={() => undefined} showEmpty />)}
          {panel(<Plans />)}
        </Tabs>
      </Stack>
    </Box>
  );
}

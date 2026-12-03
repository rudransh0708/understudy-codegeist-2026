// S5: Custom UI + Atlaskit spike. Checks that an ADS Textfield keeps every keystroke (the UI Kit
// one dropped some in Step 1A), measures the bridge round trip, and renders a DynamicTable fed
// by a resolver through @forge/bridge.
import '@atlaskit/css-reset';
import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import { token } from '@atlaskit/tokens';
import { makeInvoke, view } from '@forge/bridge';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Defs } from '../../../src/spike/contract';

const invoke = makeInvoke<Defs>();

function App() {
  const [text, setText] = useState('');
  const [changes, setChanges] = useState(0);
  const [rows, setRows] = useState<{ space: string; workItems: number }[] | null>(null);
  const [trips, setTrips] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = performance.now();
    void invoke('cuiTable').then((r) => {
      setRows(r.rows);
      setTrips((p) => [...p, Math.round(performance.now() - t)]);
    });
  }, []);

  const roundTrips = async () => {
    setBusy(true);
    const out: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      await invoke('cuiPing');
      out.push(Math.round(performance.now() - t));
    }
    setTrips((p) => [...p, ...out]);
    setBusy(false);
  };

  const sorted = [...trips].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : undefined;

  return (
    <div style={{ padding: token('space.300'), display: 'grid', gap: token('space.200') }}>
      <Heading size="large">Understudy (Custom UI spike)</Heading>
      <SectionMessage title="S5 test">
        Type 40 characters quickly. "Characters" must equal what you typed.
      </SectionMessage>
      <Textfield
        aria-label="Keystroke test"
        placeholder="Type 40 characters quickly"
        value={text}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setChanges((n) => n + 1);
        }}
      />
      <div style={{ color: token('color.text.subtle'), font: token('font.body') }}>
        {`Characters: ${text.length} · change events: ${changes}`}
      </div>
      <div>
        <Button appearance="primary" isLoading={busy} onClick={() => void roundTrips()}>
          Measure 5 bridge round trips
        </Button>
      </div>
      <div style={{ font: token('font.body') }}>
        {`Bridge round trips (ms): ${trips.join(', ') || '—'}${median !== undefined ? ` · median ${median}` : ''}`}
      </div>
      <DynamicTable
        caption="Northwind work items per space (from a resolver via invoke)"
        isLoading={rows === null}
        head={{
          cells: [
            { key: 'space', content: 'Space' },
            { key: 'n', content: 'Work items' },
          ],
        }}
        rows={(rows ?? []).map((r) => ({
          key: r.space,
          cells: [
            { key: 'space', content: r.space },
            { key: 'n', content: String(r.workItems) },
          ],
        }))}
      />
    </div>
  );
}

// Theme before first render, per https://developer.atlassian.com/platform/forge/design-tokens-and-theming/
void view.theme.enable().finally(() => {
  const root = document.getElementById('root');
  if (root)
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
});

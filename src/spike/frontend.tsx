import React, { useState } from 'react';
import ForgeReconciler, { Button, Stack, Text } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { Defs } from './contract';

const invoke = makeInvoke<Defs>();

const App = () => {
  const [reply, setReply] = useState('Not pinged yet.');

  const ping = async () => {
    const res = await invoke('ping');
    setReply(`Resolver OK at ${res.serverTime}`);
  };

  return (
    <Stack space="space.100">
      <Text>Forge skeleton for the Teamwork Graph spike.</Text>
      <Button onClick={ping}>Ping resolver</Button>
      <Text>{reply}</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

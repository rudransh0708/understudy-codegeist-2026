import { makeResolver } from '@forge/resolver';
import type { Defs } from './contract';

// https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/#type-safe-invocations
export const handler = makeResolver<Defs>({
  ping: () => ({ ok: true, serverTime: new Date().toISOString() }),
});

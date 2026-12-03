// Pure helpers shared by the Step 1C spike modules. Kept free of @forge/* imports so they are
// unit-tested. Every spike write must go to a key with the `spike:` prefix (Step 1C rule).

export const SPIKE_PREFIX = 'spike:';

/** Builds a KVS key and refuses anything outside the spike namespace. */
export function spikeKey(...parts: string[]): string {
  const key = `${SPIKE_PREFIX}${parts.join(':')}`;
  // KVS key rules: https://developer.atlassian.com/platform/forge/limits-kvs-ce/
  if (key.length > 500 || !/^[a-zA-Z0-9:._\s#-]+$/.test(key) || /^\s+$/.test(key))
    throw new Error(`invalid spike key: ${key}`);
  return key;
}

/** "ari:cloud:jira::site/<cloudId>" → "<cloudId>". */
export function cloudIdFromInstallContext(installContext: string | undefined): string | undefined {
  return /:site\/([0-9a-f-]+)$/i.exec(installContext ?? '')?.[1];
}

/** Outcome of one "can this context call X?" probe. Never carries tokens or response bodies. */
export interface Probe {
  ok: boolean;
  ms: number;
  status?: number;
  rows?: number;
  error?: string;
}

/**
 * What a lifecycle event looked like: top-level key names only (plus nested key names of
 * `app` and `permissions`), never values, so nothing secret can be stored.
 * Payloads: https://developer.atlassian.com/platform/forge/events-reference/life-cycle/
 */
export function describeLifecycle(
  event: Record<string, unknown>,
  context: Record<string, unknown>,
  at: string,
) {
  const keys = (v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort() : [];
  return {
    at,
    eventType: typeof event.eventType === 'string' ? event.eventType : null,
    eventKeys: keys(event),
    appKeys: keys(event.app),
    permissionKeys: keys(event.permissions),
    contextKeys: keys(context),
    hasInstaller: typeof event.installerAccountId === 'string',
    hasUpgrader: typeof event.upgraderAccountId === 'string',
    hasPrincipal: Boolean((context.principal as { accountId?: unknown } | undefined)?.accountId),
  };
}

export const elapsed = (start: number, now = Date.now) => Math.round(now() - start);

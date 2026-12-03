import { describe, expect, it } from 'vitest';
import { cloudIdFromInstallContext, describeLifecycle, spikeKey } from '../src/spike/spike-keys';

describe('spikeKey', () => {
  it('always prefixes spike:', () => {
    expect(spikeKey('async', 'result')).toBe('spike:async:result');
  });
  it('rejects characters KVS does not allow', () => {
    expect(() => spikeKey('bad/key')).toThrow(/invalid spike key/);
    expect(() => spikeKey('x'.repeat(600))).toThrow();
  });
});

describe('cloudIdFromInstallContext', () => {
  it('reads the site id from the install context ARI', () => {
    expect(cloudIdFromInstallContext('ari:cloud:jira::site/0b9e-12ab')).toBe('0b9e-12ab');
    expect(cloudIdFromInstallContext(undefined)).toBeUndefined();
    expect(cloudIdFromInstallContext('nonsense')).toBeUndefined();
  });
});

describe('describeLifecycle', () => {
  it('stores key names only, never values', () => {
    const secret = 'SECRET-VALUE-123';
    const d = describeLifecycle(
      {
        id: secret,
        eventType: 'avi:forge:upgraded:app',
        upgraderAccountId: secret,
        app: { id: secret, version: '4.0.0' },
        permissions: { scopes: [secret] },
        contextToken: secret,
      },
      { installContext: secret, principal: { accountId: secret } },
      '2026-12-04T10:00:00.000Z',
    );
    expect(JSON.stringify(d)).not.toContain(secret);
    expect(d).toMatchObject({
      eventType: 'avi:forge:upgraded:app',
      eventKeys: ['app', 'contextToken', 'eventType', 'id', 'permissions', 'upgraderAccountId'],
      appKeys: ['id', 'version'],
      permissionKeys: ['scopes'],
      contextKeys: ['installContext', 'principal'],
      hasUpgrader: true,
      hasInstaller: false,
      hasPrincipal: true,
    });
  });
});

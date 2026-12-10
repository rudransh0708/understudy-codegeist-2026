// D17: personal data reporting. Understudy stores Atlassian account ids (and display names, also
// inside sentences like "known only by Priya") for longer than 24 hours, so once a week it
// reports every stored account to Atlassian and acts on the answer:
//   closed  → erase every record that names the account;
//   updated → re-read the display name and rewrite it wherever it is stored.
// User privacy guide: https://developer.atlassian.com/cloud/jira/platform/user-privacy-developer-guide/
// Privacy API:        https://developer.atlassian.com/platform/forge/runtime-reference/privacy-api/
import type { KeyValue } from './service';

/** One account the app stores, with the oldest time its data was stored and a known name. */
export interface StoredAccount {
  accountId: string;
  /** ISO time: the oldest stored copy of this account's data. */
  since: string;
  name: string | null;
}

export interface PersonalDataStore {
  accounts(): Promise<StoredAccount[]>;
  /** Deletes every record that names the account; returns how many rows and keys went. */
  erase(accountId: string): Promise<number>;
  /** Rewrites the old display name to the new one wherever this account's data is stored. */
  rename(accountId: string, oldName: string, newName: string): Promise<number>;
}

export interface PersonalDataDeps {
  store: PersonalDataStore;
  /** privacy.reportPersonalData from @forge/api (as the app). */
  report: (
    accounts: { accountId: string; updatedAt: string }[],
  ) => Promise<{ accountId: string; status: 'updated' | 'closed' }[]>;
  /** The account's current display name (Jira REST as the app), or null if it can't be read. */
  displayName: (accountId: string) => Promise<string | null>;
  kv: KeyValue;
  now: () => Date;
}

/** When each account's name was last refreshed: its data is that fresh (one record, no growth
 *  beyond the accounts already stored; a closed account's entry is removed with its data). */
export const REFRESHED_KEY = 'privacy:refreshed';

/**
 * Account ids are 1–128 characters of letters, digits, ':' and '-'. "unknown" is never reported
 * (the guide's note), and the bundled sample's people ("nw:…") are not real accounts.
 */
export const isAccountId = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[A-Za-z0-9:-]{1,128}$/.test(id) &&
  id !== 'unknown' &&
  id !== 'sample' &&
  !id.startsWith('nw:');

/**
 * Replaces a display name inside stored JSON text, as a whole word only ("Sam" never touches
 * "Samira"). Both names are JSON-escaped, so quotes and backslashes in names stay valid JSON.
 */
export function renameText(body: string, oldName: string, newName: string): string {
  const json = (s: string) => JSON.stringify(s).slice(1, -1);
  const pattern = json(oldName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'gu');
  return body.replace(word, () => json(newName));
}

export interface CycleResult {
  reported: number;
  closed: number;
  updated: number;
  /** Updated accounts whose new name couldn't be read: reported again next week. */
  unresolved: number;
}

export async function personalDataCycle(d: PersonalDataDeps): Promise<CycleResult> {
  const accounts = await d.store.accounts();
  const result: CycleResult = { reported: accounts.length, closed: 0, updated: 0, unresolved: 0 };
  if (!accounts.length) return result;
  const refreshed = new Map(
    Object.entries((await d.kv.get<Record<string, string>>(REFRESHED_KEY)) ?? {}),
  );
  const byId = new Map(accounts.map((a) => [a.accountId, a]));
  // The age of the data: its oldest stored copy, or the last time its name was refreshed.
  const updates = await d.report(
    accounts.map((a) => {
      const r = refreshed.get(a.accountId);
      return { accountId: a.accountId, updatedAt: r && r > a.since ? r : a.since };
    }),
  );
  const now = d.now().toISOString();
  for (const u of updates) {
    const account = byId.get(u.accountId);
    if (!account) continue;
    if (u.status === 'closed') {
      await d.store.erase(u.accountId);
      refreshed.delete(u.accountId);
      result.closed++;
      continue;
    }
    const name = await d.displayName(u.accountId).catch(() => null);
    if (!name) {
      result.unresolved++;
      continue;
    }
    if (account.name && account.name !== name)
      await d.store.rename(u.accountId, account.name, name);
    refreshed.set(u.accountId, now);
    result.updated++;
  }
  // Only ids still stored are kept in the record.
  await d.kv.set(REFRESHED_KEY, Object.fromEntries([...refreshed].filter(([id]) => byId.has(id))));
  return result;
}

// Goal links per work item, cached for 24 h per viewer (D14), so rescans don't call
// jiraWorkItemGoals (Atlassian Goals, "townsquare") for every item every time: that service
// rate-limited a live rescan on 9 Dec. Per viewer, because goal visibility is per user.
// jiraWorkItemGoals takes one work item id per call, so there is no batch form to use instead.
import type { Goal } from '../../engine/types';

export const GOAL_CACHE_MS = 24 * 60 * 60 * 1000;

export interface GoalCache {
  /** The item's goals if looked up in the last 24 h; undefined if not cached or too old. */
  get(itemId: string): Promise<Goal[] | undefined>;
  set(itemId: string, goals: Goal[]): Promise<void>;
}

/** Any key-value store with get/set (Forge KVS in the app, a Map in tests). */
interface KeyValueLike {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export function kvGoalCache(kv: KeyValueLike, viewer: string, now: () => number): GoalCache {
  const key = (itemId: string) => `goals:${viewer}:${itemId}`;
  return {
    async get(itemId) {
      const hit = await kv.get<{ at: number; goals: Goal[] }>(key(itemId));
      return hit && now() - hit.at < GOAL_CACHE_MS ? hit.goals : undefined;
    },
    async set(itemId, goals) {
      await kv.set(key(itemId), { at: now(), goals });
    },
  };
}

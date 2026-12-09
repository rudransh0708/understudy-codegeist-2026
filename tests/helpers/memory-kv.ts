// In-memory KeyValue (settings, the visibility cache), with JSON round trips like KVS.
import type { KeyValue } from '../../src/app/service';

export class MemoryKv implements KeyValue {
  m = new Map<string, unknown>();
  async get<T>(key: string) {
    const v = this.m.get(key);
    return v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as T);
  }
  async set(key: string, value: unknown) {
    this.m.set(key, JSON.parse(JSON.stringify(value)));
  }
}

export class Cache<Value> {
  private entries = new Map<string, { value: Value; at: number }>();

  constructor(
    private ttl: number,
    private maxEntries: number
  ) {}

  get(key: string) {
    const hit = this.entries.get(key);
    if (hit && Date.now() - hit.at < this.ttl) return hit.value;
    return undefined;
  }

  set(key: string, value: Value) {
    // Deleting first moves a refreshed key to the back, so the front is always the oldest entry
    this.entries.delete(key);
    this.entries.set(key, { value, at: Date.now() });
    if (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}

// Media URLs in a post or profile are signed and expire; mediaStore trusts them for the same 6 hours
export const LOOKUP_TTL = 6 * 60 * 60 * 1000;

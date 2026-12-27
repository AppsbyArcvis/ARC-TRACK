/**
 * Bounded in-memory LRU + TTL cache with single-flight request coalescing for
 * ARC-TRACK database state reads and verification/receipt photo payloads.
 */
import type { EngineState } from "../shared/engine.ts";

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
  bytes: number;
}

export class TtlLruCache<V> {
  private readonly map = new Map<string, CacheEntry<V>>();
  private readonly inFlight = new Map<string, Promise<V>>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly defaultTtlMs: number;
  private totalBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(opts: { maxEntries: number; maxBytes: number; ttlMs: number }) {
    this.maxEntries = Math.max(1, opts.maxEntries);
    this.maxBytes = Math.max(1024, opts.maxBytes);
    this.defaultTtlMs = Math.max(500, opts.ttlMs);
  }

  get(key: string, now = Date.now()): V | undefined {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    if (entry.expiresAt <= now) {
      this.delete(key);
      this.misses++;
      return undefined;
    }
    // Promote to most-recently-used
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits++;
    return entry.value;
  }

  set(key: string, value: V, bytes: number, ttlMs = this.defaultTtlMs, now = Date.now()): void {
    const safeBytes = Math.max(64, bytes);
    if (safeBytes > this.maxBytes) return;
    if (this.map.has(key)) this.delete(key);
    this.map.set(key, { value, bytes: safeBytes, expiresAt: now + ttlMs });
    this.totalBytes += safeBytes;
    this.evictIfNeeded(now);
  }

  delete(key: string): boolean {
    const existing = this.map.get(key);
    if (!existing) return false;
    this.map.delete(key);
    this.totalBytes = Math.max(0, this.totalBytes - existing.bytes);
    return true;
  }

  clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }

  async getOrLoad(key: string, loader: () => Promise<V>, sizeOf: (v: V) => number, ttlMs = this.defaultTtlMs): Promise<V> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const task = loader()
      .then((val) => {
        this.set(key, val, sizeOf(val), ttlMs);
        return val;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });
    this.inFlight.set(key, task);
    return task;
  }

  stats() {
    return {
      entries: this.map.size,
      bytes: this.totalBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }

  private evictIfNeeded(now: number) {
    for (const [k, entry] of this.map) {
      if (entry.expiresAt <= now) {
        this.delete(k);
        this.evictions++;
      }
    }
    while (this.map.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.map.keys().next().value;
      if (!oldestKey) break;
      this.delete(oldestKey);
      this.evictions++;
    }
  }
}

/** Caches the read-only PostgreSQL EngineState (without photo bodies) for 15s; invalidated on every write. */
export const pgStateCache = new TtlLruCache<EngineState>({
  maxEntries: 2,
  maxBytes: 12 * 1024 * 1024,
  ttlMs: 15_000,
});

/** Bounded LRU cache for downloaded/decoded verification and receipt photos (max 64 items / 16 MiB). */
export interface CachedPhoto {
  data: string;
  expiresAt?: string;
}

export const photoLruCache = new TtlLruCache<CachedPhoto>({
  maxEntries: 64,
  maxBytes: 16 * 1024 * 1024,
  ttlMs: 10 * 60_000,
});

export function invalidatePgStateCache(): void {
  pgStateCache.clear();
}

export function invalidateCachedPhotos(ids: (string | undefined)[]): void {
  for (const id of ids) {
    if (id) photoLruCache.delete(id);
  }
}

export function getCacheStats() {
  return {
    state: pgStateCache.stats(),
    photos: photoLruCache.stats(),
  };
}

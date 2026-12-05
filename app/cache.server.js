/**
 * cache.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Unified caching layer for the AI-Instafeed Shopify app.
 *
 * Strategy
 * ────────
 * 1.  Tries to connect to Redis (REDIS_URL env variable) on first use.
 * 2.  Falls back to a fast in-memory LRU cache if Redis is unavailable.
 * 3.  The public API is identical in both modes so callers never need to
 *     care which backend is active.
 *
 * Public API
 * ──────────
 *   cache.get(key)            → value | null
 *   cache.set(key, value, ttlSeconds)
 *   cache.del(key)
 *   cache.delPattern(prefix)  → deletes all keys starting with prefix
 *   cache.flush()             → wipes everything
 *
 * Cache-key conventions used across this app
 * ───────────────────────────────────────────
 *   ig:<shop>:<handle>           Instagram feed data   TTL 5 min
 *   shopify:config:<shop>        Saved metafield config TTL 30 min
 *   shopify:products:<shop>      Bulk products         TTL 10 min
 *   shopify:orders:<shop>        Bulk orders           TTL 10 min
 *   shopify:customers:<shop>     Bulk customers        TTL 10 min
 */

// ── Constants ─────────────────────────────────────────────────────────────────
const DEFAULT_TTL = 300; // 5 minutes
const MAX_MEMORY_ENTRIES = 500; // LRU limit for in-memory fallback

// ══════════════════════════════════════════════════════════════════════════════
// IN-MEMORY LRU CACHE (always available as fallback)
// ══════════════════════════════════════════════════════════════════════════════
class MemoryCache {
  constructor(maxEntries = MAX_MEMORY_ENTRIES) {
    /** @type {Map<string, { value: any, expiresAt: number }>} */
    this._store = new Map();
    this._max = maxEntries;
  }

  // ── Internal helpers ──────────────────────────────────────────────────────
  _isExpired(entry) {
    return Date.now() > entry.expiresAt;
  }

  /** Evict the oldest (first-inserted) entry to stay within maxEntries. */
  _evictIfFull() {
    if (this._store.size >= this._max) {
      const oldestKey = this._store.keys().next().value;
      this._store.delete(oldestKey);
    }
  }

  /** Remove all expired entries (called lazily on get/set). */
  _purgeExpired() {
    for (const [key, entry] of this._store) {
      if (this._isExpired(entry)) this._store.delete(key);
    }
  }

  // ── Public API ────────────────────────────────────────────────────────────
  get(key) {
    const entry = this._store.get(key);
    if (!entry) return null;
    if (this._isExpired(entry)) {
      this._store.delete(key);
      return null;
    }
    // Move to end (LRU behaviour)
    this._store.delete(key);
    this._store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttl = DEFAULT_TTL) {
    this._purgeExpired();
    this._evictIfFull();
    this._store.set(key, {
      value,
      expiresAt: Date.now() + ttl * 1000,
    });
  }

  del(key) {
    this._store.delete(key);
  }

  /** Delete all keys whose name starts with `prefix`. */
  delPattern(prefix) {
    for (const key of this._store.keys()) {
      if (key.startsWith(prefix)) this._store.delete(key);
    }
  }

  flush() {
    this._store.clear();
  }

  get size() {
    return this._store.size;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// REDIS ADAPTER (optional – loaded only when REDIS_URL is set)
// ══════════════════════════════════════════════════════════════════════════════
class RedisCache {
  constructor(client) {
    this._client = client;
  }

  async get(key) {
    try {
      const raw = await this._client.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async set(key, value, ttl = DEFAULT_TTL) {
    try {
      await this._client.set(key, JSON.stringify(value), { EX: ttl });
    } catch {
      // Silently fail – fallback to in-memory would be ideal but we keep it
      // simple: the next request will re-fetch from API.
    }
  }

  async del(key) {
    try {
      await this._client.del(key);
    } catch { /* noop */ }
  }

  async delPattern(prefix) {
    try {
      // SCAN is non-blocking and safe for production Redis
      let cursor = 0;
      do {
        const result = await this._client.scan(cursor, {
          MATCH: `${prefix}*`,
          COUNT: 100,
        });
        cursor = result.cursor;
        if (result.keys.length > 0) {
          await this._client.del(result.keys);
        }
      } while (cursor !== 0);
    } catch { /* noop */ }
  }

  async flush() {
    try {
      await this._client.flushDb();
    } catch { /* noop */ }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// SINGLETON FACTORY
// ══════════════════════════════════════════════════════════════════════════════
let _cacheInstance = null;
/** In-flight getCache() promise, so concurrent callers share one init. */
let _cacheInit = null;

/**
 * Reduce a Redis connection string to `host:port` for safe logging.
 *
 * REDIS_URL is of the form redis://user:password@host:port, so logging it
 * verbatim leaks the password into the platform's log stream.
 *
 * @param {string} url
 * @returns {string} host:port, or a fixed placeholder if the URL won't parse.
 */
function safeRedisTarget(url) {
  try {
    const { hostname, port } = new URL(url);
    return port ? `${hostname}:${port}` : hostname;
  } catch {
    return "(unparseable REDIS_URL)";
  }
}

/**
 * Returns the singleton cache instance.
 * Tries Redis first; falls back to in-memory.
 * @returns {Promise<MemoryCache|RedisCache>}
 */
async function getCache() {
  if (_cacheInstance) return _cacheInstance;
  // De-duplicate concurrent initialisation: `await` below yields, so without
  // this several callers during startup would each create a Redis client.
  if (_cacheInit) return _cacheInit;

  _cacheInit = (async () => {
    const redisUrl = process.env.REDIS_URL;

    if (!redisUrl) {
      _cacheInstance = new MemoryCache();
      console.info("[Cache] Using in-memory cache (set REDIS_URL to enable Redis).");
      return _cacheInstance;
    }

    try {
      // Dynamic import so the app doesn't crash when `redis` is not installed
      const { createClient } = await import("redis");
      const client = createClient({ url: redisUrl });

      // An 'error' event is NOT fatal and must not swap the cache backend.
      //
      // This handler used to replace _cacheInstance with a fresh MemoryCache,
      // and nothing ever restored Redis — so one transient network blip
      // silently demoted the process to per-instance in-memory caching for the
      // rest of its life, and replicas then diverged from each other.
      //
      // node-redis reconnects on its own; individual commands already degrade
      // safely (RedisCache.get returns null on error, which callers treat as a
      // cache miss). So we only log, and we throttle the logging because a
      // disconnected client emits errors continuously.
      let lastErrorLoggedAt = 0;
      client.on("error", (err) => {
        const now = Date.now();
        if (now - lastErrorLoggedAt > 30_000) {
          lastErrorLoggedAt = now;
          console.warn(
            "[Cache] Redis error (reconnecting; commands degrade to cache misses):",
            err.message
          );
        }
      });
      client.on("ready", () => console.info("[Cache] Redis ready."));

      await client.connect();
      _cacheInstance = new RedisCache(client);
      // Log the host only — REDIS_URL embeds the password, and this line was
      // writing it into the platform logs on every boot.
      console.info("[Cache] Redis connected:", safeRedisTarget(redisUrl));
    } catch (err) {
      // Only an initial connect failure falls back to memory.
      console.warn("[Cache] Redis unavailable, using in-memory cache:", err.message);
      _cacheInstance = new MemoryCache();
    }

    return _cacheInstance;
  })();

  try {
    return await _cacheInit;
  } finally {
    _cacheInit = null;
  }
}

// ── Eagerly initialise during server startup (fire-and-forget) ────────────────
getCache().catch(() => {});

// ── Convenience helpers (synchronous-looking wrappers for common patterns) ────

/**
 * Fetches currently in flight, keyed by cache key.
 *
 * Without this, a cache miss on a busy key lets every concurrent request run
 * its own `fetcher()` — the classic cache stampede. For this app that meant N
 * simultaneous full Instagram crawls and N metafield writes the moment a
 * popular shop's feed went stale.
 *
 * Note this de-duplicates within ONE process only. Across Railway replicas
 * each instance can still run one fetch; that bounds the stampede to the
 * replica count instead of the request count.
 *
 * @type {Map<string, Promise<any>>}
 */
const _inFlight = new Map();

/**
 * Run `fetcher()` for `key`, joining any identical fetch already in progress.
 *
 * @param {string} key
 * @param {() => Promise<any>} fetcher
 * @returns {Promise<any>}
 */
function dedupedFetch(key, fetcher) {
  const existing = _inFlight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      return await fetcher();
    } finally {
      // Always clear, including on failure, so a rejected fetch doesn't pin a
      // permanently-failing promise in the map.
      _inFlight.delete(key);
    }
  })();

  _inFlight.set(key, promise);
  return promise;
}

/**
 * get-or-set: returns cached value or calls `fetcher()` to populate it.
 *
 * Concurrent misses on the same key share a single `fetcher()` call.
 *
 * @param {string} key
 * @param {() => Promise<any>} fetcher   async function that returns the value
 * @param {number} ttl                   TTL in seconds
 * @returns {Promise<any>}
 */
export async function cacheGetOrSet(key, fetcher, ttl = DEFAULT_TTL) {
  const cache = await getCache();
  const cached = await cache.get(key);
  if (cached !== null) return cached;

  return dedupedFetch(key, async () => {
    // Re-check: we may have queued behind a fetch that just populated the key.
    const second = await cache.get(key);
    if (second !== null) return second;

    const fresh = await fetcher();
    if (fresh !== null && fresh !== undefined) {
      await cache.set(key, fresh, ttl);
    }
    return fresh;
  });
}

/**
 * Stale-While-Revalidate:
 * → Returns cached data immediately (even if stale).
 * → Fires a background refresh if the key is missing or expired in background.
 *
 * @param {string} key
 * @param {() => Promise<any>} fetcher
 * @param {number} ttl                  seconds before entry is truly expired
 * @param {number} staleWindow          extra seconds where stale data is served
 */
export async function cacheStaleWhileRevalidate(key, fetcher, ttl = DEFAULT_TTL, staleWindow = 60) {
  const staleKey = `${key}:stale`;
  const cache    = await getCache();

  // Try fresh cache first
  const fresh = await cache.get(key);
  if (fresh !== null) return fresh;

  // Check stale window cache
  const stale = await cache.get(staleKey);

  // One revalidation per key, shared by all concurrent callers.
  const revalidate = dedupedFetch(key, async () => {
    const value = await fetcher();
    if (value !== null && value !== undefined) {
      await cache.set(key, value, ttl);
      await cache.set(staleKey, value, ttl + staleWindow);
    }
    return value;
  });

  if (stale !== null) {
    // Serve stale immediately and let the refresh finish in the background.
    revalidate.catch((err) =>
      console.warn("[Cache] Background revalidation failed for", key, err.message)
    );
    return stale;
  }

  // Cold cache: there is nothing to serve, so WAIT for the fetch rather than
  // returning null. Returning null here meant the first visitor after a
  // deploy or eviction got an empty feed even though the data was moments
  // away — and every subsequent visitor did the same until one fetch landed.
  try {
    return await revalidate;
  } catch (err) {
    console.warn("[Cache] Revalidation failed for", key, err.message);
    return null;
  }
}

/**
 * Every `shopify:*` resource cached per shop.
 *
 * Kept here because the shop name is the LAST segment of those keys
 * (`shopify:<resource>:<shop>`), so a shop's entries cannot be found by prefix
 * — they have to be addressed resource by resource.
 */
const SHOP_RESOURCES = [
  "billing",
  "config",
  "customers",
  "insta_data",
  "is_pro",
  "orders",
  "products",
  "themes",
];

/**
 * Invalidate all cached keys for a given shop.
 *
 * Covers all three key namespaces in use:
 *   • shopify:<resource>:<shop>      (and its :stale twin)
 *   • ig:<shop>:<handle>[:<cursor>]  Instagram feed pages
 *   • theme_embed_status:<shop>:<themeId>
 *
 * The previous implementation did `delPattern("shopify:" + shop)`, which could
 * never match: the shop is the last segment of those keys, not the second. It
 * silently invalidated nothing, and left the ig:* and theme_embed_status:*
 * namespaces untouched entirely.
 *
 * @param {string} shop   e.g. "my-store.myshopify.com"
 */
export async function invalidateShopCache(shop) {
  const cache = await getCache();

  await Promise.all([
    ...SHOP_RESOURCES.flatMap((resource) => [
      cache.del(`shopify:${resource}:${shop}`),
      cache.del(`shopify:${resource}:${shop}:stale`),
    ]),
    // These two ARE prefixed by shop, so a pattern delete works.
    cache.delPattern(`ig:${shop}:`),
    cache.delPattern(`theme_embed_status:${shop}:`),
  ]);

  console.info(`[Cache] Invalidated all keys for shop: ${shop}`);
}

/**
 * Invalidate a specific resource cache entry.
 * @param {string} shop
 * @param {"billing"|"config"|"customers"|"insta_data"|"is_pro"|"orders"|"products"|"themes"} resource
 */
export async function invalidateResource(shop, resource) {
  const cache = await getCache();
  await cache.del(`shopify:${resource}:${shop}`);
  // Also clear stale key
  await cache.del(`shopify:${resource}:${shop}:stale`);
  console.info(`[Cache] Invalidated ${resource} for shop: ${shop}`);
}

/** Raw cache access (advanced use). */
export { getCache };

export const CACHE_TTL = {
  INSTAGRAM: 300,  // 5 min  – Instagram feed
  CONFIG:    1800, // 30 min – Shop metafield config
  PRODUCTS:  600,  // 10 min – Shopify products
  ORDERS:    600,  // 10 min – Shopify orders
  CUSTOMERS: 600,  // 10 min – Shopify customers
};

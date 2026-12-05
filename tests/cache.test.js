/**
 * Cache layer: stampede control, stale-while-revalidate, and invalidation.
 *
 * Promoted from the throwaway harness used to verify audit phase 2. Every case
 * here corresponds to a bug that was fixed:
 *   #8  invalidateShopCache matched nothing (shop is the LAST key segment)
 *   #10 no in-flight de-duplication -> one Instagram crawl per request
 *   #10 cold-cache SWR returned null instead of waiting
 *
 * Runs against the in-memory backend (no REDIS_URL), so no services needed.
 */

import { test, describe, before } from "node:test";
import assert from "node:assert/strict";

delete process.env.REDIS_URL; // force the MemoryCache path

const {
  cacheGetOrSet,
  cacheStaleWhileRevalidate,
  invalidateShopCache,
  invalidateResource,
  getCache,
} = await import("../app/cache.server.js");

let cache;
before(async () => {
  cache = await getCache();
  await cache.flush();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("cacheGetOrSet", () => {
  test("de-duplicates concurrent misses into one fetch", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      await sleep(40);
      return { v: 1 };
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () => cacheGetOrSet("t:dedupe", fetcher, 60))
    );

    assert.equal(calls, 1, "10 concurrent misses must share one fetch");
    assert.ok(results.every((r) => r?.v === 1), "all callers get the value");
  });

  test("serves subsequent calls from cache", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return "x";
    };
    await cacheGetOrSet("t:hit", fetcher, 60);
    await cacheGetOrSet("t:hit", fetcher, 60);
    assert.equal(calls, 1);
  });

  test("a rejected fetch is not pinned in the in-flight map", async () => {
    let calls = 0;
    const bad = async () => {
      calls++;
      throw new Error("boom");
    };

    await assert.rejects(() => cacheGetOrSet("t:fail", bad, 60));
    await assert.rejects(() => cacheGetOrSet("t:fail", bad, 60));

    assert.equal(calls, 2, "a failed fetch must be retried, not cached");
  });
});

describe("cacheStaleWhileRevalidate", () => {
  test("waits on a cold cache instead of returning null", async () => {
    const value = await cacheStaleWhileRevalidate(
      "t:cold",
      async () => {
        await sleep(30);
        return "fresh";
      },
      1,
      60
    );
    assert.equal(value, "fresh", "first visitor must not get an empty feed");
  });

  test("de-duplicates concurrent cold callers", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      await sleep(40);
      return "y";
    };

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        cacheStaleWhileRevalidate("t:coldrace", fetcher, 1, 60)
      )
    );

    assert.equal(calls, 1);
    assert.ok(results.every((v) => v === "y"));
  });

  test("serves stale immediately once the fresh TTL lapses", async () => {
    await cacheStaleWhileRevalidate("t:stale", async () => "old", 1, 60);
    await sleep(1100); // fresh TTL (1s) expires, stale window still valid

    const started = Date.now();
    const value = await cacheStaleWhileRevalidate(
      "t:stale",
      async () => {
        await sleep(300);
        return "new";
      },
      1,
      60
    );
    const elapsed = Date.now() - started;

    assert.equal(value, "old", "stale value is served");
    assert.ok(elapsed < 150, `must not wait for the refresh (took ${elapsed}ms)`);
  });
});

describe("invalidateShopCache (audit #8)", () => {
  const shop = "demo.myshopify.com";
  const other = "other.myshopify.com";

  test("clears all three key namespaces for the shop", async () => {
    const keys = [
      `shopify:config:${shop}`,
      `shopify:config:${shop}:stale`,
      `shopify:is_pro:${shop}`,
      `shopify:billing:${shop}`,
      `ig:${shop}:somehandle`,
      `ig:${shop}:somehandle:CURSOR123`,
      `theme_embed_status:${shop}:987`,
    ];
    for (const k of keys) await cache.set(k, "v", 60);
    await cache.set(`shopify:config:${other}`, "KEEP", 60);

    await invalidateShopCache(shop);

    for (const k of keys) {
      assert.equal(await cache.get(k), null, `${k} should be cleared`);
    }
  });

  test("does not touch another shop's entries", async () => {
    await cache.set(`shopify:config:${other}`, "KEEP", 60);
    await invalidateShopCache(shop);
    assert.equal(await cache.get(`shopify:config:${other}`), "KEEP");
  });
});

describe("invalidateResource", () => {
  test("clears the resource key and its stale twin", async () => {
    const shop = "r.myshopify.com";
    await cache.set(`shopify:products:${shop}`, "p", 60);
    await cache.set(`shopify:products:${shop}:stale`, "ps", 60);

    await invalidateResource(shop, "products");

    assert.equal(await cache.get(`shopify:products:${shop}`), null);
    assert.equal(await cache.get(`shopify:products:${shop}:stale`), null);
  });
});

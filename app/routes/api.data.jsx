/**
 * api.data.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * App-Proxy endpoint consumed by the storefront Theme Extension (instafeed-front.js).
 *
 * Response shape: { config: object|null, instaData: object|null }
 *
 * Performance notes
 * ─────────────────
 * • Config AND Instagram data are served from cache on every hit.
 * • If cache is cold the live data is fetched, stored, and returned.
 * • Instagram fetch uses stale-while-revalidate so the browser always gets
 *   a fast response even when the cache is refreshing in the background.
 * • Shopify API call costs are tracked via rateLimiter so we never exceed
 *   the bucket limit.
 * • If stored Instagram data is >6 hours old, we trigger a background refresh
 *   via fetchAllInstagramMedia and re-save to metafield automatically.
 */

import { authenticate, unauthenticated } from "../shopify.server.js";
import {
  fetchShopInstaData,
  fetchShopConfig,
  checkProPlan,
  fetchAllInstagramMedia,
} from "../instagramApi.server.js";
import { withRateLimit } from "../rateLimiter.server.js";
import { invalidateResource } from "../cache.server.js";

// ── How old (ms) instaData can be before we trigger a background refresh ──
const REFRESH_THRESHOLD_MS = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Self-contained placeholder tile as an SVG data URI.
 *
 * The placeholder set used to point at picsum.photos, vjs.zencdn.net,
 * media.w3.org and interactive-examples.mdn.mozilla.net. That put third-party
 * demo CDNs on the critical path of real customer storefronts: when one was
 * slow or down, every shop that hadn't connected Instagram yet showed broken
 * media. It also disclosed those visitors to services with no relationship to
 * the merchant.
 *
 * A data URI needs no network at all, so there is nothing left to break.
 *
 * @param {string} from  gradient start colour, hex without '#'
 * @param {string} to    gradient end colour, hex without '#'
 */
function placeholderTile(from, to) {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='800' height='800'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='%23${from}'/>` +
    `<stop offset='1' stop-color='%23${to}'/>` +
    `</linearGradient></defs>` +
    `<rect width='800' height='800' fill='url(%23g)'/>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${svg}`;
}

/**
 * Demo feed shown when a shop has not connected an Instagram account.
 *
 * Hoisted to module scope: this was previously rebuilt on EVERY request to the
 * storefront endpoint, allocating ~120 lines of object literals per hit.
 *
 * All entries are IMAGE. The set used to include four VIDEO items sourced from
 * third-party CDNs; there is no bundled video to replace them with, and a
 * VIDEO entry whose media_url cannot play renders a broken player, so the
 * placeholders are images only. Live feeds are unaffected — video from a
 * connected Instagram account still plays normally.
 */
const DEFAULT_SHOPIFY_MEDIA = [
  ["6366f1", "a855f7", "Our signature collection. Designed for effortless day-to-night styling. #shopify #newcollection #lifestyle", 342, 18],
  ["f472b6", "fb923c", "Behind the scenes on our summer campaign. Discover the full collection in store. #campaign #summer", 812, 45],
  ["34d399", "0ea5e9", "Minimalist craftsmanship for every occasion. Styled with our handcrafted accessories #collection #minimalist", 420, 24],
  ["a78bfa", "6366f1", "Nature-inspired botanicals & a fresh organic drop. #outfitinspo #shopify", 1240, 89],
  ["fbbf24", "f472b6", "Weekend essentials in crisp neutral tones. Breathable, relaxed, perfected #essentials #summercapsule", 518, 31],
  ["64748b", "0f172a", "Monochrome moments. Tap to shop products featured in this photo #capsulewardrobe #styleinspo", 673, 40],
  ["0ea5e9", "6366f1", "The cinematic story of our latest release. Swipe to explore the lookbook! #behindthescenes", 940, 67],
  ["f87171", "fbbf24", "Curated collection for modern living. Handcrafted pieces available now online #statementjewelry #lifestyle", 380, 22],
  ["2dd4bf", "34d399", "Clean lines and timeless materials. Tap to shop our flagship product #productdrop #shoponline", 685, 28],
  ["c084fc", "f472b6", "Premium essentials for your daily routine. Crafted with precision and sustainable care. #casualchic", 490, 17],
  ["fb923c", "f87171", "Product spotlight and a closer look at how it works. #productdetail #demo", 1120, 75],
  ["818cf8", "2dd4bf", "Soft tailoring and everyday elegance. Designed to elevate your storefront seamlessly.", 560, 32],
].map(([from, to, caption, like_count, comments_count], i) => {
  const url = placeholderTile(from, to);
  return {
    id: `placeholder_${i + 1}`,
    media_url: url,
    thumbnail_url: url,
    media_type: "IMAGE",
    caption,
    like_count,
    comments_count,
    permalink: "https://www.shopify.com",
  };
});

/**
 * Shops with a background Instagram refresh already running in this process.
 *
 * Without this guard, the moment a busy shop's feed crossed
 * REFRESH_THRESHOLD_MS EVERY concurrent storefront request kicked off its own
 * full `fetchAllInstagramMedia` crawl and its own `metafieldsSet` write —
 * burning Instagram API quota and Shopify mutation cost in direct proportion
 * to traffic, exactly when traffic was highest.
 *
 * @type {Set<string>}
 */
const _refreshing = new Set();

/**
 * Re-crawl Instagram for `shop` and persist the result to the shop metafield.
 *
 * Fire-and-forget by design: callers must not await this, because it runs on
 * the storefront's critical path. At most one refresh per shop runs at a time
 * per process.
 *
 * @param {object} params
 * @param {object} params.admin   authenticated Admin API client
 * @param {string} params.shop
 * @param {string} params.handle  Instagram handle to crawl
 * @param {string} params.reason  for logging: "stale" | "initial-populate"
 */
function refreshInstaDataInBackground({ admin, shop, handle, reason }) {
  if (_refreshing.has(shop)) return;
  _refreshing.add(shop);

  (async () => {
    try {
      const freshData = await fetchAllInstagramMedia(handle, shop);
      if (!freshData) return;

      const shopRes = await admin.graphql(`{ shop { id } }`);
      const shopJson = await shopRes.json();
      const shopId = shopJson.data?.shop?.id;
      if (!shopId) return;

      const res = await admin.graphql(
        `mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            userErrors { message }
          }
        }`,
        {
          variables: {
            metafields: [
              {
                ownerId: shopId,
                namespace: "ai_instafeed",
                key: "insta_data",
                type: "json",
                value: JSON.stringify(freshData),
              },
            ],
          },
        }
      );

      // The previous code ignored userErrors, so a rejected write looked like
      // a success and the stale data silently persisted.
      const errors = (await res.json())?.data?.metafieldsSet?.userErrors ?? [];
      if (errors.length) {
        console.warn(
          `[api.data] metafieldsSet rejected for ${shop}:`,
          errors.map((e) => e.message).join("; ")
        );
        return;
      }

      // Bust cache so subsequent requests get fresh data
      await invalidateResource(shop, "insta_data");
      console.info(`[api.data] Background refresh (${reason}) complete for ${shop}.`);
    } catch (e) {
      console.warn(`[api.data] Background refresh (${reason}) failed for ${shop}:`, e.message);
    } finally {
      _refreshing.delete(shop);
    }
  })();
}

export const loader = async ({ request }) => {
  // ── 1. Authenticate as app-proxy ─────────────────────────────────────────
  let { admin, session } = await authenticate.public.appProxy(request);

  if (!session) {
    // HMAC is valid but offline token is missing (expired token or DB reset).
    // Fall back to unauthenticated.admin using the shop param Shopify provides.
    const shopParam = new URL(request.url).searchParams.get("shop");
    if (!shopParam) {
      return Response.json({ error: "Unauthorized: No session." }, { status: 401 });
    }
    try {
      const fallback = await unauthenticated.admin(shopParam);
      admin = fallback.admin;
      session = fallback.session;
    } catch {
      return Response.json({ config: null, instaData: null }, { status: 200 });
    }
  }

  const shop = session.shop;

  try {
    // ── 2. Concurrent Fetch: Plan + Config + Instagram Data (cached) ────────
    const [isPro, rawConfig, rawInstaData] = await Promise.all([
      checkProPlan(admin, shop),
      withRateLimit(shop, () => fetchShopConfig(admin, shop)),
      withRateLimit(shop, () => fetchShopInstaData(admin, shop)),
    ]);
    // Bucket state is now recorded inside the fetchers themselves, where the
    // GraphQL response body (and its extensions.cost) is actually available —
    // see trackGraphQLResponse in rateLimiter.server.js. The previous
    // `trackApiResponse(shop, {})` call here could never record anything.

    // Deep-clone the cached config before use.
    //
    // The in-memory cache returns the STORED OBJECT BY REFERENCE
    // (see MemoryCache.get in cache.server.js), and step 4 below mutates the
    // config in place to enforce Starter-plan limits. Without this clone those
    // restrictions get written back into the cached entry for the whole
    // CACHE_TTL.CONFIG window (30 min), which means:
    //   • a merchant who upgrades to Pro keeps seeing Starter limits until the
    //     entry expires, and
    //   • the admin UI, which reads the same cache key, shows the merchant's
    //     own saved settings silently clamped (e.g. desktopLimit forced to 12).
    let config = rawConfig ? structuredClone(rawConfig) : rawConfig;
    let instaData = rawInstaData;

    // ── 3. Fallback to default if no config exists ───────────────────────────
    if (!config) {
      config = {
        appliedTemplateId: "grid-profile",
        instagramHandle: "",
        aiCommentModeration: false,
        appSetup: { mainExt: false, sectionExt: false },
        postFeed: {
          header: true,
          metrics: true,
          load: false,
          carousel: false,
          layoutMode: "grid",
          autoplay: true,
          heading: "Welcome To @account",
          subheading: "Follow our journey · Fresh drops & store updates every week",
          typography: {
            heading: { size: 18, weight: "800", color: "#0f172a" },
            subheading: { size: 12, weight: "500", color: "#64748b" },
          },
          alignment: "left",
          desktopColumns: 4,
          mobileColumns: 2,
          desktopLimit: 8,
          mobileLimit: 4,
          gap: 8,
          aspectRatio: "1/1",
          removeWatermark: false,
          showInstagramIcon: true,
          showFollowButton: true,
          followButtonPosition: "header",
          hiddenPostIds: [],
          mediaTypeFilter: "all",
          sortBy: "latest",
        },
        stories: {
          enable: false,
          promoEnable: true,
          promoLabel: "Get 10% Off",
          promoCode: "WELCOME10",
          promoDesc: "Take a screenshot of a product you wish to buy and tag @gpmbazaar and we will send you a 10% Off Discount Coupon Code!",
          showLabels: false,
          carousel: true,
          autoplay: true,
          alignment: "center",
          showHeader: true,
          heading: "SHOP OUR INSTAGRAM",
          subheading: "Tag us @account to get featured in our gallery!",
          typography: {
            heading: { size: 28, weight: "800", color: "#000" },
            subheading: { size: 14, weight: "400", color: "#666" },
          },
          animateImages: false,
          activeRing: false,
          pulseRing: false,
          openPopup: true,
          ringColor: "#6366f1",
          showNavigation: true,
          mediaTypeFilter: "all",
          sortBy: "latest",
        },
      };
    }

    // ── 4. Enforce Restrictions for Starter Plan ─────────────────────────────
    if (!isPro) {
      config.aiCommentModeration = false; // Force AI Sentiment Moderation off on Starter plan
      if (config.postFeed) {
        config.postFeed.removeWatermark = false; // Force watermark
        config.postFeed.load = false;           // Force no infinite scroll
        config.postFeed.sortBy = "latest";       // Force latest
        if (config.postFeed.desktopLimit > 12)  config.postFeed.desktopLimit = 12;
      }
      if (config.stories) {
        config.stories.sortBy = "latest";       // Force latest
      }
    }

    // ── 5. Auto-refresh stale Instagram data in the background ──────────────
    if (config.instagramHandle) {
      const crawledAt = instaData?._crawledAt
        ? new Date(instaData._crawledAt).getTime()
        : 0;
      const ageMs = Date.now() - crawledAt;

      const hasCarouselAlbums = instaData?.media?.data?.some(
        (item) => item.media_type === "CAROUSEL_ALBUM"
      );
      const hasChildrenField = instaData?.media?.data?.some(
        (item) => item.children?.data?.length > 0
      );
      const needsUpgradeToChildren = hasCarouselAlbums && !hasChildrenField;

      const needsRefresh =
        !instaData || ageMs > REFRESH_THRESHOLD_MS || needsUpgradeToChildren;

      if (needsRefresh) {
        // Fire-and-forget; never blocks the customer response.
        refreshInstaDataInBackground({
          admin,
          shop,
          handle: config.instagramHandle,
          reason: !instaData ? "initial-populate" : "stale",
        });
      }
    }
    // ── 6. Minify payload and return response with Edge / CDN Cache Headers ──

    const isAccountConnected = Boolean(config.instagramHandle || (instaData && (instaData.username || instaData.user)));
    const hasLiveData = instaData && (instaData.media?.data?.length || 0) > 0;
    const minifiedData = hasLiveData ? {
      id: instaData.id,
      username: instaData.username,
      profile_picture_url: instaData.profile_picture_url,
      biography: instaData.biography,
      followers_count: instaData.followers_count,
      media_count: instaData.media_count,
      _crawledAt: instaData._crawledAt,
      media: {
        data: (instaData.media?.data || []).map((item) => ({
          id: item.id,
          media_type: item.media_type,
          media_url: item.media_url,
          thumbnail_url: item.thumbnail_url || undefined,
          permalink: item.permalink,
          caption: item.caption ? item.caption.slice(0, 300) : undefined,
          like_count: item.like_count || 0,
          comments_count: item.comments_count || 0,
          timestamp: item.timestamp,
          children: item.children?.data ? {
            data: item.children.data.map((child) => ({
              id: child.id,
              media_type: child.media_type,
              media_url: child.media_url,
              thumbnail_url: child.thumbnail_url || undefined,
            })),
          } : undefined,
        })),
      },
    } : isAccountConnected ? {
      id: instaData?.id || "connected_account",
      username: instaData?.username || config.instagramHandle,
      profile_picture_url: instaData?.profile_picture_url || "",
      biography: instaData?.biography || "",
      followers_count: instaData?.followers_count || 0,
      media_count: 0,
      media: {
        data: [],
      },
    } : {
      id: "placeholder_shop",
      username: "shopify",
      profile_picture_url: placeholderTile("6366f1", "a855f7"),
      biography: "Welcome to our store! Follow our official journey and shop our curated products.",
      followers_count: 1250,
      media_count: DEFAULT_SHOPIFY_MEDIA.length,
      media: {
        data: DEFAULT_SHOPIFY_MEDIA,
      },
    };

    return Response.json(
      { config, instaData: minifiedData },
      {
        status: 200,
        headers: {
          // `private`: this body carries one shop's configuration AND its
          // plan entitlements (step 4 above). It must never be held in a
          // shared cache where another shop could be served it.
          //
          // Was: "public, max-age=300, s-maxage=3600,
          //       stale-while-revalidate=86400". The app-proxy signature in
          //  the URL happens to keep cache keys distinct today, so this was
          //  not actively leaking — but `public` + s-maxage is the wrong
          //  declaration for per-tenant, entitlement-gated content, and an
          //  hour of shared caching also meant a merchant's upgrade could
          //  take that long to take effect.
          //
          // The browser-level max-age is kept: it is per-visitor, and the
          // client additionally revalidates ~1s after first paint.
          "Cache-Control": "private, max-age=300, stale-while-revalidate=86400",
        },
      }
    );

  } catch (error) {
    console.error("[api.data] Fatal error:", error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
};

/**
 * instagramApi.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Centralised Instagram / Facebook Graph API client for the AI-Instafeed app.
 *
 * Every public function is cache-aware:
 *   • Returns cached result immediately when available.
 *   • Falls back to a live Facebook Graph API call.
 *   • Updates the cache on every successful fetch.
 *
 * Nothing in this file touches the HTTP request/response cycle, making it
 * safe to call from both loaders (SSR) and action handlers.
 */

// Loads .env into process.env for local development. dotenv does NOT override
// variables already present in the environment, which is the precedence this
// file needs: see getFacebookAccessToken below.
import "dotenv/config";
import axios from "axios";
import { cacheGetOrSet, cacheStaleWhileRevalidate, CACHE_TTL } from "./cache.server.js";
import { trackGraphQLResponse } from "./rateLimiter.server.js";

/**
 * The app-level Facebook access token.
 *
 * Both of these used to re-read .env off disk on EVERY call and let the FILE
 * WIN over process.env. Three problems, in order of how much they cost:
 *
 *  1. Backwards precedence. A stale .env in the deployed image silently beat
 *     the platform's own variable, so rotating the credential in Railway
 *     would appear to do nothing — the worst possible failure mode for the
 *     one credential all 150+ stores share, and one you would debug for hours
 *     because the variable visibly holds the new value.
 *  2. Blocking disk I/O per call, on the storefront's critical path: these are
 *     called from the crawl and from getLinkedPage, i.e. inside app-proxy
 *     requests.
 *  3. It mutated process.env as a side effect, so the first caller decided
 *     what every later caller saw.
 *
 * The file read was also redundant. dotenv (imported above) already loads
 * .env into process.env for local development, and it leaves variables that
 * are already set alone — exactly the precedence we want. Reading process.env
 * is therefore both correct and sufficient.
 *
 * @param {Record<string,string|undefined>} [env]  injectable for tests
 * @returns {string|null}
 */
export function getFacebookAccessToken(env = process.env) {
  const token = env.FACEBOOK_ACCESS_TOKEN || env.INSTAGRAM_ACCESS_TOKEN;
  const trimmed = typeof token === "string" ? token.trim() : "";
  return trimmed === "" ? null : trimmed;
}

/**
 * Optional explicit Instagram Business Account ID.
 *
 * Same history and same reasoning as getFacebookAccessToken above.
 *
 * @param {Record<string,string|undefined>} [env]  injectable for tests
 * @returns {string|null}
 */
export function getInstagramBusinessAccountId(env = process.env) {
  const id = env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const trimmed = typeof id === "string" ? id.trim() : "";
  return trimmed === "" ? null : trimmed;
}

// ── Constants ─────────────────────────────────────────────────────────────────
const FB_BASE = "https://graph.facebook.com/v21.0";

const MEDIA_FIELDS =
  "media_url,media_type,caption,timestamp,like_count,comments_count,thumbnail_url,permalink,children{media_url,media_type,thumbnail_url}";

const PROFILE_FIELDS =
  "username,name,biography,profile_picture_url,followers_count,follows_count,media_count";

// ── Internal helpers ──────────────────────────────────────────────────────────

// Instagram's own help article on switching a Personal account to a
// Business/Creator (professional) account — linked in the not-eligible error
// below so merchants can fix it themselves without contacting support.
const IG_PROFESSIONAL_ACCOUNT_HELP_URL = "https://help.instagram.com/502981923235522/";

/**
 * Turn a raw Facebook/Instagram Graph API failure into a merchant-facing
 * message that explains WHY the connection failed and what to do about it,
 * instead of the generic "Could not fetch Instagram data" message.
 *
 * @param {string} safeHandle
 * @param {Error}  error – error thrown while calling Business Discovery
 * @returns {string}
 */
function classifyDiscoveryError(safeHandle, error) {
  const fbError = error.igError || error.response?.data?.error || null;
  const code = fbError?.code;
  const message = fbError?.message || error.message || "";

  // Expired / invalid token
  if (code === 190) {
    return "Your store's Instagram/Facebook connection has expired. Please contact support to reconnect it.";
  }

  // Rate limiting / throttling
  if ([4, 17, 32, 613].includes(code)) {
    return "Instagram's API rate limit was reached. Please wait a few minutes and try again.";
  }

  // Username not found, or found but not eligible for Business Discovery
  // (personal account, private account, or account doesn't exist)
  if (code === 100 || /does not exist/i.test(message) || /no business_discovery data/i.test(message)) {
    return `We couldn't connect "@${safeHandle}". Instagram only lets us read public Business or Creator accounts — personal or private accounts can't be linked. In the Instagram app, go to Settings → Account type, switch to Business or Creator, make sure the account is set to Public, then try again. Help: ${IG_PROFESSIONAL_ACCOUNT_HELP_URL}`;
  }

  return `Instagram couldn't return data for "@${safeHandle}"${message ? `: ${message}` : ""}. Double-check the username, and make sure the account is a public Business/Creator account. Help: ${IG_PROFESSIONAL_ACCOUNT_HELP_URL}`;
}

/**
 * Fetch the linked Facebook Page and its associated Instagram Business Account ID.
 * Automatically searches through all accessible Facebook Pages to find one
 * that is linked to an Instagram Professional/Business account.
 *
 * Result is cached for 30 minutes.
 *
 * @param {string} fbToken – long-lived user access token
 * @returns {Promise<{ pageId: string, pageToken: string, igBusinessId: string | null, pageName?: string, totalPagesFound?: number, availablePageNames?: string[] }>}
 */
async function getLinkedPage(fbToken) {
  // Use v2 key to immediately bypass any stale single-page cache
  const tokenKey = `fb:page:v2:${fbToken.slice(-16)}`;

  return cacheGetOrSet(
    tokenKey,
    async () => {
      const res = await axios.get(`${FB_BASE}/me/accounts`, {
        params: {
          fields: "id,name,access_token,instagram_business_account",
          access_token: fbToken,
        },
      });

      const pages = res.data?.data;
      if (!pages || pages.length === 0) {
        throw new Error(
          "No Facebook Pages found for this access token. Make sure the Facebook account has created or has access to at least one Facebook Page."
        );
      }

      // Check for explicit page override via FACEBOOK_PAGE_ID
      const targetPageId = process.env.FACEBOOK_PAGE_ID?.trim();
      let selectedPage = null;

      if (targetPageId) {
        selectedPage = pages.find((p) => p.id === targetPageId);
      }

      // Prioritize the page that actually has an Instagram Business account connected
      if (!selectedPage) {
        selectedPage = pages.find((p) => p.instagram_business_account?.id);
      }

      // Fallback to the first page if none have an IG account linked yet
      if (!selectedPage) {
        selectedPage = pages[0];
      }

      return {
        pageId: selectedPage.id,
        pageToken: selectedPage.access_token,
        pageName: selectedPage.name,
        igBusinessId: selectedPage.instagram_business_account?.id || null,
        totalPagesFound: pages.length,
        availablePageNames: pages.map((p) => p.name || p.id),
      };
    },
    CACHE_TTL.CONFIG // 30 min
  );
}

/**
 * Fetch the Instagram Business Account ID linked to a Facebook Page.
 * Cached for 30 minutes.
 *
 * @param {string} pageId
 * @param {string} pageToken
 * @param {object} [pageContext] - Optional context returned from getLinkedPage
 * @returns {Promise<string>} igBusinessId
 */
async function getIGBusinessId(pageId, pageToken, pageContext = null) {
  // 1. Direct explicit override from env
  const explicitIgId = getInstagramBusinessAccountId();
  if (explicitIgId) {
    return explicitIgId;
  }

  // 2. Fast-path: already resolved from getLinkedPage
  if (pageContext?.igBusinessId) {
    return pageContext.igBusinessId;
  }

  return cacheGetOrSet(
    `fb:igbiz:v2:${pageId}`,
    async () => {
      const res = await axios.get(`${FB_BASE}/${pageId}`, {
        params: { fields: "instagram_business_account,name", access_token: pageToken },
      });

      const igId = res.data?.instagram_business_account?.id;
      if (!igId) {
        const pageName = res.data?.name || pageContext?.pageName || pageId;
        const pageCountHint =
          pageContext?.availablePageNames && pageContext.availablePageNames.length > 1
            ? ` (${pageContext.totalPagesFound} pages checked: ${pageContext.availablePageNames.map((n) => `"${n}"`).join(", ")})`
            : ` (Page: "${pageName}")`;

        throw new Error(
          `No Instagram Business Account linked to this Facebook Page${pageCountHint}. ` +
          `In Facebook Page Settings → Linked Accounts → Instagram, connect an Instagram Professional (Business or Creator) account.`
        );
      }
      return igId;
    },
    CACHE_TTL.CONFIG
  );
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Fetch an Instagram profile + media feed via Business Discovery.
 *
 * Uses stale-while-revalidate so the user always gets a response instantly.
 *
 * @param {string} handle  – Instagram username (without @)
 * @param {string} shop    – mystore.myshopify.com (used for cache-key scoping)
 * @param {string} cursor  – Optional pagination cursor (after)
 * @returns {Promise<object|null>}  business_discovery data or null on error
 */
export async function fetchInstagramFeed(handle, shop, cursor = null) {
  const safeHandle = handle.replace("@", "").split("?")[0].trim().toLowerCase();
  // We include cursor in cache key to avoid collisions
  const cacheKey   = `ig:${shop}:${safeHandle}${cursor ? `:${cursor}` : ""}`;
  const fbToken    = getFacebookAccessToken();

  if (!fbToken) {
    throw new Error("FACEBOOK_ACCESS_TOKEN is not configured in environment variables.");
  }

  return cacheStaleWhileRevalidate(
    cacheKey,
    async () => {
      try {
        const pageInfo = await getLinkedPage(fbToken);
        const igBusinessId = await getIGBusinessId(pageInfo.pageId, pageInfo.pageToken, pageInfo);

        const mediaLimit = 50;
        const mediaParams = cursor ? `.after(${cursor}).limit(${mediaLimit})` : `.limit(${mediaLimit})`;
        const mediaQuery = `media${mediaParams}{${MEDIA_FIELDS}}`;
        const fields     = `business_discovery.fields(${PROFILE_FIELDS},${mediaQuery}).username(${safeHandle})`;

        const res = await axios.get(`${FB_BASE}/${igBusinessId}`, {
          params: { fields, access_token: fbToken },
        });

        const discovery = res.data?.business_discovery;
        if (!discovery) {
          console.warn(`[IG API] No discovery data for @${safeHandle}`);
          return null;
        }

        console.info(`[IG API] Fetched @${safeHandle} for ${shop} → ${discovery.media_count} posts`);
        return discovery;
      } catch (error) {
        console.warn(`[IG API] Fetch failed for @${safeHandle}: ${error.response?.data?.error?.message || error.message}`);
        return null;
      }
    },
    CACHE_TTL.INSTAGRAM,
    120
  );
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * AUTO-CRAWL: Fetch ALL Instagram media pages in one server-side call.
 *
 * This is the key to "fully automated" persistence — it runs on the server,
 * crawls every pagination cursor automatically, merges all results into one
 * JSON object, and returns it ready to save into Shopify metafields.
 *
 * No user scrolling required. One connect = all posts persisted.
 *
 * @param {string} handle
 * @param {string} shop
 * @param {number} maxPages – safety cap (default 10 = up to 500 posts)
 * @returns {Promise<object>} resolves with the crawled data, or throws a
 *   merchant-friendly Error describing why the connection failed
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function fetchAllInstagramMedia(handle, shop, maxPages = 10) {
  const safeHandle = handle.replace("@", "").split("?")[0].trim().toLowerCase();
  const fbToken = getFacebookAccessToken();

  if (!fbToken) {
    throw new Error("Instagram connection isn't configured for this store yet. Please contact support.");
  }

  let pageInfo;
  try {
    pageInfo = await getLinkedPage(fbToken);
  } catch (error) {
    console.error(`[IG AUTO-CRAWL] Facebook Page lookup failed for ${shop}:`, error.message);
    const fbError = error.response?.data?.error;
    if (fbError?.code === 190) {
      throw new Error("The app's Instagram connection token has expired or was invalidated. Please update FACEBOOK_ACCESS_TOKEN in your .env file.");
    }
    throw new Error(fbError?.message || error.message || "Instagram connection failed. Please verify the server access token.");
  }

  let igBusinessId;
  try {
    igBusinessId = await getIGBusinessId(pageInfo.pageId, pageInfo.pageToken, pageInfo);
  } catch (error) {
    console.error(`[IG AUTO-CRAWL] IG Business Account lookup failed for ${shop}:`, error.message);
    const fbError = error.response?.data?.error;
    if (fbError?.code === 190) {
      throw new Error("The app's Instagram connection token has expired or was invalidated. Please update FACEBOOK_ACCESS_TOKEN in your .env file.");
    }
    throw new Error(fbError?.message || error.message || "No Instagram Business account linked to the server account.");
  }

  try {
    let allMedia = [];
    let nextCursor = null;
    let profileData = null;
    let pagesFetched = 0;

    console.info(`[IG AUTO-CRAWL] Starting full crawl for @${safeHandle}...`);

    do {
      const mediaLimit = 50;
      const mediaParams = nextCursor
        ? `media.after(${nextCursor}).limit(${mediaLimit}){${MEDIA_FIELDS}}`
        : `media.limit(${mediaLimit}){${MEDIA_FIELDS}}`;

      const fields = `business_discovery.fields(${PROFILE_FIELDS},${mediaParams}).username(${safeHandle})`;

      const res = await axios.get(`${FB_BASE}/${igBusinessId}`, {
        params: { fields, access_token: fbToken },
      });

      const discoveryField = res.data?.business_discovery;

      // Graph API can return a 200 with a per-field error object instead of
      // throwing (e.g. target account isn't a Business/Creator account).
      if (discoveryField?.error) {
        throw Object.assign(new Error(discoveryField.error.message || "Business Discovery error"), {
          igError: discoveryField.error,
        });
      }

      if (!discoveryField) {
        if (!profileData) {
          // No data on the very first page → nothing usable was ever found,
          // this is NOT a successful empty connection.
          throw new Error(`No business_discovery data returned for @${safeHandle}`);
        }
        break; // ran out of pages on a later request — keep what we already have
      }

      const discovery = discoveryField;

      // Save profile data from first page
      if (!profileData) {
        profileData = {
          username: discovery.username,
          name: discovery.name,
          biography: discovery.biography,
          profile_picture_url: discovery.profile_picture_url,
          followers_count: discovery.followers_count,
          follows_count: discovery.follows_count,
          media_count: discovery.media_count,
        };
      }

      const pageMedia = discovery.media?.data || [];
      allMedia.push(...pageMedia);
      pagesFetched++;

      // Get next cursor if available
      nextCursor = discovery.media?.paging?.cursors?.after || null;
      const hasNext = !!discovery.media?.paging?.next;

      console.info(`[IG AUTO-CRAWL] Page ${pagesFetched}: +${pageMedia.length} posts (total: ${allMedia.length})`);

      if (!hasNext) break;
    } while (nextCursor && pagesFetched < maxPages);

    console.info(`[IG AUTO-CRAWL] Complete: ${allMedia.length} total posts from @${safeHandle}`);

    // Assemble the final unified object
    return {
      ...profileData,
      media: {
        data: allMedia,
        // No more paging - everything is stored
        paging: null,
      },
      _crawledAt: new Date().toISOString(),
      _totalPages: pagesFetched,
    };
  } catch (error) {
    console.error(
      `[IG AUTO-CRAWL] Failed for @${safeHandle} (${shop}):`,
      error.igError || error.response?.data?.error || error.message
    );
    throw new Error(classifyDiscoveryError(safeHandle, error));
  }
}

/**
 * Bulk-fetch Shopify products for a shop via the Admin GraphQL API.
 * Results are cached for CACHE_TTL.PRODUCTS seconds.
 *
 * @param {object}  admin  – authenticated Shopify admin client (from authenticate.admin)
 * @param {string}  shop   – mystore.myshopify.com
 * @param {number}  limit  – max number of products to return (default 50)
 * @returns {Promise<Array>}
 */
export async function fetchShopifyProducts(admin, shop, limit = 50) {
  const cacheKey = `shopify:products:${shop}`;

  return cacheGetOrSet(
    cacheKey,
    async () => {
      const res  = await admin.graphql(`
        query GetProducts($first: Int!) {
          products(first: $first) {
            edges {
              node {
                id
                title
                handle
                status
                totalInventory
                priceRangeV2 {
                  minVariantPrice { amount currencyCode }
                  maxVariantPrice { amount currencyCode }
                }
                images(first: 1) {
                  edges { node { url altText } }
                }
                updatedAt
              }
            }
          }
        }
      `, { variables: { first: limit } });

      const json     = await res.json();
      trackGraphQLResponse(shop, json);
      const products = json.data?.products?.edges?.map((e) => e.node) ?? [];
      console.info(`[Shopify] Fetched ${products.length} products for ${shop}`);
      return products;
    },
    CACHE_TTL.PRODUCTS
  );
}

/**
 * Bulk-fetch Shopify orders for a shop.
 * Results are cached for CACHE_TTL.ORDERS seconds.
 *
 * @param {object}  admin
 * @param {string}  shop
 * @param {number}  limit
 * @returns {Promise<Array>}
 */
export async function fetchShopifyOrders(admin, shop, limit = 50) {
  const cacheKey = `shopify:orders:${shop}`;

  return cacheGetOrSet(
    cacheKey,
    async () => {
      const res  = await admin.graphql(`
        query GetOrders($first: Int!) {
          orders(first: $first, sortKey: CREATED_AT, reverse: true) {
            edges {
              node {
                id
                name
                email
                createdAt
                totalPriceSet { shopMoney { amount currencyCode } }
                financialStatus
                fulfillmentStatus
                lineItems(first: 5) {
                  edges { node { title quantity } }
                }
              }
            }
          }
        }
      `, { variables: { first: limit } });

      const json   = await res.json();
      trackGraphQLResponse(shop, json);
      const orders = json.data?.orders?.edges?.map((e) => e.node) ?? [];
      console.info(`[Shopify] Fetched ${orders.length} orders for ${shop}`);
      return orders;
    },
    CACHE_TTL.ORDERS
  );
}

/**
 * Bulk-fetch Shopify customers.
 * Results are cached for CACHE_TTL.CUSTOMERS seconds.
 *
 * @param {object}  admin
 * @param {string}  shop
 * @param {number}  limit
 * @returns {Promise<Array>}
 */
export async function fetchShopifyCustomers(admin, shop, limit = 50) {
  const cacheKey = `shopify:customers:${shop}`;

  return cacheGetOrSet(
    cacheKey,
    async () => {
      const res  = await admin.graphql(`
        query GetCustomers($first: Int!) {
          customers(first: $first, sortKey: CREATED_AT, reverse: true) {
            edges {
              node {
                id
                displayName
                email
                phone
                createdAt
                numberOfOrders
                amountSpent { amount currencyCode }
              }
            }
          }
        }
      `, { variables: { first: limit } });

      const json      = await res.json();
      trackGraphQLResponse(shop, json);
      const customers = json.data?.customers?.edges?.map((e) => e.node) ?? [];
      console.info(`[Shopify] Fetched ${customers.length} customers for ${shop}`);
      return customers;
    },
    CACHE_TTL.CUSTOMERS
  );
}

/**
 * Fetch & cache the shop's saved AI-Instafeed metafield config.
 *
 * @param {object} admin
 * @param {string} shop
 * @returns {Promise<object|null>}
 */
export async function fetchShopConfig(admin, shop) {
  const cacheKey = `shopify:config:${shop}`;

  return cacheGetOrSet(
    cacheKey,
    async () => {
      const res  = await admin.graphql(`{
        shop {
          metafield(namespace: "ai_instafeed", key: "config") {
            value
          }
        }
      }`);
      const json = await res.json();
      trackGraphQLResponse(shop, json);
      const raw  = json.data?.shop?.metafield?.value;
      if (!raw) return null;

      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    CACHE_TTL.CONFIG
  );
}

/**
 * Fetch & cache the shop's saved Instagram feed data from metafield.
 *
 * @param {object} admin
 * @param {string} shop
 * @returns {Promise<object|null>}
 */
export async function fetchShopInstaData(admin, shop) {
  const cacheKey = `shopify:insta_data:${shop}`;

  return cacheGetOrSet(
    cacheKey,
    async () => {
      const res = await admin.graphql(`{
        shop {
          metafield(namespace: "ai_instafeed", key: "insta_data") {
            value
          }
        }
      }`);
      const json = await res.json();
      trackGraphQLResponse(shop, json);
      const raw = json.data?.shop?.metafield?.value;
      if (!raw) return null;

      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    CACHE_TTL.INSTAGRAM
  );
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Check if the shop has an active PRO subscription.
 * Results are cached for CACHE_TTL.CONFIG (30 min).
 *
 * @param {object} admin
 * @param {string} shop
 * @returns {Promise<boolean>}
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function checkProPlan(admin, shop) {
  const cacheKey = `shopify:is_pro:${shop}`;

  return cacheGetOrSet(
    cacheKey,
    async () => {
      try {
        const res = await admin.graphql(`{
          appInstallation {
            activeSubscriptions {
              name
              status
            }
          }
        }`);
        const json = await res.json();
        trackGraphQLResponse(shop, json);
        const subs = json.data?.appInstallation?.activeSubscriptions || [];
        // Any ACTIVE subscription starting with "Pro" or "Plus" counts as PRO
        return subs.some(s => s.status === "ACTIVE" && (s.name.includes("Pro") || s.name.includes("Plus")));
      } catch (e) {
        console.error(`[Billing] Failed to check status for ${shop}:`, e.message);
        return false;
      }
    },
    CACHE_TTL.CONFIG
  );
}

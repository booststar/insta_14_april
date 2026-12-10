/**
 * themeEmbed.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Detects whether the merchant has enabled the "Instafeed Activation" app
 * embed and placed the feed section in their live theme.
 *
 * Extracted from app/routes/app._index.jsx, which had grown past 6,800 lines
 * with this ~220-line server-only routine sitting in the middle of a React
 * component module.
 *
 * Works by reading theme assets over the Admin REST API (settings_data.json
 * and the JSON templates) and looking for blocks belonging to this app.
 */

import { cacheStaleWhileRevalidate, getCache } from "../cache.server.js";

/**
 * This theme app extension's uid.
 *
 * MUST match `uid` in extensions/instafeed-ui/shopify.extension.toml. It was
 * previously hardcoded inline here; it is now a single named constant with an
 * env override, so a uid change is one edit in one place instead of a silent
 * detection failure. Set THEME_EXTENSION_UUID to override without a deploy.
 */
export const THEME_EXTENSION_UUID =
  process.env.THEME_EXTENSION_UUID ||
  "eeecd3e9-ddb8-f1f8-6e66-ef13a12c0780e5eb934b";

/**
 * Additional block-type fragments that identify this app's blocks.
 *
 * Theme block `type` strings embed an app or extension identifier whose exact
 * shape varies by how the block was added, so detection matches on any known
 * fragment. "019d9e97" was previously an unexplained literal in the middle of
 * the matcher; it is a legacy extension-id prefix kept so that themes set up
 * under the older id keep being detected. Do not remove it without checking
 * real merchant themes first.
 */
export const EXTENSION_ID_FRAGMENTS = ["019d9e97"];

// ─────────────────────────────────────────────────────────────────────────────
// CACHED THEME EMBED & SECTION VERIFIER (LIVE THEME AUTO-RESOLUTION)
// ─────────────────────────────────────────────────────────────────────────────
export async function getCachedThemeEmbedStatus(shop, themeId, accessToken, clientId, forceFresh = false) {
  if (!accessToken) {
    return { dynamicAppEmbedEnabled: false, dynamicSections: { grid: false }, detectedExtensionUuid: null };
  }

  const performCheck = async () => {
    let resolvedThemeId = themeId;
    const apiVersion = "2024-01";
    const extUuid = THEME_EXTENSION_UUID;

    // 1. Resolve numeric theme ID if missing or "current"
    if (!resolvedThemeId || resolvedThemeId === "current") {
      try {
        const themesUrl = `https://${shop}/admin/api/${apiVersion}/themes.json`;
        const themesRes = await fetch(themesUrl, {
          headers: { "X-Shopify-Access-Token": accessToken },
        }).then((r) => r.json());
        const liveTheme = themesRes.themes?.find((t) => t.role === "main") || themesRes.themes?.[0];
        if (liveTheme) {
          resolvedThemeId = String(liveTheme.id);
        }
      } catch (e) {
        console.warn("[ThemeEmbed] Failed to resolve live theme ID:", e.message);
      }
    }

    if (!resolvedThemeId || resolvedThemeId === "current") {
      return { dynamicAppEmbedEnabled: false, dynamicSections: { grid: false }, detectedExtensionUuid: null };
    }

    let dynamicAppEmbedEnabled = false;
    let dynamicSections = {
      grid: false,
      homepage: false,
      product: false,
      page: false,
      collection: false,
    };
    let detectedExtensionUuid = null;

    try {
      const assetKeys = [
        "config/settings_data.json",
        "templates/index.json",
        "templates/product.json",
        "templates/page.json",
        "templates/collection.json",
      ];

      const assetPromises = assetKeys.map((key) => {
        const url = `https://${shop}/admin/api/${apiVersion}/themes/${resolvedThemeId}/assets.json?asset[key]=${encodeURIComponent(key)}`;
        return fetch(url, {
          headers: {
            "X-Shopify-Access-Token": accessToken,
            "Content-Type": "application/json",
          },
        })
          .then((res) => res.json())
          .catch(() => null);
      });

      const [settingsData, indexData, productData, pageData, collectionData] = await Promise.all(assetPromises);

      // ── A. Check App Embed in settings_data.json ──
      if (settingsData?.asset?.value) {
        try {
          const parsedSettings = JSON.parse(settingsData.asset.value);
          // Only inspect active theme configuration in current.blocks (and legacy current.app_embeds)
          // Presets must NEVER be inspected as they contain inactive theme defaults
          const activeBlocks = {
            ...(parsedSettings.current?.blocks || {}),
            ...(parsedSettings.current?.app_embeds || {}),
          };

          const matchingEmbedBlocks = [];
          for (const b of Object.values(activeBlocks)) {
            if (!b || !b.type) continue;
            const type = String(b.type).toLowerCase();
            const isInstafeed =
              type.includes("ai-instafeed") ||
              type.includes("ai_instafeed") ||
              type.includes("instafeed") ||
              (clientId && type.includes(clientId.toLowerCase())) ||
              type.includes(extUuid.toLowerCase()) ||
              EXTENSION_ID_FRAGMENTS.some((f) => type.includes(f));

            const isAppEmbed = type.includes("app-embed") || type.includes("app_embed");

            if (isInstafeed && isAppEmbed) {
              matchingEmbedBlocks.push(b);
              const parts = b.type.split("/");
              const lastPart = parts[parts.length - 1];
              if (lastPart && lastPart.length > 8) {
                detectedExtensionUuid = lastPart;
              }
            }
          }

          if (matchingEmbedBlocks.length > 0) {
            // An app embed is enabled ONLY if at least one matching block in current.blocks is not disabled
            dynamicAppEmbedEnabled = matchingEmbedBlocks.some(
              (b) => b.disabled !== true && b.disabled !== "true"
            );
          } else {
            dynamicAppEmbedEnabled = false;
          }
        } catch (e) {
          console.warn("[ThemeEmbed] Failed to parse settings_data.json:", e.message);
        }
      }

      // ── B. Check Feed Grid Section & App Blocks in Templates ──
      const templateEntries = [
        { key: "homepage", label: "Home page", data: indexData },
        { key: "product", label: "Product pages", data: productData },
        { key: "page", label: "Custom pages", data: pageData },
        { key: "collection", label: "Collection pages", data: collectionData },
      ];
      for (const { key, data: t } of templateEntries) {
        if (!t?.asset?.value) continue;
        try {
          const parsedTemplate = JSON.parse(t.asset.value);
          if (parsedTemplate.sections) {
            for (const sectionObj of Object.values(parsedTemplate.sections)) {
              if (sectionObj.disabled === true || sectionObj.disabled === "true") continue;

              const secType = String(sectionObj.type || "").toLowerCase();
              const isInstaSec =
                (secType.includes("instafeed") ||
                  secType.includes("ai-instafeed") ||
                  secType.includes("ai_instafeed") ||
                  (clientId && secType.includes(clientId.toLowerCase())) ||
                  secType.includes(extUuid.toLowerCase()) ||
                  (detectedExtensionUuid && secType.includes(detectedExtensionUuid.toLowerCase()))) &&
                secType.includes("feed-grid");

              if (isInstaSec) {
                dynamicSections.grid = true;
                dynamicSections[key] = true;
              }

              if (sectionObj.blocks) {
                for (const blockObj of Object.values(sectionObj.blocks)) {
                  if (blockObj.disabled === true || blockObj.disabled === "true") continue;
                  const blkType = String(blockObj.type || "").toLowerCase();
                  const isInstaBlk =
                    (blkType.includes("instafeed") ||
                      blkType.includes("ai-instafeed") ||
                      blkType.includes("ai_instafeed") ||
                      (clientId && blkType.includes(clientId.toLowerCase())) ||
                      blkType.includes(extUuid.toLowerCase()) ||
                      (detectedExtensionUuid && blkType.includes(detectedExtensionUuid.toLowerCase()))) &&
                    blkType.includes("feed-grid");

                  if (isInstaBlk) {
                    dynamicSections.grid = true;
                    dynamicSections[key] = true;
                  }
                }
              }
            }
          }
        } catch (err) {
          console.warn("[ThemeEmbed] Failed to parse template JSON:", err.message);
        }
      }
    } catch (e) {
      console.warn("[ThemeEmbed] Theme asset verification failed:", e.message);
    }

    const activeBlockLocations = [];
    if (dynamicSections.homepage) activeBlockLocations.push("Home page");
    if (dynamicSections.product) activeBlockLocations.push("Product pages");
    if (dynamicSections.page) activeBlockLocations.push("Custom pages");
    if (dynamicSections.collection) activeBlockLocations.push("Collection pages");

    return {
      dynamicAppEmbedEnabled,
      dynamicSections,
      dynamicSectionActive: !!dynamicSections.grid,
      activeBlockLocations,
      detectedExtensionUuid,
      themeId: resolvedThemeId,
      appEmbed: {
        name: "Instafeed Activation",
        handle: "app-embed",
        type: "Theme App Embed",
        enabled: dynamicAppEmbedEnabled,
        status: dynamicAppEmbedEnabled ? "enabled" : "disabled",
      },
      appBlock: {
        name: "Instafeed: Feed Grid",
        handle: "feed-grid",
        type: "Theme App Block",
        active: !!dynamicSections.grid,
        status: dynamicSections.grid ? "active" : "inactive",
        locations: activeBlockLocations,
      },
    };
  };

  const cacheKey = `theme_embed_status:${shop}:${themeId}`;
  if (forceFresh) {
    const freshResult = await performCheck();
    try {
      const cache = await getCache();
      await cache.set(cacheKey, freshResult, 600);
      if (freshResult.themeId && freshResult.themeId !== themeId) {
        await cache.set(`theme_embed_status:${shop}:${freshResult.themeId}`, freshResult, 600);
      }
    } catch {
      // Cache write is best-effort: on failure the next request just
      // recomputes. Never fail the check over a cache miss.
    }
    return freshResult;
  }

  const cached = await cacheStaleWhileRevalidate(cacheKey, performCheck, 600, 120);
  return cached || (await performCheck());
}


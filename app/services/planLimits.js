/**
 * planLimits.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Paid-plan entitlement enforcement.
 *
 * This is the single place that decides what a Starter-plan shop may use. It
 * is a PURE function that returns a new object and never touches its input.
 *
 * That purity is the fix for a real bug, not a style preference. The limits
 * used to be applied by mutating the config in place, inside the api/data
 * loader — and that config came straight from the cache, which returns the
 * stored object BY REFERENCE (see MemoryCache.get in cache.server.js). So
 * enforcement wrote Starter restrictions into the shared cached entry for the
 * whole 30-minute config TTL, which meant:
 *   • a merchant who upgraded kept seeing Starter limits until it expired, and
 *   • the admin UI, reading the same cache key, showed the merchant's own
 *     saved settings silently clamped (desktopLimit forced down to 12).
 *
 * Returning a fresh object makes that class of bug impossible to reintroduce.
 */

/** Maximum posts a Starter-plan shop may show on desktop. */
export const STARTER_MAX_DESKTOP_LIMIT = 12;

/**
 * Apply plan entitlements to a feed config.
 *
 * @param {object|null|undefined} config  raw config (never modified)
 * @param {boolean} isPro                 whether the shop is on a paid plan
 * @returns {object|null|undefined} a NEW config with limits applied; Pro
 *   shops get a structural copy with nothing changed. `null`/`undefined`
 *   inputs pass through unchanged.
 */
export function applyPlanLimits(config, isPro) {
  if (!config) return config;

  // Deep copy so neither the caller's object nor any cached object it may
  // alias can be affected by what follows.
  const next = structuredClone(config);

  if (isPro) return next;

  next.aiCommentModeration = false; // AI sentiment moderation is Pro-only

  if (next.postFeed) {
    next.postFeed.removeWatermark = false; // Watermark stays on Starter
    next.postFeed.load = false; // No infinite scroll
    next.postFeed.sortBy = "latest"; // No custom sort
    if (next.postFeed.desktopLimit > STARTER_MAX_DESKTOP_LIMIT) {
      next.postFeed.desktopLimit = STARTER_MAX_DESKTOP_LIMIT;
    }
  }

  if (next.stories) {
    next.stories.sortBy = "latest"; // No custom sort
  }

  return next;
}

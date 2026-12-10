/**
 * cronAuth.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared-secret authentication for scheduled-job endpoints.
 *
 * Extracted from api.cron.setup-reminder so it can be unit tested directly:
 * an auth check that sends email on success is exactly the kind of code that
 * should not be exercised only in production.
 */

import crypto from "node:crypto";

/**
 * Constant-time secret comparison.
 *
 * Both sides are SHA-256 hashed first so `timingSafeEqual` always receives
 * equal-length buffers — it throws on a length mismatch, and the length of a
 * rejected guess should not be observable anyway.
 *
 * @param {unknown} provided
 * @param {string} expected
 * @returns {boolean}
 */
export function secretMatches(provided, expected) {
  if (typeof provided !== "string" || provided.length === 0) return false;
  if (typeof expected !== "string" || expected.length === 0) return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Extract the presented secret from either supported header.
 *
 * @param {Request} request
 * @returns {string}
 */
export function presentedSecret(request) {
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i);
  if (bearer) return bearer[1].trim();
  return (request.headers.get("x-cron-secret") || "").trim();
}

/**
 * Authorize a scheduled-job request.
 *
 * Fails CLOSED when CRON_SECRET is unset: a missing environment variable must
 * never leave an endpoint that sends email publicly callable.
 *
 * @param {Request} request
 * @param {string|undefined} [expected]  defaults to process.env.CRON_SECRET
 * @returns {Response|null} a Response to return immediately, or null if authorized
 */
export function authorizeCron(request, expected = process.env.CRON_SECRET) {
  if (!expected) {
    console.error(
      "[cronAuth] CRON_SECRET is not configured; refusing to run. " +
        "Set CRON_SECRET in the environment to enable scheduled jobs."
    );
    return Response.json(
      { ok: false, error: "Endpoint not configured" },
      { status: 503 }
    );
  }

  if (!secretMatches(presentedSecret(request), expected)) {
    console.warn("[cronAuth] Rejected unauthorized request.");
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  return null;
}

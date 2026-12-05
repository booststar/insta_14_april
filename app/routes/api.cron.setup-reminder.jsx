/**
 * api.cron.setup-reminder.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Scheduled job endpoint: sends "finish setting up" reminder emails to
 * merchants who installed but never activated the theme embed.
 *
 * Security
 * ────────
 * This endpoint SENDS EMAIL to merchants, so it must never be publicly
 * callable: an open endpoint lets anyone spam every merchant on the platform
 * (and `?force=true` bypasses the per-shop throttle), which would quickly
 * destroy the sending domain's reputation.
 *
 * Access requires a shared secret in `CRON_SECRET`, supplied as either:
 *   Authorization: Bearer <CRON_SECRET>
 *   X-Cron-Secret: <CRON_SECRET>
 *
 * The comparison is constant-time. If `CRON_SECRET` is not configured the
 * endpoint fails CLOSED (503) rather than falling back to open access, so a
 * missing environment variable can never silently expose it.
 */

import crypto from "node:crypto";
import {
  checkAndSendAllSetupReminders,
  checkAndSendSetupReminderForShop,
} from "../utils/setupReminder.server";

/**
 * Constant-time secret comparison.
 *
 * Both sides are SHA-256 hashed first so that `timingSafeEqual` always gets
 * equal-length buffers — it throws on a length mismatch, and the length of a
 * rejected guess should not be observable anyway.
 */
function secretMatches(provided, expected) {
  if (typeof provided !== "string" || provided.length === 0) return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Extract the presented secret from either supported header. */
function presentedSecret(request) {
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i);
  if (bearer) return bearer[1].trim();
  return (request.headers.get("x-cron-secret") || "").trim();
}

/**
 * @returns {Response|null} a Response to return immediately, or null if authorized.
 */
function authorize(request) {
  const expected = process.env.CRON_SECRET;

  if (!expected) {
    console.error(
      "[api.cron.setup-reminder] CRON_SECRET is not configured; refusing to run. " +
        "Set CRON_SECRET in the environment to enable scheduled reminders."
    );
    return Response.json(
      { ok: false, error: "Endpoint not configured" },
      { status: 503 }
    );
  }

  if (!secretMatches(presentedSecret(request), expected)) {
    console.warn("[api.cron.setup-reminder] Rejected unauthorized request.");
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  return null;
}

async function run(request) {
  const denied = authorize(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const targetShop = url.searchParams.get("shop");
  const force = url.searchParams.get("force") === "true";

  if (targetShop) {
    const res = await checkAndSendSetupReminderForShop(targetShop, { force });
    return Response.json(res);
  }

  const result = await checkAndSendAllSetupReminders();
  return Response.json(result);
}

export async function loader({ request }) {
  return run(request);
}

export async function action({ request }) {
  return run(request);
}

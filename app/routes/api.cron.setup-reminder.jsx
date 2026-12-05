/**
 * api.cron.setup-reminder.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Scheduled job endpoint: sends "finish setting up" reminder emails to
 * merchants who installed but never activated the theme embed, then runs
 * table housekeeping.
 *
 * Security
 * ────────
 * This endpoint SENDS EMAIL, so it must never be publicly callable: an open
 * endpoint lets anyone spam every merchant on the platform (and ?force=true
 * bypasses the per-shop throttle), which would quickly destroy the sending
 * domain's reputation.
 *
 * Access requires the CRON_SECRET shared secret, as either:
 *   Authorization: Bearer <CRON_SECRET>
 *   X-Cron-Secret: <CRON_SECRET>
 *
 * See app/utils/cronAuth.server.js — constant-time comparison, and fails
 * CLOSED (503) when CRON_SECRET is unset.
 */

import {
  checkAndSendAllSetupReminders,
  checkAndSendSetupReminderForShop,
} from "../utils/setupReminder.server";
import { pruneWebhookEvents } from "../utils/maintenance.server.js";
import { authorizeCron } from "../utils/cronAuth.server.js";

async function run(request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const targetShop = url.searchParams.get("shop");
  const force = url.searchParams.get("force") === "true";

  if (targetShop) {
    const res = await checkAndSendSetupReminderForShop(targetShop, { force });
    return Response.json(res);
  }

  const result = await checkAndSendAllSetupReminders();

  // Piggyback housekeeping on this already-scheduled, already-authenticated
  // job rather than requiring a second cron entry. Never throws.
  const pruned = await pruneWebhookEvents();

  return Response.json({ ...result, pruned });
}

export async function loader({ request }) {
  return run(request);
}

export async function action({ request }) {
  return run(request);
}

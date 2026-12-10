/**
 * api.cron.token-health.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Scheduled health check for the app-level Instagram/Facebook credential.
 *
 * Why
 * ───
 * Every merchant's feed is crawled with ONE app-owned token. In December 2026
 * that token was rejected by Facebook for weeks: `/me/accounts` returned 400,
 * api.data.jsx logged it on every single request, the storefront swallowed the
 * error, and the first anyone knew of it was a merchant reporting a blank
 * feed. 150+ stores, one credential, no alarm.
 *
 * This endpoint is the alarm. Point a scheduler at it daily.
 *
 * Status codes are chosen so an uptime monitor can alert without parsing the
 * body:
 *   200  ok
 *   200  warning   (works, but expiring — body carries the detail)
 *   503  failing   (feeds are broken or about to be)
 *
 * Security
 * ────────
 * Requires CRON_SECRET, as either header:
 *   Authorization: Bearer <CRON_SECRET>
 *   X-Cron-Secret: <CRON_SECRET>
 *
 * It is gated for two reasons: it can send email, and its body describes the
 * app's credential posture (type, scopes, expiry) — useful to an attacker
 * deciding whether to wait. Like the other cron route it fails CLOSED when
 * CRON_SECRET is unset.
 *
 * Query params
 * ────────────
 *   ?alert=false   run the check, send no email (safe for manual polling)
 *   ?warnDays=N    override the escalation threshold (default 14)
 */

import { authorizeCron } from "../utils/cronAuth.server.js";
import { checkTokenHealth, formatAlert, DEFAULT_WARN_DAYS } from "../utils/tokenHealth.server.js";
import { sendOpsAlertEmail } from "../utils/email.server.js";

async function run(request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const alertEnabled = url.searchParams.get("alert") !== "false";
  const parsedWarnDays = Number.parseInt(url.searchParams.get("warnDays") || "", 10);
  const warnDays = Number.isFinite(parsedWarnDays) ? parsedWarnDays : DEFAULT_WARN_DAYS;

  const health = await checkTokenHealth({ warnDays });

  // Log every run, not just the bad ones: "the check ran and was fine" is the
  // record that tells you the monitor itself is alive.
  const summary = `[TokenHealth] ${health.status}` +
    (health.reasons.length ? ` — ${health.reasons.join("; ")}` : "");
  if (health.status === "ok") console.info(summary);
  else console.error(summary);

  let alert = { attempted: false };
  if (alertEnabled && health.status !== "ok") {
    const { subject, body } = formatAlert(health);
    const res = await sendOpsAlertEmail({
      subject,
      body,
      // Separate throttle keys so a warning cannot suppress a later failure.
      emailType: `ops_token_health_${health.status}`,
      throttleHours: 24,
    });
    alert = { attempted: true, ...res };
  }

  return Response.json(
    { ...health, alert },
    { status: health.status === "failing" ? 503 : 200 }
  );
}

export async function loader({ request }) {
  return run(request);
}

export async function action({ request }) {
  return run(request);
}

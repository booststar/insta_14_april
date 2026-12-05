/**
 * maintenance.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Housekeeping that keeps unbounded tables from growing forever.
 *
 * Invoked from the scheduled api/cron/setup-reminder endpoint, which already
 * runs on a timer and is guarded by CRON_SECRET.
 */

import prisma from "../db.server.js";

/** Dedupe rows are only useful for as long as Shopify may retry a delivery. */
const DEDUPE_RETENTION_DAYS = 7;

/**
 * Uninstall markers are retained far longer than other rows.
 *
 * They do double duty: they de-duplicate retried app/uninstalled deliveries,
 * AND afterAuth reads them to decide whether an install is a RE-install (so it
 * can send "welcome back" instead of "welcome"). Pruning them at 7 days like
 * everything else would silently turn returning merchants back into
 * first-timers, so they get a realistic reinstall window instead.
 */
const UNINSTALL_RETENTION_DAYS = 90;

const UNINSTALL_TOPIC = "app/uninstalled";

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

/**
 * Delete WebhookEvent rows that are past their usefulness.
 *
 * The schema has promised this since the table was introduced
 * ("Rows can be pruned after 7 days") but nothing ever did it, so the table
 * grew by one row per webhook delivery forever.
 *
 * @returns {Promise<{ dedupe: number, uninstall: number }>} rows deleted
 */
export async function pruneWebhookEvents() {
  try {
    const [dedupe, uninstall] = await prisma.$transaction([
      prisma.webhookEvent.deleteMany({
        where: {
          topic: { not: UNINSTALL_TOPIC },
          processedAt: { lt: daysAgo(DEDUPE_RETENTION_DAYS) },
        },
      }),
      prisma.webhookEvent.deleteMany({
        where: {
          topic: UNINSTALL_TOPIC,
          processedAt: { lt: daysAgo(UNINSTALL_RETENTION_DAYS) },
        },
      }),
    ]);

    if (dedupe.count || uninstall.count) {
      console.info(
        `[maintenance] Pruned WebhookEvent: ${dedupe.count} dedupe row(s) older ` +
          `than ${DEDUPE_RETENTION_DAYS}d, ${uninstall.count} uninstall marker(s) ` +
          `older than ${UNINSTALL_RETENTION_DAYS}d.`
      );
    }

    return { dedupe: dedupe.count, uninstall: uninstall.count };
  } catch (err) {
    // Housekeeping must never fail the job that called it.
    console.warn("[maintenance] pruneWebhookEvents failed:", err.message);
    return { dedupe: 0, uninstall: 0 };
  }
}

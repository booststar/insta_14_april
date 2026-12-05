/**
 * webhooks.shop.redact.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * GDPR mandatory compliance webhook.
 *
 * Shopify sends this 48 hours after a shop uninstalls the app. We must erase
 * every record we hold for that shop.
 *
 * Everything this app persists is shop-scoped (see prisma/schema.prisma):
 *   • Session      – offline access tokens
 *   • EmailLog     – merchant email address + delivery/open/click history
 *   • FeedMetric   – daily aggregate view/click counters
 *   • WebhookEvent – webhook delivery de-duplication records
 *
 * Shop config and Instagram data live in Shopify metafields, which Shopify
 * deletes with the shop itself, so there is nothing for us to erase there.
 */

import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  try {
    const [emailLogs, feedMetrics, webhookEvents, sessions] = await prisma.$transaction([
      prisma.emailLog.deleteMany({ where: { shop } }),
      prisma.feedMetric.deleteMany({ where: { shop } }),
      prisma.webhookEvent.deleteMany({ where: { shop } }),
      prisma.session.deleteMany({ where: { shop } }),
    ]);

    console.log(
      `[shop/redact] Erased data for ${shop}: ` +
        `${emailLogs.count} email log(s), ${feedMetrics.count} metric(s), ` +
        `${webhookEvents.count} webhook event(s), ${sessions.count} session(s).`
    );
  } catch (error) {
    // Returning a non-2xx makes Shopify retry, which is what we want when the
    // erasure genuinely failed — the request must not be silently dropped.
    console.error(`[shop/redact] Failed to erase data for ${shop}:`, error);
    return new Response("Erasure failed", { status: 500 });
  }

  return new Response(null, { status: 200 });
};

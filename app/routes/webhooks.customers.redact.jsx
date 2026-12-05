/**
 * webhooks.customers.redact.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * GDPR mandatory compliance webhook.
 *
 * Shopify sends this when a merchant (or the customer) requests erasure of a
 * specific customer's personal data.
 *
 * This app stores NO customer-identifiable data. Every persisted model is
 * shop-scoped (Session, EmailLog, FeedMetric, WebhookEvent — see
 * prisma/schema.prisma):
 *   • EmailLog holds the MERCHANT's email address, not customers'.
 *   • FeedMetric holds daily per-shop aggregate counters only. Storefront
 *     analytics are recorded as totals and are never keyed to a customer,
 *     session, IP or device.
 *
 * There is therefore nothing to erase. We log the request for our own audit
 * trail and acknowledge it, as Shopify requires.
 *
 * ⚠️  If customer-level data is ever introduced (e.g. per-visitor analytics,
 *     tagged UGC submissions, saved carts), the erasure must be implemented
 *     HERE before that feature ships.
 */

import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  const customerId = payload?.customer?.id ?? "unknown";

  console.log(
    `Received ${topic} webhook for ${shop} (customer ${customerId}): ` +
      `no customer-identifiable data is stored by this app, nothing to erase.`
  );

  return new Response(null, { status: 200 });
};

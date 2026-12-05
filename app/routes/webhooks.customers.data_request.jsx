/**
 * webhooks.customers.data_request.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * GDPR mandatory compliance webhook.
 *
 * Shopify sends this when a customer exercises their right of access. The app
 * must hand the merchant whatever personal data it holds on that customer,
 * within 30 days.
 *
 * This app stores NO customer-identifiable data — every persisted model is
 * shop-scoped (Session, EmailLog, FeedMetric, WebhookEvent; see
 * prisma/schema.prisma). Storefront analytics are daily per-shop aggregates
 * with no customer, session, IP or device identifier attached.
 *
 * There is consequently no data to disclose, so acknowledging the request
 * satisfies the obligation.
 *
 * ⚠️  If customer-level data is ever introduced, the disclosure must be
 *     implemented HERE before that feature ships.
 */

import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  const customerId = payload?.customer?.id ?? "unknown";

  console.log(
    `Received ${topic} webhook for ${shop} (customer ${customerId}): ` +
      `no customer-identifiable data is stored by this app, nothing to disclose.`
  );

  return new Response(null, { status: 200 });
};

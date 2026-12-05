/**
 * webhooks.app.uninstalled.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Handles app/uninstalled.
 *
 * Responsibilities
 * ────────────────
 *  1. De-duplicate: Shopify retries deliveries, so we record the real
 *     `X-Shopify-Webhook-Id` and skip anything we've already processed.
 *  2. Record the uninstall (afterAuth reads this to detect re-installations).
 *  3. Delete the shop's sessions.
 *  4. Send the recovery / reinstall-invitation email — AFTER responding.
 *
 * Why the email is not awaited
 * ────────────────────────────
 * Shopify expects a response within ~5 seconds and retries if it doesn't get
 * one. Awaiting SMTP here meant a slow mail server blew the timeout, which
 * triggered a retry, which sent the merchant ANOTHER email — the previous code
 * also used a `Date.now()`-based webhook id, so the de-duplication table could
 * never catch the retry. We now respond immediately and send in the background.
 */

import { authenticate } from "../shopify.server";
import db from "../db.server";
import { sendUninstallEmail } from "../utils/email.server";
import { maskEmail } from "../utils/redact.server.js";

export const action = async ({ request }) => {
  const { shop, session, topic, payload, webhookId } =
    await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop} (webhook ${webhookId})`);

  try {
    // ── 1. De-duplicate on the real webhook id ────────────────────────────
    // `create` on the unique `webhookId` column is the atomic claim: if a
    // concurrent or retried delivery already inserted it, this throws P2002
    // and we know not to repeat the side effects.
    try {
      await db.webhookEvent.create({
        data: { webhookId, topic: "app/uninstalled", shop },
      });
    } catch (err) {
      if (err?.code === "P2002") {
        console.log(
          `[Uninstall] Webhook ${webhookId} for ${shop} already processed; skipping.`
        );
        return new Response(null, { status: 200 });
      }
      throw err;
    }

    // ── 2. Clean up sessions for the uninstalled shop ─────────────────────
    await db.session.deleteMany({ where: { shop } });

    // ── 3. Send the recovery email without blocking the response ──────────
    const merchantEmail = payload?.email || session?.email;
    const shopName = payload?.name || shop;

    if (merchantEmail) {
      // Deliberately not awaited: see the note in the file header.
      sendUninstallEmail({ to: merchantEmail, shop, shopName })
        .then(() =>
          console.log(`[Uninstall] Recovery email sent to ${maskEmail(merchantEmail)} for ${shop}`)
        )
        .catch((err) =>
          console.warn(
            `[Uninstall] Recovery email failed for ${shop}:`,
            err?.message || err
          )
        );
    }
  } catch (error) {
    // Swallow: a failure here must not cause Shopify to retry the uninstall
    // and duplicate the side effects. The error is logged for follow-up.
    console.error(`[Webhook Error] Failed processing uninstall for ${shop}:`, error);
  }

  return new Response(null, { status: 200 });
};

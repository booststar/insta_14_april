/**
 * api.analytics.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Storefront analytics endpoint to track feed impressions (views) and
 * shoppable product pin clicks.
 *
 * Security
 * ────────
 * Reached exclusively through the Shopify App Proxy at
 * `/apps/instafeed/analytics` (see [app_proxy] in shopify.app.toml and
 * ANALYTICS_URL in instafeed-front.js). Shopify signs the forwarded query
 * string, and `authenticate.public.appProxy` verifies that signature.
 *
 * The shop is therefore taken from the VERIFIED proxy session and never from
 * the request body or query string. A caller-supplied `shop` would let anyone
 * inflate any merchant's metrics and create unbounded FeedMetric rows for
 * arbitrary shop names.
 *
 * Because the proxy makes these requests same-origin with the storefront,
 * no CORS headers are needed.
 */

import { authenticate } from "../shopify.server.js";
import prisma from "../db.server.js";

// Only these event names are ever persisted; anything else is rejected so a
// caller can't create arbitrary columns' worth of junk or probe the handler.
const ALLOWED_EVENTS = new Set(["view", "click"]);

/** Resolve the shop from the HMAC-verified app-proxy session, or null. */
async function resolveShop(request) {
  try {
    const { session } = await authenticate.public.appProxy(request);
    return session?.shop ?? null;
  } catch {
    // appProxy throws a Response on an invalid/absent signature.
    return null;
  }
}

async function handle(request, eventFromBody) {
  const shop = await resolveShop(request);
  if (!shop) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const rawEvent = eventFromBody ?? url.searchParams.get("event") ?? "view";
  const event = String(rawEvent).trim().toLowerCase();

  if (!ALLOWED_EVENTS.has(event)) {
    return Response.json({ ok: false, error: "Unknown event" }, { status: 400 });
  }

  await recordEvent(shop, event);
  return Response.json({ ok: true });
}

export const loader = async ({ request }) => handle(request, null);

export const action = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  // The event name may arrive in a JSON body (sendBeacon / fetch) or as a
  // form field. The `shop` field some clients also send is deliberately
  // ignored in favour of the verified session.
  let eventFromBody = null;
  try {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("form")) {
      const formData = await request.formData();
      eventFromBody = formData.get("event");
    } else {
      const text = await request.text();
      if (text) {
        try {
          eventFromBody = JSON.parse(text)?.event ?? null;
        } catch {
          // Malformed body: fall back to the query string.
        }
      }
    }
  } catch {
    // Unreadable body: fall back to the query string.
  }

  return handle(request, eventFromBody);
};

async function recordEvent(shop, event) {
  try {
    const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
    const isClick = event === "click";

    await prisma.feedMetric.upsert({
      where: { shop_date: { shop, date: today } },
      update: {
        views: isClick ? undefined : { increment: 1 },
        clicks: isClick ? { increment: 1 } : undefined,
      },
      create: {
        shop,
        date: today,
        views: isClick ? 0 : 1,
        clicks: isClick ? 1 : 0,
      },
    });
  } catch (err) {
    console.error("[api.analytics] Error recording event:", err.message);
  }
}

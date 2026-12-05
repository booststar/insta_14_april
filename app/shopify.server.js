import "@shopify/shopify-app-react-router/adapters/node";
import dns from "node:dns";
try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  // setDefaultResultOrder is unavailable on some Node builds; the platform
  // default order is an acceptable fallback.
}
import {
  ApiVersion,
  AppDistribution,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";
import { sendWelcomeEmail, sendReinstallEmail } from "./utils/email.server";
import { maskEmail } from "./utils/redact.server.js";

/**
 * Read a required environment variable, failing loudly if it is missing.
 *
 * These used to fall back to `""`. An empty API secret does not fail at
 * startup — it fails later, as every HMAC comparison silently not matching,
 * which presents as "OAuth is broken" or "webhooks don't arrive" rather than
 * "you forgot an environment variable". Crashing at boot is far cheaper to
 * diagnose than a running app that rejects every signature.
 *
 * @param {string} name
 * @returns {string}
 */
function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `[config] Missing required environment variable ${name}. ` +
        `See .env.example. The app cannot authenticate requests without it.`
    );
  }
  return value;
}

const shopify = shopifyApp({
  apiKey: requireEnv("SHOPIFY_API_KEY"),
  apiSecretKey: requireEnv("SHOPIFY_API_SECRET"),
  apiVersion: ApiVersion.October25,
  scopes: process.env.SCOPES?.split(","),
  appUrl: requireEnv("SHOPIFY_APP_URL"),
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  webhooks: {
    CUSTOMERS_DATA_REQUEST: {
      deliveryMethod: "http",
      callbackUrl: "/webhooks/customers/data_request",
    },
    CUSTOMERS_REDACT: {
      deliveryMethod: "http",
      callbackUrl: "/webhooks/customers/redact",
    },
    SHOP_REDACT: {
      deliveryMethod: "http",
      callbackUrl: "/webhooks/shop/redact",
    },
  },

  billing: {
    "Pro Monthly": {
      lineItems: [
        {
          planType: "RECURRING",
          amount: 4.99,
          currencyCode: "USD",
          interval: "EVERY_30_DAYS",
          trialDays: 3,
        },
      ],
      replacementBehavior: "APPLY_IMMEDIATELY",
    },
  },
  future: {
    expiringOfflineAccessTokens: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
  hooks: {
    // Kept synchronous and cheap: anything awaited here delays the merchant's
    // post-install redirect. The welcome/reinstall email involves a GraphQL
    // round-trip plus SMTP, so it runs in the background — a slow mail server
    // must never stall the OAuth flow at the merchant's first impression.
    afterAuth: async ({ admin, session }) => {
      sendPostInstallEmail({ admin, session }).catch((error) => {
        console.error("Failed to process welcome/reinstall email in afterAuth:", error);
      });
    },
  },
});

/**
 * Sends the welcome (first install) or welcome-back (reinstall) email.
 *
 * Runs detached from `afterAuth`; every failure path is logged rather than
 * thrown, because nothing here should affect whether the install succeeded.
 */
async function sendPostInstallEmail({ admin, session }) {
  try {
    // Fetch shop details to get the registered email and store info
    const response = await admin.graphql(
      `#graphql
      query {
        shop {
          name
          email
          myshopifyDomain
        }
      }`
    );
    const { data } = await response.json();
    
    const shopEmail = data?.shop?.email;
    const shopName = data?.shop?.name || session.shop;
    const myshopifyDomain = data?.shop?.myshopifyDomain || session.shop;
  
    if (shopEmail) {
      // Check if this store has uninstalled before
      const previousUninstall = await prisma.webhookEvent.findFirst({
        where: {
          shop: session.shop,
          topic: "app/uninstalled",
        },
      });
  
      if (previousUninstall) {
        // Re-installation detected: Send Welcome Back email
        await sendReinstallEmail({
          to: shopEmail,
          shop: session.shop,
          shopName,
          myshopifyDomain,
        });
        // Clean up previous uninstall record
        await prisma.webhookEvent.deleteMany({
          where: {
            shop: session.shop,
            topic: "app/uninstalled",
          },
        }).catch(() => {});
        console.log(`[Email] Reinstall welcome-back email sent to ${maskEmail(shopEmail)} for ${session.shop}`);
      } else {
        // First time installation: Send standard welcome email
        await sendWelcomeEmail({
          to: shopEmail,
          shop: session.shop,
          shopName,
          myshopifyDomain,
        });
        console.log(`[Email] First-time Welcome email sent to ${maskEmail(shopEmail)} for ${session.shop}`);
      }
    }
  } catch (error) {
    console.error("Failed to process welcome/reinstall email in afterAuth:", error);
  }
}

export default shopify;
export const apiVersion = ApiVersion.October25;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;

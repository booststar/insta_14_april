/**
 * tokenHealth.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Health check for the app-level Facebook/Instagram credential.
 *
 * Why this exists
 * ───────────────
 * Every merchant's feed is read through ONE app-owned Facebook token
 * (see getFacebookAccessToken in app/instagramApi.server.js). When that single
 * credential dies, every store's feed goes blank at the same time — and in
 * December 2026 that is exactly what happened: `/me/accounts` returned 400 for
 * weeks, api.data.jsx logged the failure on every request, and nobody found
 * out until a merchant reported it. The storefront swallowed the error, so
 * there was nothing to see in a browser either.
 *
 * A log line nobody reads is not monitoring. This module turns that failure
 * into something a scheduler can detect BEFORE the feeds empty.
 *
 * Two kinds of expiry, and the second one is the trap
 * ───────────────────────────────────────────────────
 *   • expires_at            — the token's own lifetime. A long-lived or system
 *                             user token reports 0, meaning "never".
 *   • data_access_expires_at — a SEPARATE 90-day window. When it lapses the
 *                             token still reports is_valid: true, but Graph
 *                             API calls start failing. A token that says it
 *                             never expires can still stop working.
 *
 * So this checks both, and warns while there is still time to act.
 *
 * Nothing here returns or logs token material.
 */

import { getFacebookAccessToken } from "../instagramApi.server.js";

const FB_BASE = "https://graph.facebook.com/v21.0";

/** Days of remaining data access below which we escalate to a warning. */
export const DEFAULT_WARN_DAYS = 14;

/**
 * Scopes the app actually relies on.
 *
 * getLinkedPage needs pages_show_list to enumerate Pages; getIGBusinessId
 * needs business_management to resolve the linked IG account; the
 * business_discovery crawl needs instagram_basic. A token missing any of
 * these authenticates fine and then fails at the call site, which is the
 * confusing kind of broken.
 */
export const REQUIRED_SCOPES = [
  "pages_show_list",
  "business_management",
  "instagram_basic",
];

/**
 * Whole days from `now` until a Unix-seconds timestamp.
 *
 * @param {number} unixSeconds  0 or falsy means "never expires"
 * @param {number} nowMs
 * @returns {number|null} null when there is no expiry
 */
export function daysUntil(unixSeconds, nowMs) {
  if (!unixSeconds) return null;
  return Math.floor((unixSeconds * 1000 - nowMs) / 86400000);
}

/**
 * Which REQUIRED_SCOPES are absent from a granted-scope list.
 *
 * @param {string[]|undefined} granted
 * @returns {string[]}
 */
export function missingScopes(granted) {
  const have = new Set(granted || []);
  return REQUIRED_SCOPES.filter((s) => !have.has(s));
}

/**
 * Decide an overall status from already-gathered facts.
 *
 * Kept pure and separate from the network calls so the escalation rules can be
 * unit tested — the whole point of this module is that it behaves correctly on
 * the day it is needed, and that day cannot be rehearsed in production.
 *
 * @param {object} facts
 * @param {boolean} facts.tokenPresent
 * @param {boolean} facts.isValid            debug_token's verdict
 * @param {boolean} facts.pagesCallSucceeded the real /me/accounts call
 * @param {number}  facts.pagesWithInstagram
 * @param {number|null} facts.dataAccessDays from daysUntil()
 * @param {number|null} facts.expiresDays    from daysUntil()
 * @param {string[]} facts.missing           from missingScopes()
 * @param {number} [facts.warnDays]
 * @returns {{status: "ok"|"warning"|"failing", reasons: string[]}}
 */
export function deriveTokenStatus({
  tokenPresent,
  isValid,
  pagesCallSucceeded,
  pagesWithInstagram,
  dataAccessDays,
  expiresDays,
  missing,
  warnDays = DEFAULT_WARN_DAYS,
}) {
  const reasons = [];

  // Hard failures: the feed cannot be crawled right now.
  if (!tokenPresent) {
    return { status: "failing", reasons: ["FACEBOOK_ACCESS_TOKEN is not set"] };
  }
  if (!isValid) {
    reasons.push("Facebook reports the token is not valid");
  }
  if (!pagesCallSucceeded) {
    reasons.push("/me/accounts did not succeed — this is the call that breaks the crawl");
  }
  if (pagesCallSucceeded && pagesWithInstagram === 0) {
    reasons.push("No Facebook Page has an Instagram business account linked");
  }
  if (missing.length) {
    reasons.push(`Missing required scopes: ${missing.join(", ")}`);
  }
  if (reasons.length) return { status: "failing", reasons };

  // Working, but on a clock.
  if (dataAccessDays !== null && dataAccessDays <= warnDays) {
    reasons.push(
      dataAccessDays < 0
        ? "Data access has already lapsed; calls will fail even though the token looks valid"
        : `Data access expires in ${dataAccessDays} day(s) — the token will keep reporting valid and still stop working`
    );
  }
  if (expiresDays !== null && expiresDays <= warnDays) {
    reasons.push(`Token expires in ${expiresDays} day(s)`);
  }
  if (reasons.length) return { status: "warning", reasons };

  return { status: "ok", reasons: [] };
}

/**
 * Gather the facts from Facebook. Network-bound; no decisions made here.
 *
 * Deliberately makes the SAME /me/accounts call that the crawl makes, rather
 * than trusting debug_token alone: the December outage had a token that
 * debug_token would likely have accepted while /me/accounts returned 400. The
 * only reliable probe is the call that actually failed.
 *
 * @param {object} [opts]
 * @param {typeof fetch} [opts.fetchImpl]  injectable for tests
 * @param {string} [opts.token]            defaults to the configured token
 * @returns {Promise<object>} raw facts, no token material
 */
export async function gatherTokenFacts({ fetchImpl = fetch, token } = {}) {
  const t = token ?? getFacebookAccessToken();
  if (!t) {
    return {
      tokenPresent: false,
      isValid: false,
      pagesCallSucceeded: false,
      pagesWithInstagram: 0,
      pagesTotal: 0,
      dataAccessExpiresAt: 0,
      expiresAt: 0,
      scopes: [],
      tokenType: null,
      probeError: "FACEBOOK_ACCESS_TOKEN is not set",
    };
  }

  const q = encodeURIComponent(t);
  let debug = {};
  let probeError = null;

  try {
    const r = await fetchImpl(`${FB_BASE.replace("/v21.0", "")}/debug_token?input_token=${q}&access_token=${q}`);
    const j = await r.json();
    debug = j?.data || {};
    if (j?.error) probeError = j.error.message;
  } catch (e) {
    probeError = e?.message || "debug_token request threw";
  }

  let pagesCallSucceeded = false;
  let pagesTotal = 0;
  let pagesWithInstagram = 0;

  try {
    const r = await fetchImpl(
      `${FB_BASE}/me/accounts?fields=id,instagram_business_account&access_token=${q}`
    );
    const j = await r.json();
    if (j?.error) {
      probeError = probeError || `/me/accounts: ${j.error.message}`;
    } else {
      pagesCallSucceeded = true;
      const pages = j?.data || [];
      pagesTotal = pages.length;
      pagesWithInstagram = pages.filter((p) => p?.instagram_business_account?.id).length;
    }
  } catch (e) {
    probeError = probeError || `/me/accounts threw: ${e?.message}`;
  }

  return {
    tokenPresent: true,
    isValid: Boolean(debug.is_valid),
    pagesCallSucceeded,
    pagesWithInstagram,
    pagesTotal,
    dataAccessExpiresAt: debug.data_access_expires_at || 0,
    expiresAt: debug.expires_at || 0,
    scopes: debug.scopes || [],
    tokenType: debug.type || null,
    probeError,
  };
}

/**
 * Full health check: gather, decide, and describe.
 *
 * @param {object} [opts]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {number} [opts.nowMs]
 * @param {number} [opts.warnDays]
 * @returns {Promise<object>} safe to log and to return over HTTP
 */
export async function checkTokenHealth({ fetchImpl, nowMs = Date.now(), warnDays = DEFAULT_WARN_DAYS, token } = {}) {
  const facts = await gatherTokenFacts({ fetchImpl, token });
  const dataAccessDays = daysUntil(facts.dataAccessExpiresAt, nowMs);
  const expiresDays = daysUntil(facts.expiresAt, nowMs);
  const missing = facts.tokenPresent ? missingScopes(facts.scopes) : [];

  const { status, reasons } = deriveTokenStatus({
    tokenPresent: facts.tokenPresent,
    isValid: facts.isValid,
    pagesCallSucceeded: facts.pagesCallSucceeded,
    pagesWithInstagram: facts.pagesWithInstagram,
    dataAccessDays,
    expiresDays,
    missing,
    warnDays,
  });

  return {
    status,
    reasons,
    checkedAt: new Date(nowMs).toISOString(),
    tokenType: facts.tokenType,
    tokenPresent: facts.tokenPresent,
    isValid: facts.isValid,
    pagesCallSucceeded: facts.pagesCallSucceeded,
    pagesTotal: facts.pagesTotal,
    pagesWithInstagram: facts.pagesWithInstagram,
    dataAccessExpiresIn: dataAccessDays,
    expiresIn: expiresDays,
    missingScopes: missing,
    probeError: facts.probeError,
  };
}

/**
 * Human-readable alert body. Plain text on purpose: this goes to whoever
 * operates the app, not to a merchant.
 *
 * @param {object} health  the result of checkTokenHealth
 * @returns {{subject: string, body: string}}
 */
export function formatAlert(health) {
  const subject =
    health.status === "failing"
      ? "[AI Instafeed] Instagram credential is FAILING — all stores affected"
      : "[AI Instafeed] Instagram credential needs attention";

  const lines = [
    health.status === "failing"
      ? "The app-level Facebook token is not working. Every merchant's feed is"
      : "The app-level Facebook token still works, but not for long.",
    health.status === "failing"
      ? "served from one credential, so this affects ALL stores, not one."
      : "",
    "",
    "Reasons:",
    ...health.reasons.map((r) => `  - ${r}`),
    "",
    `Checked at            : ${health.checkedAt}`,
    `Token type            : ${health.tokenType || "unknown"}`,
    `debug_token is_valid  : ${health.isValid}`,
    `/me/accounts call     : ${health.pagesCallSucceeded ? "succeeded" : "FAILED"}`,
    `Pages / with IG linked: ${health.pagesTotal} / ${health.pagesWithInstagram}`,
    `Token expires in      : ${health.expiresIn === null ? "never" : `${health.expiresIn} day(s)`}`,
    `Data access expires in: ${health.dataAccessExpiresIn === null ? "never" : `${health.dataAccessExpiresIn} day(s)`}`,
    health.missingScopes.length ? `Missing scopes        : ${health.missingScopes.join(", ")}` : "",
    health.probeError ? `Probe error           : ${health.probeError}` : "",
    "",
    "To fix: issue a fresh token (preferably a Meta Business Manager SYSTEM USER",
    "token, which has no data-access window) and set FACEBOOK_ACCESS_TOKEN on the",
    "production service. Feeds repopulate per store on the next storefront hit.",
  ];

  return { subject, body: lines.filter((l) => l !== "").join("\n") };
}

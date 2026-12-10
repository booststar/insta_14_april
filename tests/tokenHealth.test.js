/**
 * tokenHealth.test.js
 * ─────────────────────────────────────────────────────────────────────────────
 * The escalation rules in tokenHealth.server.js only matter on the day the
 * credential breaks, and that day cannot be rehearsed in production. So the
 * decision logic is pure and tested here, including the case that caused the
 * December 2026 outage: a token Facebook still calls valid while the call the
 * crawl depends on returns 400.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  daysUntil,
  missingScopes,
  deriveTokenStatus,
  gatherTokenFacts,
  checkTokenHealth,
  formatAlert,
  REQUIRED_SCOPES,
  DEFAULT_WARN_DAYS,
} from "../app/utils/tokenHealth.server.js";

const NOW = Date.UTC(2026, 11, 10); // 2026-12-10
const healthy = {
  tokenPresent: true,
  isValid: true,
  pagesCallSucceeded: true,
  pagesWithInstagram: 20,
  dataAccessDays: 90,
  expiresDays: null,
  missing: [],
};

describe("daysUntil", () => {
  it("treats 0 as never expiring", () => {
    assert.equal(daysUntil(0, NOW), null);
  });

  it("counts whole days forward", () => {
    assert.equal(daysUntil(NOW / 1000 + 86400 * 5, NOW), 5);
  });

  it("goes negative once the moment has passed", () => {
    assert.equal(daysUntil(NOW / 1000 - 86400 * 3, NOW), -3);
  });
});

describe("missingScopes", () => {
  it("accepts the live token's scope set", () => {
    const granted = [
      "pages_show_list",
      "business_management",
      "instagram_basic",
      "instagram_manage_insights",
      "pages_read_engagement",
    ];
    assert.deepEqual(missingScopes(granted), []);
  });

  it("names every absent required scope", () => {
    assert.deepEqual(missingScopes(["instagram_basic"]), [
      "pages_show_list",
      "business_management",
    ]);
  });

  it("treats undefined as everything missing", () => {
    assert.deepEqual(missingScopes(undefined), REQUIRED_SCOPES);
  });
});

describe("deriveTokenStatus", () => {
  it("is ok for a working, long-lived token", () => {
    const r = deriveTokenStatus(healthy);
    assert.equal(r.status, "ok");
    assert.deepEqual(r.reasons, []);
  });

  it("fails when the token is absent, without probing anything else", () => {
    const r = deriveTokenStatus({ ...healthy, tokenPresent: false });
    assert.equal(r.status, "failing");
    assert.equal(r.reasons.length, 1);
    assert.match(r.reasons[0], /not set/);
  });

  it("fails when /me/accounts fails even though the token reports valid", () => {
    // This is the December 2026 outage exactly.
    const r = deriveTokenStatus({ ...healthy, pagesCallSucceeded: false });
    assert.equal(r.status, "failing");
    assert.ok(r.reasons.some((x) => /me\/accounts/.test(x)));
  });

  it("fails when no Page has an Instagram account linked", () => {
    const r = deriveTokenStatus({ ...healthy, pagesWithInstagram: 0 });
    assert.equal(r.status, "failing");
    assert.ok(r.reasons.some((x) => /Instagram business account/.test(x)));
  });

  it("fails on missing scopes", () => {
    const r = deriveTokenStatus({ ...healthy, missing: ["instagram_basic"] });
    assert.equal(r.status, "failing");
    assert.ok(r.reasons.some((x) => /instagram_basic/.test(x)));
  });

  it("warns while data access is still in the future but close", () => {
    const r = deriveTokenStatus({ ...healthy, dataAccessDays: 10 });
    assert.equal(r.status, "warning");
    assert.ok(r.reasons.some((x) => /10 day/.test(x)));
  });

  it("warns, not fails, when data access has already lapsed but calls still work", () => {
    // The token keeps reporting valid here, which is what makes it a trap.
    const r = deriveTokenStatus({ ...healthy, dataAccessDays: -2 });
    assert.equal(r.status, "warning");
    assert.ok(r.reasons.some((x) => /already lapsed/.test(x)));
  });

  it("stays ok exactly one day outside the warning window", () => {
    const r = deriveTokenStatus({ ...healthy, dataAccessDays: DEFAULT_WARN_DAYS + 1 });
    assert.equal(r.status, "ok");
  });

  it("warns on the boundary day itself", () => {
    const r = deriveTokenStatus({ ...healthy, dataAccessDays: DEFAULT_WARN_DAYS });
    assert.equal(r.status, "warning");
  });

  it("honours a custom warnDays", () => {
    const r = deriveTokenStatus({ ...healthy, dataAccessDays: 30, warnDays: 45 });
    assert.equal(r.status, "warning");
  });

  it("prefers failing over warning when both apply", () => {
    const r = deriveTokenStatus({ ...healthy, isValid: false, dataAccessDays: 1 });
    assert.equal(r.status, "failing");
    assert.ok(!r.reasons.some((x) => /expires in/.test(x)));
  });
});

describe("gatherTokenFacts", () => {
  const stub = (debugData, accountsBody) => async (url) => ({
    json: async () => (String(url).includes("debug_token") ? { data: debugData } : accountsBody),
  });

  it("reports absence without calling the network", async () => {
    let called = false;
    const facts = await gatherTokenFacts({
      token: "",
      fetchImpl: async () => {
        called = true;
        return { json: async () => ({}) };
      },
    });
    assert.equal(facts.tokenPresent, false);
    assert.equal(called, false);
  });

  it("counts only Pages that have an Instagram account linked", async () => {
    const facts = await gatherTokenFacts({
      token: "x",
      fetchImpl: stub(
        { is_valid: true, type: "USER", scopes: REQUIRED_SCOPES },
        { data: [{ id: "1", instagram_business_account: { id: "a" } }, { id: "2" }] }
      ),
    });
    assert.equal(facts.pagesTotal, 2);
    assert.equal(facts.pagesWithInstagram, 1);
    assert.equal(facts.pagesCallSucceeded, true);
  });

  it("records a Graph error on /me/accounts as a failed probe", async () => {
    const facts = await gatherTokenFacts({
      token: "x",
      fetchImpl: stub(
        { is_valid: true, scopes: REQUIRED_SCOPES },
        { error: { message: "Error validating access token" } }
      ),
    });
    assert.equal(facts.pagesCallSucceeded, false);
    assert.match(facts.probeError, /validating access token/);
  });

  it("survives a thrown fetch rather than propagating it", async () => {
    const facts = await gatherTokenFacts({
      token: "x",
      fetchImpl: async () => {
        throw new Error("network down");
      },
    });
    assert.equal(facts.pagesCallSucceeded, false);
    assert.match(facts.probeError, /network down/);
  });

  it("never echoes the token back", async () => {
    const facts = await gatherTokenFacts({
      token: "SUPER_SECRET_TOKEN_VALUE",
      fetchImpl: stub({ is_valid: true, scopes: REQUIRED_SCOPES }, { data: [] }),
    });
    assert.ok(!JSON.stringify(facts).includes("SUPER_SECRET_TOKEN_VALUE"));
  });
});

describe("checkTokenHealth", () => {
  it("produces a failing verdict for the real outage shape", async () => {
    const health = await checkTokenHealth({
      token: "x",
      nowMs: NOW,
      fetchImpl: async (url) => ({
        json: async () =>
          String(url).includes("debug_token")
            ? { data: { is_valid: true, type: "USER", scopes: REQUIRED_SCOPES, expires_at: 0 } }
            : { error: { message: "Request failed with status code 400" } },
      }),
    });
    assert.equal(health.status, "failing");
    assert.equal(health.pagesCallSucceeded, false);
    assert.equal(health.expiresIn, null);
  });

  it("warns on a token whose data access window is closing", async () => {
    const health = await checkTokenHealth({
      token: "x",
      nowMs: NOW,
      fetchImpl: async (url) => ({
        json: async () =>
          String(url).includes("debug_token")
            ? {
                data: {
                  is_valid: true,
                  type: "USER",
                  scopes: REQUIRED_SCOPES,
                  expires_at: 0,
                  data_access_expires_at: NOW / 1000 + 86400 * 7,
                },
              }
            : { data: [{ id: "1", instagram_business_account: { id: "a" } }] },
      }),
    });
    assert.equal(health.status, "warning");
    assert.equal(health.dataAccessExpiresIn, 7);
  });
});

describe("formatAlert", () => {
  it("says all stores are affected when failing", () => {
    const { subject, body } = formatAlert({
      status: "failing",
      reasons: ["/me/accounts did not succeed"],
      checkedAt: "2026-12-10T00:00:00.000Z",
      tokenType: "USER",
      isValid: true,
      pagesCallSucceeded: false,
      pagesTotal: 0,
      pagesWithInstagram: 0,
      expiresIn: null,
      dataAccessExpiresIn: 42,
      missingScopes: [],
      probeError: "400",
    });
    assert.match(subject, /FAILING/);
    assert.match(body, /ALL stores/);
    assert.match(body, /SYSTEM USER/);
  });

  it("does not shout for a warning", () => {
    const { subject } = formatAlert({
      status: "warning",
      reasons: ["Data access expires in 7 day(s)"],
      checkedAt: "2026-12-10T00:00:00.000Z",
      tokenType: "USER",
      isValid: true,
      pagesCallSucceeded: true,
      pagesTotal: 25,
      pagesWithInstagram: 20,
      expiresIn: null,
      dataAccessExpiresIn: 7,
      missingScopes: [],
      probeError: null,
    });
    assert.match(subject, /needs attention/);
    assert.ok(!/FAILING/.test(subject));
  });
});

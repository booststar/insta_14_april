/**
 * Scheduled-job authentication (audit #4).
 *
 * This endpoint sends email to merchants and was previously unauthenticated,
 * so these are the tests that matter most: an auth regression here means
 * anyone can spam every merchant on the platform.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  secretMatches,
  presentedSecret,
  authorizeCron,
} from "../app/utils/cronAuth.server.js";

const SECRET = "s3cr3t-value-abcdef0123456789";
const req = (headers = {}) =>
  new Request("https://example.test/api/cron/setup-reminder", { headers });

describe("secretMatches", () => {
  test("accepts the exact secret", () => {
    assert.equal(secretMatches(SECRET, SECRET), true);
  });

  test("rejects a wrong secret of the same length", () => {
    const wrong = "s3cr3t-value-abcdef012345678X";
    assert.equal(wrong.length, SECRET.length);
    assert.equal(secretMatches(wrong, SECRET), false);
  });

  test("rejects a wrong secret of a different length (must not throw)", () => {
    // timingSafeEqual throws on length mismatch; hashing both sides first is
    // what makes this safe.
    assert.equal(secretMatches("short", SECRET), false);
    assert.equal(secretMatches(SECRET + "extra", SECRET), false);
  });

  test("rejects a correct prefix", () => {
    assert.equal(secretMatches(SECRET.slice(0, -1), SECRET), false);
  });

  test("rejects empty, missing and non-string input", () => {
    for (const v of ["", null, undefined, 0, {}, [], true]) {
      assert.equal(secretMatches(v, SECRET), false, `rejected: ${String(v)}`);
    }
  });

  test("rejects anything when the expected secret is empty", () => {
    assert.equal(secretMatches("anything", ""), false);
    assert.equal(secretMatches("", ""), false);
  });
});

describe("presentedSecret", () => {
  test("reads an Authorization: Bearer header", () => {
    assert.equal(presentedSecret(req({ authorization: `Bearer ${SECRET}` })), SECRET);
  });

  test("is case-insensitive on the Bearer scheme", () => {
    assert.equal(presentedSecret(req({ authorization: `bearer ${SECRET}` })), SECRET);
  });

  test("reads an X-Cron-Secret header", () => {
    assert.equal(presentedSecret(req({ "x-cron-secret": SECRET })), SECRET);
  });

  test("prefers Authorization when both are present", () => {
    const r = req({ authorization: `Bearer ${SECRET}`, "x-cron-secret": "other" });
    assert.equal(presentedSecret(r), SECRET);
  });

  test("returns empty string when no header is present", () => {
    assert.equal(presentedSecret(req()), "");
  });
});

describe("authorizeCron", () => {
  test("authorizes a correct Bearer secret", () => {
    assert.equal(authorizeCron(req({ authorization: `Bearer ${SECRET}` }), SECRET), null);
  });

  test("authorizes a correct X-Cron-Secret", () => {
    assert.equal(authorizeCron(req({ "x-cron-secret": SECRET }), SECRET), null);
  });

  test("rejects a missing secret with 401", () => {
    const res = authorizeCron(req(), SECRET);
    assert.ok(res instanceof Response);
    assert.equal(res.status, 401);
  });

  test("rejects a wrong secret with 401", () => {
    assert.equal(authorizeCron(req({ "x-cron-secret": "nope" }), SECRET).status, 401);
  });

  test("FAILS CLOSED with 503 when CRON_SECRET is unset", () => {
    // The important one: a missing env var must not leave the endpoint open.
    for (const expected of [undefined, ""]) {
      const res = authorizeCron(req({ "x-cron-secret": "anything" }), expected);
      assert.ok(res instanceof Response, "must return a Response, not null");
      assert.equal(res.status, 503);
    }
  });

  test("fails closed even when no secret is presented either", () => {
    assert.equal(authorizeCron(req(), undefined).status, 503);
  });
});

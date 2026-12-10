/**
 * tokenResolution.test.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Pins the precedence of the app-level credential resolvers.
 *
 * These functions used to read .env off disk on every call and let the FILE
 * override process.env. That meant rotating the shared Facebook token on the
 * hosting platform could silently do nothing, for the one credential every
 * store depends on. The environment must win; these tests exist so nobody
 * "helpfully" reintroduces the file fallback.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  getFacebookAccessToken,
  getInstagramBusinessAccountId,
} from "../app/instagramApi.server.js";

describe("getFacebookAccessToken", () => {
  it("reads FACEBOOK_ACCESS_TOKEN from the environment", () => {
    assert.equal(getFacebookAccessToken({ FACEBOOK_ACCESS_TOKEN: "abc" }), "abc");
  });

  it("falls back to INSTAGRAM_ACCESS_TOKEN", () => {
    assert.equal(getFacebookAccessToken({ INSTAGRAM_ACCESS_TOKEN: "xyz" }), "xyz");
  });

  it("prefers FACEBOOK_ACCESS_TOKEN over INSTAGRAM_ACCESS_TOKEN", () => {
    assert.equal(
      getFacebookAccessToken({ FACEBOOK_ACCESS_TOKEN: "fb", INSTAGRAM_ACCESS_TOKEN: "ig" }),
      "fb"
    );
  });

  it("returns null when nothing is configured", () => {
    assert.equal(getFacebookAccessToken({}), null);
  });

  it("treats an empty or whitespace-only value as absent", () => {
    assert.equal(getFacebookAccessToken({ FACEBOOK_ACCESS_TOKEN: "" }), null);
    assert.equal(getFacebookAccessToken({ FACEBOOK_ACCESS_TOKEN: "   " }), null);
  });

  it("trims surrounding whitespace, so a pasted trailing newline still works", () => {
    assert.equal(getFacebookAccessToken({ FACEBOOK_ACCESS_TOKEN: "  tok\n" }), "tok");
  });

  it("does not mutate the environment it was given", () => {
    const env = { FACEBOOK_ACCESS_TOKEN: "abc" };
    getFacebookAccessToken(env);
    assert.deepEqual(env, { FACEBOOK_ACCESS_TOKEN: "abc" });
  });

  it("ignores any .env file on disk: the environment is the only source", () => {
    // The real .env in this working tree holds a live token. Passing an empty
    // environment must still yield null — if a file fallback is ever restored,
    // this fails.
    assert.equal(getFacebookAccessToken({}), null);
  });
});

describe("getInstagramBusinessAccountId", () => {
  it("reads the id from the environment", () => {
    assert.equal(getInstagramBusinessAccountId({ INSTAGRAM_BUSINESS_ACCOUNT_ID: "123" }), "123");
  });

  it("returns null when unset, since it is optional", () => {
    assert.equal(getInstagramBusinessAccountId({}), null);
  });

  it("treats whitespace-only as absent", () => {
    assert.equal(getInstagramBusinessAccountId({ INSTAGRAM_BUSINESS_ACCOUNT_ID: "  " }), null);
  });

  it("does not read .env from disk", () => {
    assert.equal(getInstagramBusinessAccountId({}), null);
  });
});

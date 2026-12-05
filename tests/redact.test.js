/**
 * Log redaction (audit: PII in logs).
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { maskEmail } from "../app/utils/redact.server.js";

describe("maskEmail", () => {
  test("masks the local part and keeps the domain", () => {
    assert.equal(maskEmail("jane@acme.com"), "ja***@acme.com");
    assert.equal(maskEmail("x.y+z@sub.example.org"), "x.***@sub.example.org");
  });

  test("handles a single-character local part", () => {
    assert.equal(maskEmail("a@b.co"), "a***@b.co");
  });

  test("never returns the full address", () => {
    for (const e of ["jane@acme.com", "a@b.co", "very.long.name@example.com"]) {
      assert.notEqual(maskEmail(e), e);
      assert.ok(!maskEmail(e).includes(e.split("@")[0]) || e.split("@")[0].length <= 2);
    }
  });

  test("handles missing and non-string input", () => {
    for (const v of [null, undefined, "", 0, {}, []]) {
      assert.equal(maskEmail(v), "(none)");
    }
  });

  test("redacts a string with no @", () => {
    assert.equal(maskEmail("not-an-email"), "(redacted)");
  });

  test("redacts a string starting with @", () => {
    assert.equal(maskEmail("@acme.com"), "(redacted)");
  });

  test("uses the LAST @ so a local part containing @ cannot leak a domain", () => {
    assert.equal(maskEmail('"a@b"@acme.com'), '"a***@acme.com');
  });
});

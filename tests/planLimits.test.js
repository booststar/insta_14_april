/**
 * Plan entitlement enforcement.
 *
 * These exist because of a real bug (audit #7): enforcement used to mutate the
 * config in place, and that config was aliased to a cached object, so Starter
 * restrictions leaked into the cache for 30 minutes and surfaced in the
 * merchant's own admin UI. The no-mutation tests are regression tests — if
 * someone reintroduces in-place mutation, they fail.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  applyPlanLimits,
  STARTER_MAX_DESKTOP_LIMIT,
} from "../app/services/planLimits.js";

function proConfig() {
  return {
    instagramHandle: "acme",
    aiCommentModeration: true,
    postFeed: {
      removeWatermark: true,
      load: true,
      sortBy: "popular",
      desktopLimit: 48,
      mobileLimit: 6,
    },
    stories: { enable: true, sortBy: "popular" },
  };
}

describe("applyPlanLimits", () => {
  test("Starter: forces every gated field to its restricted value", () => {
    const out = applyPlanLimits(proConfig(), false);

    assert.equal(out.aiCommentModeration, false, "AI moderation is Pro-only");
    assert.equal(out.postFeed.removeWatermark, false, "watermark stays on");
    assert.equal(out.postFeed.load, false, "no infinite scroll");
    assert.equal(out.postFeed.sortBy, "latest", "no custom sort");
    assert.equal(out.stories.sortBy, "latest", "no custom story sort");
  });

  test("Starter: clamps desktopLimit to the cap", () => {
    const out = applyPlanLimits(proConfig(), false);
    assert.equal(out.postFeed.desktopLimit, STARTER_MAX_DESKTOP_LIMIT);
  });

  test("Starter: leaves a desktopLimit already under the cap alone", () => {
    const cfg = proConfig();
    cfg.postFeed.desktopLimit = 6;
    assert.equal(applyPlanLimits(cfg, false).postFeed.desktopLimit, 6);
  });

  test("Starter: does not touch ungated fields", () => {
    const out = applyPlanLimits(proConfig(), false);
    assert.equal(out.instagramHandle, "acme");
    assert.equal(out.postFeed.mobileLimit, 6);
    assert.equal(out.stories.enable, true);
  });

  test("Pro: changes nothing", () => {
    const input = proConfig();
    assert.deepEqual(applyPlanLimits(input, true), input);
  });

  // ── Regression tests for audit #7 ──────────────────────────────────────────

  test("REGRESSION: never mutates the input config (Starter)", () => {
    const input = proConfig();
    const snapshot = structuredClone(input);

    applyPlanLimits(input, false);

    assert.deepEqual(
      input,
      snapshot,
      "input was mutated — this is the cache-poisoning bug from audit #7"
    );
  });

  test("REGRESSION: never mutates the input config (Pro)", () => {
    const input = proConfig();
    const snapshot = structuredClone(input);
    applyPlanLimits(input, true);
    assert.deepEqual(input, snapshot);
  });

  test("REGRESSION: returns a structurally independent copy", () => {
    const input = proConfig();
    const out = applyPlanLimits(input, false);

    assert.notEqual(out, input, "top level must not be the same reference");
    assert.notEqual(
      out.postFeed,
      input.postFeed,
      "nested objects must not be shared — a shallow copy would still let " +
        "callers mutate the cached entry"
    );

    // Mutating the result must not reach back into the original.
    out.postFeed.desktopLimit = 999;
    assert.equal(input.postFeed.desktopLimit, 48);
  });

  test("passes null/undefined through unchanged", () => {
    assert.equal(applyPlanLimits(null, false), null);
    assert.equal(applyPlanLimits(undefined, true), undefined);
  });

  test("tolerates a config missing postFeed/stories", () => {
    const out = applyPlanLimits({ instagramHandle: "x" }, false);
    assert.equal(out.aiCommentModeration, false);
    assert.equal(out.instagramHandle, "x");
  });
});

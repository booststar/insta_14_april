/**
 * Placeholder media (audit #20).
 *
 * These tiles replaced picsum.photos / vjs.zencdn.net / media.w3.org /
 * mdn.mozilla.net, which were third-party demo CDNs on the critical path of
 * real customer storefronts. The encoding is fiddly — a raw '#' truncates the
 * URI as a fragment and a double quote breaks the HTML attribute it sits in —
 * so it is worth pinning.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PREFIX = "data:image/svg+xml;utf8,";

describe("placeholder data URIs", () => {
  // Build one the same way the three call sites do.
  const tile = (from, to) =>
    PREFIX +
    "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='800'>" +
    "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
    `<stop offset='0' stop-color='%23${from}'/>` +
    `<stop offset='1' stop-color='%23${to}'/>` +
    "</linearGradient></defs>" +
    "<rect width='800' height='800' fill='url(%23g)'/>" +
    "</svg>";

  const uri = tile("6366f1", "a855f7");

  test("has the correct data URI prefix", () => {
    assert.ok(uri.startsWith(PREFIX + "<svg"));
  });

  test("contains no raw '#' (would truncate as a URL fragment)", () => {
    assert.ok(!uri.includes("#"));
  });

  test("contains no double quotes (safe in an HTML attribute)", () => {
    assert.ok(!uri.includes('"'));
  });

  test("decodes to a complete, balanced <svg> element", () => {
    const svg = decodeURIComponent(uri.slice(PREFIX.length));
    assert.ok(svg.startsWith("<svg"));
    assert.ok(svg.endsWith("</svg>"));
    assert.ok(svg.includes("#6366f1"), "colour decodes to valid hex");

    const opens = (svg.match(/<[a-zA-Z]/g) || []).length;
    const closes =
      (svg.match(/<\/[a-zA-Z]/g) || []).length + (svg.match(/\/>/g) || []).length;
    assert.equal(opens, closes, "tags balanced");
  });

  test("survives a JSON round-trip (it ships inside a JSON response)", () => {
    assert.equal(JSON.parse(JSON.stringify({ u: uri })).u, uri);
  });

  test("is compact", () => {
    assert.ok(uri.length < 500, `${uri.length} bytes`);
  });
});

describe("no third-party demo CDNs on storefront paths (audit #20)", () => {
  const BANNED = [
    "picsum.photos",
    "vjs.zencdn.net",
    "media.w3.org/20",
    "interactive-examples.mdn.mozilla.net",
  ];

  const STOREFRONT_FILES = [
    "app/routes/api.data.jsx",
    "extensions/instafeed-ui/assets/instafeed-front.js",
    "extensions/instafeed-ui/blocks/app-embed.liquid",
    "extensions/instafeed-ui/blocks/feed-grid.liquid",
  ];

  for (const file of STOREFRONT_FILES) {
    test(`${file} references no demo CDN`, () => {
      const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

      // Strip comments so the explanatory notes naming these hosts don't trip
      // the check; only live references should fail.
      const code = src
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\{%\s*comment\s*%\}[\s\S]*?\{%\s*endcomment\s*%\}/g, "")
        .replace(/^\s*\*.*$/gm, "");

      for (const host of BANNED) {
        assert.ok(
          !code.includes(host),
          `${file} still references ${host} outside a comment`
        );
      }
    });
  }
});

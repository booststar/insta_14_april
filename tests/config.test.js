/**
 * Configuration invariants.
 *
 * Each case here pins something that had actually drifted apart (audit phase
 * 4): the webhook API version vs the app's API version, the extension uid
 * duplicated in two files, over-broad scopes, and `prisma db push` in the
 * production start path.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const appToml = read("shopify.app.toml");
const extToml = read("extensions/instafeed-ui/shopify.extension.toml");
const shopifyServer = read("app/shopify.server.js");
const pkg = JSON.parse(read("package.json"));
/**
 * Value of a bare `key = "value"` line in a TOML file.
 *
 * Parsed line-by-line rather than with a constructed RegExp: inside a template
 * literal `\s` is not a valid escape and collapses to `s`, which silently made
 * an earlier version of this helper match nothing at all.
 */
function tomlValue(src, key) {
  for (const line of src.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(key)) continue;
    const rest = trimmed.slice(key.length).trim();
    if (!rest.startsWith("=")) continue;
    const m = rest.slice(1).trim().match(/^"([^"]*)"/);
    if (m) return m[1];
  }
  return undefined;
}

describe("API version", () => {
  test("webhook api_version matches the app's ApiVersion", () => {
    const webhookVersion = tomlValue(appToml, "api_version");
    const named = shopifyServer.match(/ApiVersion\.(\w+)/)?.[1];

    assert.ok(webhookVersion, "api_version present in shopify.app.toml");
    assert.ok(named, "ApiVersion.<Name> present in shopify.server.js");

    // ApiVersion.October25 === "2025-10"
    const MONTHS = {
      January: "01", April: "04", July: "07", October: "10",
    };
    const parsed = named.match(/^([A-Za-z]+)(\d{2})$/);
    assert.ok(parsed, `could not parse ApiVersion.${named}`);
    const expected = `20${parsed[2]}-${MONTHS[parsed[1]]}`;

    assert.equal(
      webhookVersion,
      expected,
      `shopify.app.toml pins webhooks to ${webhookVersion} but the app uses ` +
        `ApiVersion.${named} (${expected}) — these had drifted apart`
    );
  });
});

describe("access scopes", () => {
  const scopes = (tomlValue(appToml, "scopes") || "").split(",").map((s) => s.trim());

  test("requests no write scopes (the app performs no product/theme writes)", () => {
    const writes = scopes.filter((s) => s.startsWith("write_"));
    assert.deepEqual(
      writes,
      [],
      `over-broad scopes requested: ${writes.join(", ")}. If a write is ` +
        `genuinely needed, add the mutation that needs it to this test's ` +
        `rationale first.`
    );
  });

  test("still requests the reads the app relies on", () => {
    assert.ok(scopes.includes("read_products"), "fetchShopifyProducts needs it");
    assert.ok(scopes.includes("read_themes"), "theme asset reads need it");
  });
});

describe("theme extension uid", () => {
  test("THEME_EXTENSION_UUID matches shopify.extension.toml", async () => {
    const { THEME_EXTENSION_UUID } = await import(
      "../app/services/themeEmbed.server.js"
    );
    assert.equal(
      THEME_EXTENSION_UUID,
      tomlValue(extToml, "uid"),
      "the uid is duplicated in code and config; they must agree or theme " +
        "embed detection silently stops working"
    );
  });
});

describe("package.json", () => {
  test("production start path uses migrate deploy, not db push", () => {
    assert.ok(
      !/db\s+push/.test(pkg.scripts.setup),
      "`prisma db push` can drop columns to force the schema into shape; " +
        "production must use `prisma migrate deploy`"
    );
    assert.match(pkg.scripts.setup, /migrate\s+deploy/);
  });

  test("prisma is declared exactly once", () => {
    const inDeps = Boolean(pkg.dependencies?.prisma);
    const inDev = Boolean(pkg.devDependencies?.prisma);
    assert.ok(!(inDeps && inDev), "prisma must not be in both dependency lists");
    assert.ok(
      inDeps,
      "prisma must stay in dependencies: the Dockerfile runs " +
        "`npm ci --omit=dev`, and docker-start -> npm run setup needs the CLI"
    );
  });
});

describe("prisma migrations", () => {
  test("migration_lock.toml declares the provider", () => {
    assert.match(read("prisma/migrations/migration_lock.toml"), /provider\s*=/);
  });

  test("baseline migration is readable UTF-8, not UTF-16", () => {
    const buf = readFileSync(
      new URL("../prisma/migrations/0_init/migration.sql", import.meta.url)
    );
    assert.notEqual(buf[0], 0xff, "UTF-16LE BOM — Prisma cannot read this");
    assert.notEqual(buf[1], 0xfe, "UTF-16LE BOM — Prisma cannot read this");
    assert.ok(buf.toString("utf8").includes("CREATE TABLE"));
  });

  test("migrations are idempotent so deploy can baseline an existing DB", () => {
    for (const f of [
      "prisma/migrations/0_init/migration.sql",
      "prisma/migrations/20261206000000_feedmetric_emaillog_session_index/migration.sql",
    ]) {
      const sql = read(f);
      const creates = sql.match(/^CREATE (TABLE|INDEX|UNIQUE INDEX)[^;]*/gim) || [];
      assert.ok(creates.length > 0, `${f} has CREATE statements`);
      for (const c of creates) {
        assert.match(c, /IF NOT EXISTS/i, `not idempotent in ${f}: ${c.slice(0, 60)}`);
      }
    }
  });

  test("schema declares the Session(shop) index", () => {
    const schema = read("prisma/schema.prisma");
    const session = schema.match(/model Session \{[\s\S]*?\n\}/)?.[0];
    assert.ok(session, "Session model found");
    assert.match(session, /@@index\(\[shop\]\)/);
  });
});

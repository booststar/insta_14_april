/**
 * Zero tolerance for `no-undef`.
 *
 * The repo has a backlog of cosmetic lint errors (unescaped entities,
 * prop-types, unused vars), so `npm run lint` cannot gate CI yet. But
 * `no-undef` is different in kind: it means a referenced identifier does not
 * exist, which is a ReferenceError the moment that line runs.
 *
 * This is not hypothetical. While refactoring api.data.jsx during the audit,
 * a line-range edit dropped `let instaData = rawInstaData;` while leaving a
 * dozen references to `instaData` behind. The build still succeeded — bundlers
 * do not resolve free variables — so only lint caught it. Every storefront
 * request would have thrown.
 *
 * So: the cosmetic backlog is allowed to shrink gradually, but no-undef must
 * stay at zero.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Known-acceptable no-undef occurrences, if any ever need grandfathering. */
const ALLOWED = new Set();

test("no `no-undef` errors anywhere in app/", async () => {
  const eslint = new ESLint({ cwd: rootDir });
  const results = await eslint.lintFiles(["app"]);

  assert.ok(results.length > 0, "eslint linted no files");

  const offences = [];
  for (const file of results) {
    for (const m of file.messages) {
      if (m.ruleId !== "no-undef") continue;
      const rel = path.relative(rootDir, file.filePath).split(path.sep).join("/");
      if (ALLOWED.has(`${rel}:${m.message}`)) continue;
      offences.push(`${rel}:${m.line} ${m.message}`);
    }
  }

  assert.deepEqual(
    offences,
    [],
    "undefined identifiers found (each is a runtime ReferenceError):\n  " +
      offences.join("\n  ")
  );
});

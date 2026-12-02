import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("../..", import.meta.url).pathname;

/** Internal notes name the upstream product on purpose. They are not served as product docs. */
const SKIP = [/^docs\/designs\//, /^docs\/plans\//, /^docs\/upstream-issues\//];

/**
 * Tokens a person can read that are not the product name: the package scope, the legacy
 * computer home, the app scheme, the live mailbox host, and hyphenated identifiers such as
 * rakazo-shared, a template name, or a dotted bundle id.
 */
const ALLOWED =
  /(?:@rakazo\b|\/home\/rakazo\b|rakazo:\/\/|rakazo\.com\b|rakazo[-_][\w./-]*|(?:[\w-]+\.)+rakazo(?:\.[\w-]+)*|rakazo(?:\.[\w-]+)+)/gi;

const SOURCES = [
  "docs",
  "packages/i18n/locales",
  "apps/mobile/locales",
  "apps/web/scripts",
  "apps/exact/app.json",
];

function files(path, out = []) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const name of readdirSync(path)) files(join(path, name), out);
    return out;
  }
  if (/\.(md|po|json)$/.test(path) && !path.endsWith("package.json")) out.push(path);
  return out;
}

/** Prose a person reads. Code fences and inline code keep identifiers. */
function prose(text) {
  return text.replace(/```[\s\S]*?```/g, "\n").replace(/`[^`\n]*`/g, "");
}

function hits(relative, text) {
  const found = [];
  prose(text)
    .split("\n")
    .forEach((line, index) => {
      const visible = line.replace(ALLOWED, "");
      if (/\brakazo\b/i.test(visible)) found.push(`${relative}:${index + 1}`);
    });
  return found;
}

test("user-visible docs and catalogs do not name the old product", () => {
  const found = [];
  for (const source of SOURCES) {
    for (const file of files(join(root, source))) {
      const relative = file.slice(root.length).replaceAll("\\", "/");
      if (SKIP.some((pattern) => pattern.test(relative))) continue;
      found.push(...hits(relative, readFileSync(file, "utf8")));
    }
  }
  assert.deepEqual(found, []);
});

test("the guard catches a product name outside the allowlist", () => {
  assert.deepEqual(hits("docs/example.md", "Import a Rakazo agent."), ["docs/example.md:1"]);
  assert.deepEqual(hits("docs/example.md", "The CLI is `rakazo bots` and @rakazo/cli."), []);
  assert.deepEqual(hits("docs/example.md", "Homes stay at /home/rakazo and rakazo://sign-in."), []);
  assert.deepEqual(hits("docs/example.md", "Write to support@rakazo.com about rakazo-shared."), []);
  assert.deepEqual(hits("apps/exact/app.json", '"id": "com.rakazo.exact"'), []);
});

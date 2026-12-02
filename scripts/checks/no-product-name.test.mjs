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

/** Prose a person reads. Code fences and inline code keep identifiers outside served docs. */
function prose(text) {
  return text.replace(/```[\s\S]*?```/g, "\n").replace(/`[^`\n]*`/g, "");
}

/** Pages the product serves at /docs, including the optional workspace page. */
function servedDocs() {
  const source = readFileSync(join(root, "apps/api/src/help-docs.ts"), "utf8");
  const block = source.match(/export const HELP_DOC_NAMES = \[([\s\S]*?)\] as const/);
  if (!block) throw new Error("HELP_DOC_NAMES is missing");
  const names = [...block[1].matchAll(/"([a-z0-9-]+)"/g)].map((match) => match[1]);
  const extra = source.match(/const GOOGLE_WORKSPACE_DOC = "([a-z0-9-]+)"/);
  if (extra) names.push(extra[1]);
  if (names.length < 10) throw new Error("the served doc list looks truncated");
  return names.map((name) => `docs/${name}.md`);
}

/** A served page is read whole, so a name inside code is visible too. */
function servedHits(relative, text) {
  const found = [];
  text.split("\n").forEach((line, index) => {
    if (/rakazo/i.test(line)) found.push(`${relative}:${index + 1}`);
  });
  return found;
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
  const served = new Set(servedDocs());
  for (const source of SOURCES) {
    for (const file of files(join(root, source))) {
      const relative = file.slice(root.length).replaceAll("\\", "/");
      if (SKIP.some((pattern) => pattern.test(relative))) continue;
      const text = readFileSync(file, "utf8");
      found.push(...(served.has(relative) ? servedHits(relative, text) : hits(relative, text)));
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

test("served docs fail on the old product name inside code", () => {
  assert.ok(servedDocs().includes("docs/memory.md"));
  assert.ok(servedDocs().includes("docs/bot-secrets.md"));
  assert.deepEqual(servedHits("docs/memory.md", "Names starting with `rakazo-` stay reserved."), [
    "docs/memory.md:1",
  ]);
  assert.deepEqual(servedHits("docs/bot-secrets.md", "```\nRAKAZO_FOO=1\n```"), [
    "docs/bot-secrets.md:2",
  ]);
  assert.deepEqual(servedHits("docs/memory.md", "Names starting with a reserved ALMA prefix."), []);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  filesNamedByFeed,
  filesToPublish,
  publishDesktopAssets,
  publishTarget,
  releaseDecision,
} from "./publish-desktop-assets.mjs";

const script = fileURLToPath(new URL("./publish-desktop-assets.mjs", import.meta.url));
const repoRoot = path.resolve(path.dirname(script), "../..");
const token = "test-token-not-real";

function response(status, body = null) {
  const text = body === null ? "" : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  };
}

test("reads the GitHub repository the desktop app already checks", () => {
  const manifest = JSON.parse(
    readFileSync(path.join(repoRoot, "apps/desktop/package.json"), "utf8"),
  );
  assert.deepEqual(publishTarget(manifest), {
    owner: "WEB-DO-Cloud",
    repo: "alma",
    version: manifest.version,
    tag: `v${manifest.version}`,
  });
  assert.throws(
    () => publishTarget({ version: "1.2.3", build: { publish: [{ provider: "generic" }] } }),
    /one GitHub repository/,
  );
});

test("a Mac feed must name the zip and sit beside its blockmap and disk image", () => {
  const feed = "version: 1.2.3\npath: ALMA-mac.zip\nfiles:\n  - url: ALMA-mac.zip\n";
  assert.deepEqual(filesNamedByFeed(feed), ["ALMA-mac.zip"]);
  const present = ["latest-mac.yml", "ALMA-mac.zip", "ALMA-mac.zip.blockmap", "ALMA-mac.dmg"];
  assert.deepEqual(filesToPublish("latest-mac.yml", feed, present), {
    version: "1.2.3",
    files: ["ALMA-mac.dmg", "ALMA-mac.zip", "ALMA-mac.zip.blockmap", "latest-mac.yml"],
  });
  assert.throws(
    () =>
      filesToPublish("latest-mac.yml", feed, ["latest-mac.yml", "ALMA-mac.zip", "ALMA-mac.dmg"]),
    /blockmap/,
  );
  assert.throws(
    () => filesToPublish("latest-mac.yml", "version: 1.2.3\npath: ../ALMA-mac.zip\n", []),
    /cannot be published/,
  );
  assert.throws(
    () =>
      filesToPublish("latest-linux.yml", "version: 1.2.3\npath: ALMA-linux.AppImage\n", [
        "latest-linux.yml",
        "ALMA-linux.AppImage",
      ]),
    /\.sig/,
  );
});

test("a new release must be newer, and a draft is not published", () => {
  assert.deepEqual(releaseDecision("v1.2.3", []), { action: "create", assets: [] });
  assert.equal(releaseDecision("v1.2.3", [{ tag: "v1.2.3", id: 4, assets: [] }]).action, "upload");
  assert.throws(
    () => releaseDecision("v1.0.0", [{ tag: "v1.2.3", id: 4 }]),
    /newer than published/,
  );
  assert.throws(
    () => releaseDecision("v1.2.3", [{ tag: "v1.2.3", id: 4, draft: true }]),
    /draft or pre-release/,
  );
});

test("uploads the feed to a new release without putting the token in the request URL", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "desktop-publish-"));
  const calls = [];
  try {
    const names = ["latest-mac.yml", "ALMA-mac.zip", "ALMA-mac.zip.blockmap", "ALMA-mac.dmg"];
    for (const name of names) {
      const contents = name === "latest-mac.yml" ? "version: 1.2.3\npath: ALMA-mac.zip\n" : "bytes";
      writeFileSync(path.join(root, name), contents);
    }
    const fetchImpl = async (url, init) => {
      calls.push({
        url: String(url),
        method: init.method ?? "GET",
        auth: init.headers.authorization,
        body: typeof init.body === "string" ? init.body : null,
      });
      if (String(url).includes("/releases?")) return response(200, []);
      if ((init.method ?? "GET") === "POST" && String(url).endsWith("/releases")) {
        return response(201, { id: 9, tag_name: "v1.2.3", assets: [] });
      }
      if (String(url).includes("/assets?name=")) return response(201, { id: 10 });
      return response(500, { message: token });
    };
    const files = await publishDesktopAssets({
      token,
      owner: "WEB-DO-Cloud",
      repo: "alma",
      tag: "v1.2.3",
      version: "1.2.3",
      sha: "a".repeat(40),
      feedName: "latest-mac.yml",
      directory: root,
      fetch: fetchImpl,
    });
    assert.deepEqual(files, [
      "ALMA-mac.dmg",
      "ALMA-mac.zip",
      "ALMA-mac.zip.blockmap",
      "latest-mac.yml",
    ]);
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[1].method, "POST");
    assert.match(calls[1].url, /\/repos\/WEB-DO-Cloud\/alma\/releases$/);
    const uploads = calls.filter((call) => {
      const host = URL.parse(call.url)?.hostname;
      return host === "uploads.github.com";
    });
    assert.equal(uploads.length, 4);
    for (const call of calls) {
      assert.equal(call.auth, `Bearer ${token}`);
      assert.equal(call.url.includes(token), false);
    }
    const created = calls.find((call) => call.method === "POST" && call.url.endsWith("/releases"));
    assert.match(created.body, /"name":"ALMA v1.2.3"/);
    assert.equal(created.body.includes(token), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("desktop builds publish only when DESKTOP_PUBLISH is exactly true", () => {
  const bitrise = readFileSync(path.join(repoRoot, "bitrise.yml"), "utf8");
  for (const name of ["latest-mac.yml", "latest-linux.yml"]) {
    assert.match(bitrise, new RegExp(`publish-desktop-assets\\.mjs apps/desktop/out ${name}`));
  }
  assert.equal(bitrise.includes("--publish always"), false);
  assert.match(bitrise, /--publish never/);
  const skipped = spawnSync(process.execPath, [script, "out", "latest-mac.yml"], {
    cwd: repoRoot,
    env: { ...process.env, DESKTOP_PUBLISH: "yes", GH_RELEASES_TOKEN: token },
    encoding: "utf8",
  });
  assert.equal(skipped.status, 0);
  assert.match(skipped.stdout, /skipped/);
  assert.equal(skipped.stderr.includes(token), false);
  const missingToken = spawnSync(process.execPath, [script, "out", "latest-mac.yml"], {
    cwd: repoRoot,
    env: { ...process.env, DESKTOP_PUBLISH: "true", GH_RELEASES_TOKEN: "" },
    encoding: "utf8",
  });
  assert.notEqual(missingToken.status, 0);
  assert.match(missingToken.stderr, /GH_RELEASES_TOKEN/);
});

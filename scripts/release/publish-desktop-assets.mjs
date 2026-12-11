// Uploads one platform's updater files to the GitHub Release the desktop app already checks.
// Does nothing unless DESKTOP_PUBLISH=true. The token stays in the build and is never printed.
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkNewerThanPublished } from "./desktop-release.mjs";

const FEEDS = new Set(["latest-mac.yml", "latest.yml", "latest-linux.yml"]);
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const REPO = /^[A-Za-z0-9_.-]+$/;
const SHA = /^[0-9a-f]{40}$/i;

export function publishTarget(manifest) {
  const target = manifest?.build?.publish?.[0];
  const owner = target?.owner;
  const repo = target?.repo;
  if (
    target?.provider !== "github" ||
    typeof owner !== "string" ||
    typeof repo !== "string" ||
    !OWNER.test(owner) ||
    !REPO.test(repo) ||
    repo === "." ||
    repo === ".."
  ) {
    throw new Error("Desktop publish config must be one GitHub repository.");
  }
  if (typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
    throw new Error("Desktop version must be MAJOR.MINOR.PATCH.");
  }
  return { owner, repo, version: manifest.version, tag: `v${manifest.version}` };
}

/** File names a feed tells the updater to download. Paths and spaces are rejected. */
export function filesNamedByFeed(feedText) {
  const names = [];
  for (const line of feedText.split("\n")) {
    const match = /^(?: *- *)?(?:url|path): +(\S+)\s*$/.exec(line);
    if (!match) continue;
    const name = match[1].replace(/^["']|["']$/g, "");
    if (!ASSET_NAME.test(name)) {
      throw new Error("The update feed names a file that cannot be published.");
    }
    names.push(name);
  }
  if (names.length === 0) throw new Error("The update feed names no files.");
  return [...new Set(names)];
}

/**
 * The files one platform must upload: the feed, the installers it names, the Mac disk image,
 * zip and exe blockmaps, and the Linux signature.
 */
export function filesToPublish(feedName, feedText, present) {
  if (!FEEDS.has(feedName)) throw new Error("Unknown update feed.");
  const version = /^version: +(\d+\.\d+\.\d+)\s*$/m.exec(feedText)?.[1];
  if (!version) throw new Error("The update feed has no stable version.");
  const named = filesNamedByFeed(feedText);
  const required = new Set([feedName, ...named]);
  for (const name of named) {
    if (name.endsWith(".zip") || name.endsWith(".exe")) required.add(`${name}.blockmap`);
    if (name.endsWith(".AppImage")) required.add(`${name}.sig`);
  }
  if (feedName === "latest-mac.yml") {
    for (const name of present) {
      if (name.endsWith(".dmg")) required.add(name);
    }
    if (![...required].some((name) => name.endsWith(".dmg"))) {
      throw new Error("The Mac release needs the disk image.");
    }
  }
  const onDisk = new Set(present);
  const missing = [...required].filter((name) => !onDisk.has(name)).sort();
  if (missing.length > 0) throw new Error(`Missing release files: ${missing.join(", ")}`);
  return { version, files: [...required].sort() };
}

/** Create a new stable release, or replace assets on the release that already has this tag. */
export function releaseDecision(tag, releases) {
  const match = releases.find((release) => release.tag === tag);
  if (match) {
    if (match.draft || match.prerelease) {
      throw new Error(`${tag} already exists as a draft or pre-release. Refusing to publish it.`);
    }
    return { action: "upload", id: match.id, assets: match.assets ?? [] };
  }
  checkNewerThanPublished(
    tag,
    releases.map((release) => release.tag),
  );
  return { action: "create", assets: [] };
}

async function github(fetchImpl, token, url, init = {}) {
  const response = await fetchImpl(url, {
    ...init,
    redirect: "manual",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "user-agent": "alma-desktop-publish",
      "x-github-api-version": "2022-11-28",
      ...init.headers,
    },
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error("The release host redirected the request.");
  }
  return response;
}

async function bodyJson(response) {
  const text = typeof response.text === "function" ? await response.text() : "";
  if (text === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function releaseFrom(record) {
  return {
    id: record.id,
    tag: record.tag_name,
    draft: record.draft === true,
    prerelease: record.prerelease === true,
    assets: Array.isArray(record.assets)
      ? record.assets.map((asset) => ({ id: asset.id, name: asset.name }))
      : [],
  };
}

async function listReleases(fetchImpl, token, owner, repo) {
  const releases = [];
  for (let page = 1; page <= 10; page++) {
    const response = await github(
      fetchImpl,
      token,
      `https://api.github.com/repos/${owner}/${repo}/releases?per_page=100&page=${page}`,
    );
    if (response.status === 404) throw new Error(`Could not read releases for ${owner}/${repo}.`);
    if (!response.ok) throw new Error(`Could not list releases (${response.status}).`);
    const body = await bodyJson(response);
    if (!Array.isArray(body) || body.length === 0) break;
    releases.push(...body.map(releaseFrom));
    if (body.length < 100) break;
  }
  return releases;
}

async function uploadAsset(fetchImpl, token, owner, repo, releaseId, filePath) {
  const name = path.basename(filePath);
  const size = (await stat(filePath)).size;
  const stream = createReadStream(filePath);
  const finished = new Promise((resolve) => {
    stream.on("error", resolve);
    stream.on("close", resolve);
  });
  try {
    const uploadUrl =
      `https://uploads.github.com/repos/${owner}/${repo}/releases/${releaseId}/assets` +
      `?name=${encodeURIComponent(name)}`;
    const response = await github(fetchImpl, token, uploadUrl, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(size),
      },
      body: stream,
      duplex: "half",
    });
    if (!response.ok) throw new Error(`Could not upload ${name} (${response.status}).`);
  } finally {
    stream.destroy();
    await finished;
  }
}

export async function publishDesktopAssets({
  token,
  owner,
  repo,
  tag,
  version,
  sha,
  feedName,
  directory,
  fetch: fetchImpl = globalThis.fetch,
}) {
  const feedText = await readFile(path.join(directory, feedName), "utf8");
  const present = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
  const planned = filesToPublish(feedName, feedText, present);
  if (planned.version !== version) {
    throw new Error("The update feed version does not match the app.");
  }
  const decision = releaseDecision(tag, await listReleases(fetchImpl, token, owner, repo));
  let releaseId = decision.id;
  let assets = decision.assets;
  if (decision.action === "create") {
    if (typeof sha !== "string" || !SHA.test(sha)) {
      throw new Error("The build commit is required to publish a release.");
    }
    const response = await github(
      fetchImpl,
      token,
      `https://api.github.com/repos/${owner}/${repo}/releases`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tag_name: tag,
          target_commitish: sha,
          name: `ALMA ${tag}`,
          body: "ALMA Desktop.",
          draft: false,
          prerelease: false,
          make_latest: "true",
        }),
      },
    );
    if (!response.ok) throw new Error(`Could not create the release (${response.status}).`);
    const created = releaseFrom((await bodyJson(response)) ?? {});
    releaseId = created.id;
    assets = created.assets;
  }
  if (releaseId === undefined) throw new Error("The release did not return an id.");
  for (const name of planned.files) {
    const existing = assets.find((asset) => asset.name === name);
    if (existing) {
      const removed = await github(
        fetchImpl,
        token,
        `https://api.github.com/repos/${owner}/${repo}/releases/assets/${existing.id}`,
        { method: "DELETE" },
      );
      if (!removed.ok && removed.status !== 404) {
        throw new Error(`Could not replace ${name} (${removed.status}).`);
      }
    }
    await uploadAsset(fetchImpl, token, owner, repo, releaseId, path.join(directory, name));
  }
  return planned.files;
}

function redact(text, token) {
  return token ? text.split(token).join("redacted") : text;
}

function buildCommit() {
  // This CLI is not a Turbo task. The build machine names the commit it checked out.
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: not a Turbo task
  const bitrise = process.env.BITRISE_GIT_COMMIT ?? "";
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: not a Turbo task
  const github = process.env.GITHUB_SHA ?? "";
  const fromEnv = bitrise || github;
  if (SHA.test(fromEnv)) return fromEnv;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

async function main() {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: not a Turbo task
  if (process.env.DESKTOP_PUBLISH !== "true") {
    console.log("Desktop publish skipped. Set DESKTOP_PUBLISH=true to upload a GitHub Release.");
    return;
  }
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: not a Turbo task
  const token = process.env.GH_RELEASES_TOKEN ?? "";
  if (token === "") throw new Error("GH_RELEASES_TOKEN is required when DESKTOP_PUBLISH=true.");
  const [directory, feedName] = process.argv.slice(2);
  if (!directory || !feedName) throw new Error("An output directory and a feed name are required.");
  const manifest = JSON.parse(
    await readFile(path.join(process.cwd(), "apps/desktop/package.json"), "utf8"),
  );
  const target = publishTarget(manifest);
  const files = await publishDesktopAssets({
    token,
    ...target,
    sha: buildCommit(),
    feedName,
    directory,
  });
  console.log(`Published ${files.length} files to ${target.owner}/${target.repo} ${target.tag}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : "Desktop publish failed.";
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: not a Turbo task
    console.error(redact(message, process.env.GH_RELEASES_TOKEN ?? ""));
    process.exit(1);
  });
}

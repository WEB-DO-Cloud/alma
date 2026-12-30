import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { webTestSource } from "./exact-web-tests.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "infra/updater/package.json"));
const { parse } = require("yaml");
const workflow = (name) => parse(readFileSync(path.join(root, ".github/workflows", name), "utf8"));

test("review lanes are manual, read-only, and never publish", () => {
  for (const name of [
    "alma-desktop-review.yml",
    "alma-android-review.yml",
    "alma-exact-web-review.yml",
    "alma-mac-arm64-cross-review.yml",
    "alma-mobile-signed-build-only.yml",
  ]) {
    const config = workflow(name);
    assert.deepEqual(
      Object.keys(config.on),
      name === "alma-exact-web-review.yml"
        ? ["workflow_dispatch", "pull_request"]
        : ["workflow_dispatch"],
    );
    assert.deepEqual(config.permissions, { contents: "read" });
    for (const job of Object.values(config.jobs)) {
      assert.match(job.if, /WEB-DO-Cloud\/alma/);
      assert.match(job.if, /refs\/heads\/main/);
      assert.equal(job.permissions, undefined);
      for (const step of job.steps) {
        assert.doesNotMatch(step.run ?? "", /\bgh release\b|\beas (submit|update)\b|--auto-submit/);
        if (step.run?.includes("electron-builder")) assert.match(step.run, /--publish never/);
      }
    }
  }
});
test("desktop review builds each native architecture on its corresponding runner", () => {
  const job = workflow("alma-desktop-review.yml").jobs.package;
  assert.equal(job.env.ALMA_ENABLE_UPDATES, "0");
  assert.equal(job.env.SIGN_MODE, "test-only");
  assert.deepEqual(
    job.strategy.matrix.include.map(({ cpu, package: system }) => `${system}-${cpu}`).sort(),
    ["Linux-arm64", "Linux-x64", "Windows-arm64", "Windows-x64"],
  );
  assert.ok(job.steps.some(({ run }) => run?.includes("--linux deb rpm AppImage")));
  assert.ok(job.steps.some(({ run }) => run?.includes("--win nsis")));
  assert.ok(job.steps.some(({ run }) => run?.includes("process.arch")));
});
test("existing managed signing is operator-gated and verifies the existing identity", () => {
  const job = workflow("alma-mobile-signed-build-only.yml").jobs["signed-build-only"];
  assert.match(job.if, /ALMA_MOBILE_REVIEW_APPROVED == 'true'/);
  assert.match(job.if, /ALMA_NATIVE_CUTOVER_VERIFIED == 'true'/);
  assert.match(job.if, /damiencals-team/);
  assert.equal(job.environment, "alma-mobile-build-review");
  assert.ok(job.steps.some(({ run }) => run?.includes("check-release-identity.cjs")));
  assert.ok(job.steps.every(({ uses }) => !uses?.includes("upload-artifact")));
});

test("Linux first-run check installs the real package without weakening sandboxing", () => {
  const job = workflow("alma-desktop-review.yml").jobs.package;
  assert.ok(job.steps.some(({ run }) => run === "bash apps/desktop/scripts/smoke-linux-review.sh"));
  assert.ok(
    job.steps.some(
      ({ name, if: condition }) =>
        name === "Preserve Linux launch diagnostics" && condition.includes("failure()"),
    ),
  );
  const script = readFileSync(
    path.join(root, "apps/desktop/scripts/smoke-linux-review.sh"),
    "utf8",
  );
  assert.match(script, /sudo apt-get install -y/);
  assert.match(script, /dpkg-query -L/);
  assert.match(script, /xdotool search --onlyvisible --pid/);
  assert.doesNotMatch(script.replace(/^#.*$/gm, ""), /--no-sandbox|sysctl|apparmor_parser/);
});

test("Exact review uses upstream web-only setup and preserves pinned revision", () => {
  const job = workflow("alma-exact-web-review.yml").jobs["exact-web"];
  const setup = job.steps.find(({ name }) => name === "Set up pinned Expo Exact toolchain").run;
  assert.match(setup, /setup --platform web/);
  assert.match(setup, /setup --check --platform web/);
  assert.match(setup, /bun exact\.mjs --help/);
  assert.match(setup, /realpath \.exact\/checkout/);
  assert.ok(setup.indexOf("bun exact.mjs --help") < setup.indexOf("bun run shared"));
  assert.doesNotMatch(setup, /setup\s*$/m);
  assert.match(setup, /git -C "\$RUNNER_TEMP\/exact" rev-parse HEAD/);
  const tests = job.steps.find(({ run }) =>
    run?.includes("bun ../../scripts/checks/exact-web-tests.mjs"),
  );
  const build = job.steps.find(({ run }) => run?.includes("bun run build:web"));
  const upload = job.steps.find(({ uses }) => uses?.includes("upload-artifact"));
  assert.ok(tests && build && upload);
  assert.ok(job.steps.indexOf(build) < job.steps.indexOf(tests));
  assert.ok(job.steps.indexOf(tests) < job.steps.indexOf(upload));
  assert.equal(upload.if, undefined);
  assert.equal(tests["continue-on-error"], undefined);
  assert.ok(job.steps.some(({ run }) => run?.includes("bun run build:web")));
});

test("Exact browser fixtures preserve every assertion and use physical Mod shortcuts", () => {
  const directory = path.join(root, "apps/exact/tests");
  const cases = readdirSync(directory).filter((name) => name.endsWith(".test.contract"));
  let translated = 0;
  for (const name of cases) {
    const original = readFileSync(path.join(directory, name), "utf8");
    assert.equal(webTestSource(original, "darwin"), original);
    const linux = webTestSource(original, "linux");
    assert.equal(webTestSource(original, "win32"), linux);
    const before = original.split("\n");
    const after = linux.split("\n");
    assert.equal(after.length, before.length);
    for (const [index, line] of before.entries()) {
      if (line !== after[index]) {
        assert.match(line, /^\s*type "[^"]+" key "Meta\+/);
        assert.equal(after[index], line.replace('key "Meta+', 'key "Control+'));
        translated++;
      }
    }
  }
  assert.ok(translated >= 30);
  assert.equal(webTestSource('  type "home" key "Meta+["', "linux"), '  type "home" key "Meta+["');
});

test("portable Linux GUI lane uses reviewed artifacts and standard sandbox policies", () => {
  const config = workflow("alma-linux-format-review.yml");
  assert.deepEqual(Object.keys(config.on), ["workflow_dispatch"]);
  assert.deepEqual(config.permissions, { contents: "read", actions: "read" });
  const job = config.jobs.format;
  assert.deepEqual(
    job.strategy.matrix.include.map(({ cpu, format }) => `${cpu}-${format}`).sort(),
    ["arm64-AppImage", "arm64-RPM", "x64-AppImage", "x64-RPM"],
  );
  assert.ok(
    job.steps.some(
      ({ run }) => run?.includes('.conclusion == "success"') && run.includes(".head_sha == $sha"),
    ),
  );
  assert.ok(job.steps.some(({ run }) => run?.includes("sha256sum --strict -c SHA256SUMS")));
  const launch = job.steps.find(
    ({ name }) => name === "Install RPM and check GUI inside Fedora",
  ).run;
  assert.match(launch, /docker run --rm --network none/);
  assert.match(
    launch,
    /--security-opt seccomp=apps\/desktop\/scripts\/electron-linux-seccomp\.json/,
  );
  assert.doesNotMatch(
    launch.replace(/^\s*#.*$/gm, ""),
    /--privileged|--cap-add|--no-sandbox|seccomp=unconfined/,
  );
  const dockerfile = readFileSync(
    path.join(root, "apps/desktop/scripts/Dockerfile.rpm-review"),
    "utf8",
  );
  assert.match(dockerfile, /chmod 4755/);
  assert.doesNotMatch(dockerfile, /--no-sandbox/);
});

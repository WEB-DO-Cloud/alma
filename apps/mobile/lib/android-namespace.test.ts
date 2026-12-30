import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const { fixAndroidNamespace } = createRequire(import.meta.url)(
  "../plugins/with-alma-namespace.js",
) as { fixAndroidNamespace: (root: string) => void };

const gradle = `android {
    namespace 'do.alma.app'
    defaultConfig {
        applicationId 'do.alma.app'
    }
}
`;

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tree() {
  const root = mkdtempSync(join(tmpdir(), "alma-android-"));
  roots.push(root);
  mkdirSync(join(root, "app/src/main/java/do/alma/app"), { recursive: true });
  writeFileSync(join(root, "app/build.gradle"), gradle);
  writeFileSync(
    join(root, "app/src/main/java/do/alma/app/MainActivity.kt"),
    "package do.alma.app\n\nclass MainActivity\n",
  );
  writeFileSync(
    join(root, "app/src/main/AndroidManifest.xml"),
    '<manifest>\n  <activity android:name=".MainActivity" />\n</manifest>\n',
  );
  return root;
}

describe("Android namespace", () => {
  it("moves the reserved package and keeps the Play application id", () => {
    const root = tree();
    fixAndroidNamespace(root);

    const next = readFileSync(join(root, "app/build.gradle"), "utf8");
    expect(next).toContain("namespace 'app.alma'");
    expect(next).toContain("applicationId 'do.alma.app'");
    expect(next).not.toContain("namespace 'do.alma.app'");
    expect(readFileSync(join(root, "app/src/main/java/app/alma/MainActivity.kt"), "utf8")).toBe(
      "package app.alma\n\nclass MainActivity\n",
    );
    expect(readFileSync(join(root, "app/src/main/AndroidManifest.xml"), "utf8")).toContain(
      'android:name=".MainActivity"',
    );

    fixAndroidNamespace(root);
    expect(readFileSync(join(root, "app/build.gradle"), "utf8")).toContain(
      "applicationId 'do.alma.app'",
    );
  });

  it("refuses a missing namespace and an existing destination", () => {
    const missing = tree();
    writeFileSync(join(missing, "app/build.gradle"), "android {\n    namespace 'com.other'\n}\n");
    expect(() => fixAndroidNamespace(missing)).toThrow(/Expected ALMA namespace/);

    const occupied = tree();
    mkdirSync(join(occupied, "app/src/main/java/app/alma"), { recursive: true });
    writeFileSync(join(occupied, "app/src/main/java/app/alma/MainActivity.kt"), "existing");
    expect(() => fixAndroidNamespace(occupied)).toThrow(/Duplicate source/);
  });
});

it("keeps the Play ID in authorities, URL schemes and code literals", () => {
  const root = tree();
  const manifest = join(root, "app/src/main/AndroidManifest.xml");
  writeFileSync(
    manifest,
    '<provider android:name="do.alma.app.Provider" android:authorities="do.alma.app.files"/><data android:scheme="do.alma.app"/>',
  );
  writeFileSync(
    join(root, "app/src/main/java/do/alma/app/Helper.java"),
    'package do.alma.app;\nimport do.alma.app.R;\nclass Helper { String id = "do.alma.app"; }',
  );
  fixAndroidNamespace(root);
  expect(readFileSync(manifest, "utf8")).toEqual(
    '<provider android:name="app.alma.Provider" android:authorities="do.alma.app.files"/><data android:scheme="do.alma.app"/>',
  );
  expect(readFileSync(join(root, "app/src/main/java/app/alma/Helper.java"), "utf8")).toEqual(
    'package app.alma;\nimport app.alma.R;\nclass Helper { String id = "do.alma.app"; }',
  );
});

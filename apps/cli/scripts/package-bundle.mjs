import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

const { name, version, description, license, type, repository, engines, publishConfig, bin } =
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

// The executable is self-contained. Its registry manifest needs no workspace dependencies.
const manifest = {
  name: "@web-do-cloud/alma-cli",
  version,
  description,
  license,
  type,
  repository,
  engines,
  publishConfig,
  bin: { alma: bin.alma.replace("./dist/", "./") },
  files: ["alma.js"],
};
writeFileSync(
  new URL("../dist/package.json", import.meta.url),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
copyFileSync(
  new URL("../README.md", import.meta.url),
  new URL("../dist/README.md", import.meta.url),
);
copyFileSync(
  new URL("../../../LICENSE", import.meta.url),
  new URL("../dist/LICENSE", import.meta.url),
);

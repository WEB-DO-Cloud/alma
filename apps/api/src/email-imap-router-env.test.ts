import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function routerEnvBlock(): string {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "router.ts"), "utf8");
  const start = source.indexOf("export function routerEnv");
  return source.slice(start, source.indexOf("\n}", start));
}

describe("createRouter env", () => {
  it("passes the email mailbox flag into the router, so detect and test are not 404 when the flag is on", () => {
    expect(routerEnvBlock()).toMatch(/emailImapConnector:\s*env\.emailImapConnector/);
  });

  it("passes the Composio integrations flag into the router", () => {
    expect(routerEnvBlock()).toMatch(/composioIntegrations:\s*env\.composioIntegrations/);
  });
});

import { describe, expect, it } from "vitest";
import { OrganizationLoginOrigin, OrganizationVaultCredentialPut } from "./organization-vault.js";

describe("organization login site", () => {
  it("keeps only the HTTPS origin", () => {
    expect(OrganizationLoginOrigin.parse("https://example.test:443/sign-in?next=home")).toBe(
      "https://example.test",
    );
  });

  it.each([
    "http://example.test",
    "https://example.test:8443",
    "blob:https://example.test/fake",
    "https://fake:fake@example.test",
  ])("rejects %s", (site) => {
    expect(OrganizationLoginOrigin.safeParse(site).success).toBe(false);
  });
});

describe("organization shared credentials", () => {
  it("accepts an API key and a command variable, and refuses a login", () => {
    expect(
      OrganizationVaultCredentialPut.safeParse({
        destination: {
          name: "hostex",
          origin: "https://api.example.test",
          auth: { type: "bearer" },
        },
        value: "token",
      }).success,
    ).toBe(true);
    expect(
      OrganizationVaultCredentialPut.safeParse({
        destination: { name: "hostex-token", origin: "", auth: { type: "command" } },
        value: "token",
      }).success,
    ).toBe(true);
    expect(
      OrganizationVaultCredentialPut.safeParse({
        destination: {
          name: "site-login",
          origin: "https://example.test",
          auth: { type: "login" },
        },
        value: "secret",
      }).success,
    ).toBe(false);
  });
});

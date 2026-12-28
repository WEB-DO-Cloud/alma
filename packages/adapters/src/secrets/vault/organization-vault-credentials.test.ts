import { describe, expect, it, vi } from "vitest";
import { listBotSecrets, loadCommandVariables, storeBotSecret } from "../bot-secrets.js";
import { fakeDatabase } from "../bot-secrets.test-support.js";
import { EncryptedSecretStore } from "../secrets.js";

const scope = { userId: "user-1", spaceId: "space-1", botId: "bot-1" };
const secretStore = new EncryptedSecretStore("test-only-encryption-key");

async function sealed(id: string, value: string) {
  return (
    await secretStore.put(
      value,
      {
        operationId: id,
        traceId: id,
        userId: "user-1",
        spaceId: "space-1",
        signal: new AbortController().signal,
      },
      { recordId: id },
    )
  ).ciphertext;
}

function withShared(db: ReturnType<typeof fakeDatabase>, rows: Array<Record<string, unknown>>) {
  vi.spyOn(db.prisma.organizationVaultCredential, "findMany").mockResolvedValue(rows as never);
}

describe("organization shared vault credentials", () => {
  it("lets a bot use a shared API key the member has not saved", async () => {
    const db = fakeDatabase();
    const id = "org-key-1";
    withShared(db, [
      {
        id,
        organizationId: "org-1",
        name: "hostex",
        title: "Hostex",
        note: "",
        origin: "https://api.example.test",
        auth: { type: "bearer" },
        ciphertext: await sealed(id, "shared-token-value"),
        policy: "allow",
        grants: [],
      },
    ]);
    expect((await listBotSecrets(db.prisma, secretStore, scope)).map((item) => item.name)).toEqual([
      "hostex",
    ]);
  });

  it("lets the member's own item of the same name win", async () => {
    const db = fakeDatabase();
    await storeBotSecret({
      prisma: db.prisma,
      secretStore,
      scope: { userId: "user-1", spaceId: "space-1" },
      destination: { name: "hostex", origin: "https://api.example.test", auth: { type: "bearer" } },
      plaintext: "member-token-value",
    });
    const id = "org-key-1";
    withShared(db, [
      {
        id,
        organizationId: "org-1",
        name: "hostex",
        title: "Hostex",
        note: "",
        origin: "https://api.example.test",
        auth: { type: "bearer" },
        ciphertext: await sealed(id, "shared-token-value"),
        policy: "allow",
        grants: [],
      },
    ]);
    expect((await listBotSecrets(db.prisma, secretStore, scope)).map((item) => item.name)).toEqual([
      "hostex",
    ]);
  });

  it("exports a shared command variable unless the member already has that variable", async () => {
    const db = fakeDatabase();
    const id = "org-var-1";
    withShared(db, [
      {
        id,
        organizationId: "org-1",
        name: "hostex-token",
        title: "",
        note: "",
        origin: "",
        auth: { type: "command" },
        ciphertext: await sealed(id, "shared-command-value"),
        policy: "allow",
        grants: [],
      },
    ]);
    expect((await loadCommandVariables(db.prisma, secretStore, scope)).env).toEqual({
      HOSTEX_TOKEN: "shared-command-value",
    });
  });

  it("hides a blocked shared credential from a bot", async () => {
    const db = fakeDatabase();
    const id = "org-key-2";
    withShared(db, [
      {
        id,
        organizationId: "org-1",
        name: "hostex",
        title: "",
        note: "",
        origin: "https://api.example.test",
        auth: { type: "bearer" },
        ciphertext: await sealed(id, "shared-token-value"),
        policy: "off",
        grants: [],
      },
    ]);
    expect(await listBotSecrets(db.prisma, secretStore, scope)).toEqual([]);
  });
});

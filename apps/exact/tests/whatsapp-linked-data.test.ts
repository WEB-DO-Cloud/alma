import { encode } from "uqr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { whatsappLinkedSources } from "../logic/settings/whatsapp-linked.ts";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../logic/api/client.ts", () => {
  class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  class Refusal extends Error {}
  return {
    ApiError,
    Refusal,
    rpc,
    reply: async (work: () => Promise<void>) => {
      try {
        await work();
        return { error: "" };
      } catch (error) {
        return { error: error instanceof Error ? error.message : "unavailable" };
      }
    },
  };
});

const store = {} as Parameters<typeof whatsappLinkedSources.whatsappLinkedOverview>[1];
const storage = {} as Parameters<typeof whatsappLinkedSources.whatsappLinkedOverview>[2];
const scope = { space: "space-a" };
function bots() {
  return [
    { id: "private", name: "Private", ownerId: "owner", conversationMode: "private" },
    { id: "other", name: "Other", ownerId: "foreign", conversationMode: "private" },
    { id: "shared", name: "Shared", ownerId: "owner", conversationMode: "shared" },
    { id: "claimed", name: "Claimed", ownerId: "owner", conversationMode: "private" },
    { id: "generic", name: "Generic linked", ownerId: "owner", conversationMode: "private" },
  ];
}
beforeEach(() => rpc.mockReset());

describe("Exact WhatsApp linked-device data sources", () => {
  it("does not request bots or credentials for an unavailable installation", async () => {
    rpc.mockResolvedValueOnce({ available: false, connections: [] });
    const result = await whatsappLinkedSources.whatsappLinkedOverview(["space-a"], store, storage);
    expect(result).toMatchObject({ available: false, connections: [], bots: [], error: "" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      store,
      "messaging/whatsappLinked/list",
      undefined,
      scope,
    );
  });
  it("lists only unlinked bots owned by the current user in the requested space", async () => {
    rpc
      .mockResolvedValueOnce({
        available: true,
        connections: [
          { id: "device", botId: "claimed", business: "+33123456789", botName: "Claimed" },
        ],
      })
      .mockResolvedValueOnce({ userId: "owner" })
      .mockResolvedValueOnce({ current: { id: "space-a", bots: bots() } })
      .mockResolvedValueOnce({ identities: [{ botId: "generic" }] });
    const result = await whatsappLinkedSources.whatsappLinkedOverview(["space-a"], store, storage);
    expect(result.bots).toEqual([
      { id: "private", name: "Private" },
      { id: "shared", name: "Shared" },
    ]);
    expect(result.connections).toHaveLength(1);
    expect(rpc.mock.calls.every((call) => call[3].space === "space-a")).toBe(true);
  });
  it("rejects a roster belonging to another space", async () => {
    rpc
      .mockResolvedValueOnce({ available: true, connections: [] })
      .mockResolvedValueOnce({ userId: "owner" })
      .mockResolvedValueOnce({ current: { id: "foreign-space", bots: bots() } })
      .mockResolvedValueOnce({ identities: [] });
    const result = await whatsappLinkedSources.whatsappLinkedOverview(["space-a"], store, storage);
    expect(result.bots).toEqual([]);
    expect(result.error).not.toBe("");
  });
  it("draws a scannable QR locally with a quiet zone without retaining its raw token", async () => {
    const qr = "SYNTHETIC_ONLY_QR";
    rpc.mockResolvedValueOnce({
      id: "device",
      status: { state: "pairing", qr, expiresAt: new Date(Date.now() + 50_000).toISOString() },
    });
    const result = await whatsappLinkedSources.changeWhatsAppLinked(
      ["space-a", "start", "", "private", "+33123456789", "+33612345678"],
      store,
      storage,
    );
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      store,
      "messaging/whatsappLinked/start",
      { botId: "private", business: "+33123456789", recipient: "+33612345678" },
      scope,
    );
    const matrix = encode(qr, { ecc: "M", border: 4 });
    expect(result.modules).toBe(matrix.size);
    const expected = matrix.data
      .flatMap((row, y) => row.flatMap((set, x) => (set ? [`M${x} ${y}h1v1h-1z`] : [])))
      .join("");
    expect(result.path).toBe(expected);
    expect(JSON.stringify(result)).not.toContain(qr);
  });
  it("never displays an expired QR or a QR outside pairing state", async () => {
    for (const status of [
      { state: "pairing", qr: "expired", expiresAt: new Date(0).toISOString() },
      { state: "connected", qr: "ignored", expiresAt: new Date(Date.now() + 50_000).toISOString() },
    ]) {
      rpc.mockResolvedValueOnce(status);
      const result = await whatsappLinkedSources.changeWhatsAppLinked(
        ["space-a", "status", "device", "", "", ""],
        store,
        storage,
      );
      expect(result.path).toBe("");
      expect(result.expiresAt).toBe(0);
    }
  });
  it("starts all-contacts pairing without a second phone number", async () => {
    rpc.mockResolvedValueOnce({
      id: "device",
      status: {
        state: "pairing",
        qr: "SYNTHETIC_ONLY_QR",
        expiresAt: new Date(Date.now() + 50_000).toISOString(),
      },
    });
    const result = await whatsappLinkedSources.changeWhatsAppLinked(
      ["space-a", "start", "", "private", "+33627993951", "*"],
      store,
      storage,
    );
    expect(result.error).toBe("");
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      store,
      "messaging/whatsappLinked/start",
      { botId: "private", business: "+33627993951", recipient: "*" },
      scope,
    );
  });
  it("does not call the pairing endpoint with an invalid number or missing bot", async () => {
    const result = await whatsappLinkedSources.changeWhatsAppLinked(
      ["space-a", "start", "", "", "bad", "+33612345678"],
      store,
      storage,
    );
    expect(result.error).not.toBe("");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("warns when the remote WhatsApp device needs manual unlinking", async () => {
    rpc.mockResolvedValueOnce({ remoteRevoked: false });
    const result = await whatsappLinkedSources.changeWhatsAppLinked(
      ["space-a", "remove", "device", "", "", ""],
      store,
      storage,
    );
    expect(result.warning).toContain("Unlink the device");
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      store,
      "messaging/whatsappLinked/remove",
      { id: "device" },
      scope,
    );
  });
});

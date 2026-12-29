import type { WhatsAppLinkedStatus } from "@rakazo/contracts";
import { encode } from "uqr";
import type { Result, Sources } from "../../app.contract.d.ts";
import { ApiError, Refusal, reply, rpc } from "../api/client.ts";

/** Only a derived QR drawing reaches the view; never keep the pairing token or fetch an image online. */
function qrDrawing(status: WhatsAppLinkedStatus) {
  const expiresAt = Math.min(Date.parse(status.expiresAt ?? "") || 0, Date.now() + 120_000);
  if (
    status.state !== "pairing" ||
    expiresAt <= Date.now() ||
    !status.qr ||
    status.qr.length > 4096
  )
    return { path: "", frame: "", modules: 0, expiresAt: 0 };
  const matrix = encode(status.qr, { ecc: "M", border: 4 });
  const parts: string[] = [];
  for (let y = 0; y < matrix.data.length; y++) {
    const row = matrix.data[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) if (row[x]) parts.push(`M${x} ${y}h1v1h-1z`);
  }
  return {
    path: parts.join(""),
    frame: `0 0 ${matrix.size} ${matrix.size}`,
    modules: matrix.size,
    expiresAt,
  };
}

type Overview = Result<"whatsappLinkedOverview">;
type Change = Result<"changeWhatsAppLinked">;

export const whatsappLinkedSources: Pick<
  Sources,
  "whatsappLinkedOverview" | "changeWhatsAppLinked"
> = {
  whatsappLinkedOverview: async ([spaceId], store): Promise<Overview> => {
    const result: Overview = {
      spaceId,
      loaded: true,
      available: false,
      connections: [],
      bots: [],
      error: "",
    };
    if (!spaceId) return result;
    const options = { space: spaceId };
    const { error } = await reply(async () => {
      try {
        const list = await rpc(store, "messaging/whatsappLinked/list", undefined, options);
        result.available = list.available;
        result.connections = list.connections.map((connection) => ({
          id: connection.id,
          business: connection.business,
          botId: connection.botId,
          botName: connection.botName,
        }));
      } catch (error) {
        // A self-hosted server from before the linked-device pilot still supports other messaging apps.
        if (error instanceof ApiError && error.status === 404) return;
        throw error;
      }
      if (!result.available) return;
      const [me, roster, status] = await Promise.all([
        rpc(store, "me", {}, options),
        rpc(store, "spaces/list", {}, options),
        rpc(store, "messaging/status", {}, options),
      ]);
      if (roster.current.id !== spaceId) throw new Refusal("Choose the current Space again.");
      const claimed = new Set([
        ...result.connections.map((connection) => connection.botId),
        ...status.identities.map((identity) => identity.botId),
      ]);
      result.bots = roster.current.bots
        .filter(
          (bot) =>
            bot.ownerId === me.userId && bot.conversationMode === "private" && !claimed.has(bot.id),
        )
        .map((bot) => ({ id: bot.id, name: bot.name }));
    });
    return { ...result, error };
  },
  changeWhatsAppLinked: async (
    [spaceId, kind, id, botId, business, recipient],
    store,
  ): Promise<Change> => {
    const result: Change = {
      spaceId,
      kind,
      id,
      state: "",
      path: "",
      frame: "",
      modules: 0,
      expiresAt: 0,
      error: "",
      warning: "",
    };
    const { error } = await reply(async () => {
      if (!spaceId) throw new Refusal("Choose a Space first.");
      const options = { space: spaceId };
      let status: WhatsAppLinkedStatus;
      switch (kind) {
        case "start": {
          const number = /^\+[1-9]\d{7,14}$/u;
          const recipientValue = recipient.trim();
          if (
            !botId ||
            !number.test(business.trim()) ||
            (recipientValue !== "*" && !number.test(recipientValue))
          )
            throw new Refusal(
              "Choose a private bot and enter the WhatsApp number, plus a contact number unless every contact is allowed.",
            );
          const started = await rpc(
            store,
            "messaging/whatsappLinked/start",
            { botId, business: business.trim(), recipient: recipientValue },
            options,
          );
          result.id = started.id;
          status = started.status;
          break;
        }
        case "status":
          status = await rpc(store, "messaging/whatsappLinked/status", { id }, options);
          break;
        case "reconnect":
          status = await rpc(store, "messaging/whatsappLinked/reconnect", { id }, options);
          break;
        case "remove": {
          const removed = await rpc(store, "messaging/whatsappLinked/remove", { id }, options);
          result.state = "revoked";
          if (!removed.remoteRevoked)
            result.warning = "ALMA disconnected. Unlink the device from WhatsApp too.";
          return;
        }
        default:
          throw new Refusal("Unknown WhatsApp action.");
      }
      result.state = status.state;
      Object.assign(result, qrDrawing(status));
    });
    return { ...result, error };
  },
};

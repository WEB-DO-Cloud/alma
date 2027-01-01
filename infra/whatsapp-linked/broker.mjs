import { createHmac, timingSafeEqual } from "node:crypto";
import {
  digest,
  idPattern,
  inboundMessage,
  isAllContacts,
  listChats,
  pairKey,
  phonePattern,
  readChat,
  recent,
  recordChatMessage,
  Serial,
  senderPhone,
  validPair,
} from "./session.mjs";

// Injectable transport boundary: tests never instantiate Baileys or connect to WhatsApp.
export function createLinkedBroker({ storage, pairs, origin, secret, driver, fetcher = fetch }) {
  const { makeWASocket, DisconnectReason, initAuthCreds, jidDecode, proto } = driver;
  const serial = new Serial();
  const stateWrites = new Serial();
  const inbound = new Serial();
  const live = new Map();
  const silent = {
    level: "silent",
    child() {
      return this;
    },
    trace() {},
    debug() {},
    info() {},
    warn() {},
    error() {},
    fatal() {},
  };

  function allowed(data) {
    return pairs.has(pairKey(data));
  }
  function validApproval(body, pair) {
    if (typeof body.approval !== "string" || !/^[a-f0-9]{64}$/u.test(body.approval)) return false;
    const expected = createHmac("sha256", secret)
      .update(
        JSON.stringify([pair.business, pair.recipient, pair.userId, pair.spaceId, body.generation]),
      )
      .digest("hex");
    return timingSafeEqual(Buffer.from(body.approval), Buffer.from(expected));
  }
  function write(id, data) {
    return stateWrites.run(id, () => storage.save(id, data));
  }
  function visible(session) {
    if (!session) return { state: "disconnected" };
    if (session.state !== "pairing") return { state: session.state };
    if (!session.qr || session.expiry <= Date.now()) return { state: "expired" };
    return { state: "pairing", qr: session.qr, expiresAt: new Date(session.expiry).toISOString() };
  }

  async function deliver(id, session, message) {
    if (live.get(id) !== session || session.state !== "connected" || !validPair(session.data.pair))
      return;
    const payload = inboundMessage(
      message,
      session.data.pair.recipient,
      jidDecode,
      Date.now(),
      session.data.pair.business,
    );
    if (!payload) return;
    // Do not forward history, group, media, own messages or callbacks from a retired socket.
    const seen = digest(payload.messageId);
    if (session.data.received[seen]) return;
    // Reserve before the callback: an ambiguous failure cannot replay an owner command.
    // The user can resend a failed message; no silent automatic retry.
    session.data.received[seen] = Date.parse(payload.sentAt);
    session.data.lastInbound = Math.max(session.data.lastInbound ?? 0, Date.parse(payload.sentAt));
    session.data.lastInboundBySender ??= {};
    session.data.lastInboundBySender[payload.from] = Math.max(
      session.data.lastInboundBySender[payload.from] ?? 0,
      Date.parse(payload.sentAt),
    );
    recordChatMessage(session.data, {
      phone: payload.from,
      name: payload.fromLabel,
      id: payload.messageId,
      text: payload.text,
      at: payload.sentAt,
      fromMe: false,
    });
    for (const [hash, date] of Object.entries(session.data.received))
      if (!recent(date)) delete session.data.received[hash];
    await write(id, session.data);
    const body = JSON.stringify({ ...payload, generation: session.data.generation });
    const response = await fetcher(
      new URL(`/api/v1/messaging/webhook/whatsapp-linked/${id}`, origin),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "content-type": "application/json",
          "x-alma-signature": "sha256=" + createHmac("sha256", secret).update(body).digest("hex"),
        },
        body,
      },
    );
    if (!response.ok) return;
  }

  async function connect(id, data, restartCount = 0) {
    const session = { data, state: "disconnected", qr: null, expiry: 0 };
    live.set(id, session);
    const auth = {
      creds: data.creds,
      keys: {
        async get(type, ids) {
          const result = {};
          for (const keyId of ids) {
            let value = data.keys[type]?.[keyId];
            if (type === "app-state-sync-key" && value)
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            if (value !== undefined) result[keyId] = value;
          }
          return result;
        },
        async set(changes) {
          if (live.get(id) !== session) return;
          // Baileys may call these while sendMessage is awaiting Signal writes:
          // do not queue behind the HTTP send. Snapshot writes themselves are serialized.
          for (const [type, values] of Object.entries(changes)) {
            data.keys[type] ??= {};
            for (const [keyId, value] of Object.entries(values)) {
              if (value === null) delete data.keys[type][keyId];
              else data.keys[type][keyId] = value;
            }
          }
          await persist();
        },
      },
    };
    let writes = Promise.resolve();
    function persist() {
      writes = writes
        .catch(() => {})
        .then(() => (live.get(id) === session ? write(id, data) : undefined));
      return writes;
    }
    const socket = makeWASocket({
      auth,
      logger: silent,
      emitOwnEvents: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      markOnlineOnConnect: false,
      getMessage: async () => undefined,
    });
    session.socket = socket;
    session.flush = () => writes;
    socket.ev.on("creds.update", (update) => {
      if (live.get(id) !== session) return;
      Object.assign(data.creds, update);
      void persist().catch(() => {
        socket.end();
      });
    });
    socket.ev.on("connection.update", (update) => {
      if (live.get(id) !== session) return;
      if (update.qr) {
        session.state = "pairing";
        session.qr = update.qr;
        session.expiry = Date.now() + 60_000;
      }
      if (update.connection === "open") {
        session.qr = null;
        // Never trust an account different from the explicitly approved number.
        if (senderPhone(socket.user?.id, jidDecode) !== data.pair.business) {
          session.state = "disconnected";
          void socket.logout().catch(() => socket.end());
          return;
        }
        session.state = "connected";
      }
      if (update.connection === "close") {
        session.qr = null;
        session.state = "disconnected";
        // Baileys requires one fresh socket after successful QR authentication.
        // Never retry a revoked, forbidden, replaced, or mismatched device.
        if (
          update.lastDisconnect?.error?.output?.statusCode === DisconnectReason.restartRequired &&
          restartCount < 3
        ) {
          void serial
            .run(id, async () => {
              if (live.get(id) !== session) return;
              await session.flush();
              if (live.get(id) !== session) return;
              await connect(id, data, restartCount + 1);
            })
            .catch(() => {});
        }
      }
    });
    socket.ev.on("messages.upsert", ({ type, messages }) => {
      if (type !== "notify") return;
      for (const message of messages)
        void inbound.run(id, () => deliver(id, session, message)).catch(() => {});
    });
    return session;
  }

  async function action(id, name, body) {
    if (!idPattern.test(id) || !idPattern.test(body.generation ?? ""))
      throw new Error("Invalid generation");
    const existing = live.get(id);
    let data = existing?.data ?? (await storage.load(id));
    if (data && data.generation !== body.generation) throw new Error("Invalid generation");
    if (name === "revoke") {
      if (!data) return { ok: true };
      live.delete(id);
      let remoteRevoked = false;
      if (existing?.socket) {
        try {
          await existing.socket.logout();
          remoteRevoked = true;
        } catch {
          existing.socket.end();
        }
        await existing.flush();
      }
      await stateWrites.run(id, () => storage.remove(id));
      if (!remoteRevoked && data.creds?.registered)
        throw new Error("Manual device unlink required");
      return { ok: true };
    }
    if (name === "start") {
      const { business, recipient, userId, spaceId } = body;
      const pair = { business, recipient, userId, spaceId };
      if (
        !validPair(pair) ||
        (!allowed(pair) && !validApproval(body, pair)) ||
        (data && pairKey(data.pair) !== pairKey(pair))
      )
        throw new Error("Pair not approved");
      if (
        existing &&
        (existing.state === "connected" ||
          (existing.state === "pairing" && existing.expiry > Date.now()))
      )
        return visible(existing);
      if (existing) {
        live.delete(id);
        existing.socket.end();
        await existing.flush();
      }
      data ??= {
        generation: body.generation,
        pair,
        creds: initAuthCreds(),
        keys: {},
        received: {},
        sends: {},
      };
      await write(id, data);
      return visible(await connect(id, data));
    }
    if (!data || !validPair(data.pair)) throw new Error("Unknown session");
    if (name === "status") return visible(existing);
    if (name === "chats" || name === "messages") {
      if (!data) throw new Error("Unknown session");
      if (name === "chats") return { chats: listChats(data, body.limit) };
      const chat = readChat(data, body.chat, body.limit);
      if (!chat) throw new Error("Chat not found");
      await write(id, data);
      return chat;
    }
    const allContacts = isAllContacts(data.pair.recipient);
    const replyWindow = allContacts ? data.lastInboundBySender?.[body.to] : data.lastInbound;
    const allowedRecipient = allContacts
      ? phonePattern.test(body.to) &&
        body.to !== data.pair.business &&
        recent(data.lastInboundBySender?.[body.to])
      : body.to === data.pair.recipient && recent(data.lastInbound);
    if (
      name !== "send" ||
      existing?.state !== "connected" ||
      !allowedRecipient ||
      !recent(replyWindow) ||
      typeof body.body !== "string" ||
      !body.body.trim() ||
      body.body.length > 4096 ||
      typeof body.idempotencyKey !== "string" ||
      !body.idempotencyKey ||
      body.idempotencyKey.length > 1024
    )
      throw new Error("Reply refused");
    const sendKey = digest(body.idempotencyKey);
    const fingerprint = digest(body.to + "\0" + body.body);
    const previous = data.sends[sendKey];
    if (previous) {
      if (previous.fingerprint !== fingerprint || !previous.handle)
        throw new Error("Delivery outcome uncertain");
      return { handle: previous.handle };
    }
    if (Object.keys(data.sends).length >= 100_000) throw new Error("Send ledger full");
    // Persist the reservation before sending. Never repeat a send with an ambiguous outcome.
    data.sends[sendKey] = { fingerprint };
    await write(id, data);
    const result = await existing.socket.sendMessage(body.to.slice(1) + "@s.whatsapp.net", {
      text: body.body,
      linkPreview: null,
    });
    if (!result?.key?.id) throw new Error("Delivery outcome uncertain");
    data.sends[sendKey].handle = result.key.id;
    recordChatMessage(data, {
      phone: body.to,
      id: result.key.id,
      text: body.body,
      at: new Date().toISOString(),
      fromMe: true,
    });
    await write(id, data);
    return { handle: result.key.id };
  }

  return {
    execute(id, name, body) {
      return name === "status"
        ? action(id, name, body)
        : serial.run(id, () => action(id, name, body));
    },
    async close() {
      for (const session of live.values()) {
        session.socket.end();
        await session.flush().catch(() => {});
      }
      live.clear();
    },
  };
}

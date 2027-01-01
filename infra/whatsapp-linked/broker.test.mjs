import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createLinkedBroker } from "./broker.mjs";
import { pairKey } from "./session.mjs";

const id = "a".repeat(32);
const otherId = "b".repeat(32);
const generation = "c".repeat(32);
const pair = {
  business: "+33123456789",
  recipient: "+33612345678",
  userId: "owner",
  spaceId: "space",
};
const otherPair = { ...pair, business: "+33999999999", userId: "other", spaceId: "other-space" };
const secret = "synthetic-only";
function fixture(options = {}) {
  const records = new Map();
  const sockets = [];
  const callbacks = [];
  const sends = [];
  const storage = {
    load: async (key) => structuredClone(records.get(key) ?? null),
    save: async (key, value) => {
      records.set(key, structuredClone(value));
    },
    remove: async (key) => {
      records.delete(key);
    },
  };
  const broker = createLinkedBroker({
    storage,
    pairs: options.pairs ?? new Set([pairKey(pair), pairKey(otherPair)]),
    origin: "https://api.example.test",
    secret,
    driver: {
      makeWASocket: () => {
        const socket = {
          ev: new EventEmitter(),
          user: {},
          sendMessage: async (jid, data) => {
            sends.push({ jid, data });
            return { key: { id: "sent" } };
          },
          end() {},
          logout: async () => {},
        };
        sockets.push(socket);
        return socket;
      },
      DisconnectReason: { restartRequired: 515 },
      initAuthCreds: () => ({}),
      jidDecode: (jid) => {
        const [user, server] = jid.split("@");
        return { user, server };
      },
      proto: {},
    },
    fetcher: async (url, options) => {
      callbacks.push({ url, options });
      return new Response(null, { status: 204 });
    },
  });
  return { broker, records, sockets, callbacks, sends };
}
test("two independently authorized QR sessions, signed inbound and deduplicated reply", async () => {
  const { broker, sockets, records, callbacks, sends } = fixture();
  try {
    await assert.rejects(broker.execute(id, "start", { ...pair, userId: "foreign", generation }));
    await broker.execute(id, "start", { ...pair, generation });
    await broker.execute(otherId, "start", { ...otherPair, generation });
    assert.equal(sockets.length, 2);
    sockets[0].ev.emit("connection.update", { qr: "test-qr-a" });
    sockets[1].ev.emit("connection.update", { qr: "test-qr-b" });
    assert.equal((await broker.execute(id, "status", { generation })).qr, "test-qr-a");
    assert.equal((await broker.execute(otherId, "status", { generation })).qr, "test-qr-b");
    sockets[0].user.id = "33123456789@s.whatsapp.net";
    sockets[0].ev.emit("connection.update", { connection: "open" });
    assert.deepEqual(await broker.execute(id, "status", { generation }), { state: "connected" });
    const reply = { generation, to: pair.recipient, body: "Hello", idempotencyKey: "msg:1" };
    await assert.rejects(broker.execute(id, "send", reply));
    const message = {
      key: { fromMe: false, remoteJid: "33612345678@s.whatsapp.net", id: "incoming" },
      messageTimestamp: Date.now() / 1000,
      message: { conversation: "Hi" },
    };
    sockets[0].ev.emit("messages.upsert", { type: "notify", messages: [message, message] });
    for (let n = 0; n < 20 && callbacks.length === 0; n++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(callbacks.length, 1);
    assert.equal(callbacks[0].url.pathname, `/api/v1/messaging/webhook/whatsapp-linked/${id}`);
    assert.equal(
      callbacks[0].options.headers["x-alma-signature"],
      "sha256=" + createHmac("sha256", secret).update(callbacks[0].options.body).digest("hex"),
    );
    assert.deepEqual(await broker.execute(id, "send", reply), { handle: "sent" });
    assert.deepEqual(await broker.execute(id, "send", reply), { handle: "sent" });
    assert.equal(sends.length, 1);
    await assert.rejects(broker.execute(id, "send", { ...reply, body: "different" }));
    await assert.rejects(broker.execute(id, "send", { ...reply, to: "+33699999999" }));
    await broker.execute(id, "revoke", { generation });
    assert.equal(records.has(id), false);
    assert.equal(records.has(otherId), true);
    await assert.rejects(broker.execute(id, "send", reply));
  } finally {
    await broker.close();
  }
});

test("a database-approved pair starts with the API signature and keeps working", async () => {
  const { broker, records } = fixture({ pairs: new Set() });
  try {
    const body = { ...pair, generation };
    await assert.rejects(broker.execute(id, "start", body));
    const approval = createHmac("sha256", secret)
      .update(
        JSON.stringify([pair.business, pair.recipient, pair.userId, pair.spaceId, generation]),
      )
      .digest("hex");
    await broker.execute(id, "start", { ...body, approval });
    assert.equal(records.has(id), true);
    assert.deepEqual(await broker.execute(id, "status", { generation }), {
      state: "disconnected",
    });
    await broker.execute(id, "revoke", { generation });
    assert.equal(records.has(id), false);
  } finally {
    await broker.close();
  }
});

test("all-contacts sessions deliver any sender and reply only to that contact", async () => {
  const allPair = { ...pair, recipient: "*" };
  const records = new Map();
  const sockets = [];
  const callbacks = [];
  const sends = [];
  const broker = createLinkedBroker({
    storage: {
      load: async (key) => structuredClone(records.get(key) ?? null),
      save: async (key, value) => {
        records.set(key, structuredClone(value));
      },
      remove: async (key) => {
        records.delete(key);
      },
    },
    pairs: new Set([pairKey(allPair)]),
    origin: "https://api.example.test",
    secret,
    driver: {
      makeWASocket: () => {
        const socket = {
          ev: new EventEmitter(),
          user: {},
          sendMessage: async (jid, data) => {
            sends.push({ jid, data });
            return { key: { id: "sent" } };
          },
          end() {},
          logout: async () => {},
        };
        sockets.push(socket);
        return socket;
      },
      DisconnectReason: { restartRequired: 515 },
      initAuthCreds: () => ({}),
      jidDecode: (jid) => {
        const [user, server] = jid.split("@");
        return { user, server };
      },
      proto: {},
    },
    fetcher: async (url, options) => {
      callbacks.push({ url, options });
      return new Response(null, { status: 204 });
    },
  });
  try {
    await broker.execute(id, "start", { ...allPair, generation });
    sockets[0].user.id = "33123456789@s.whatsapp.net";
    sockets[0].ev.emit("connection.update", { connection: "open" });
    const first = {
      key: { fromMe: false, remoteJid: "33611111111@s.whatsapp.net", id: "one" },
      pushName: "Ada",
      messageTimestamp: Date.now() / 1000,
      message: { conversation: "Hi" },
    };
    const second = {
      key: { fromMe: false, remoteJid: "33622222222@s.whatsapp.net", id: "two" },
      messageTimestamp: Date.now() / 1000,
      message: { conversation: "Hello" },
    };
    sockets[0].ev.emit("messages.upsert", { type: "notify", messages: [first, second] });
    for (let n = 0; n < 40 && callbacks.length < 2; n++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(callbacks.length, 2);
    assert.equal(JSON.parse(callbacks[0].options.body).from, "+33611111111");
    assert.equal(JSON.parse(callbacks[0].options.body).fromLabel, "Ada");
    assert.equal(JSON.parse(callbacks[1].options.body).from, "+33622222222");
    await broker.execute(id, "send", {
      generation,
      to: "+33611111111",
      body: "Reply Ada",
      idempotencyKey: "msg:ada",
    });
    await broker.execute(id, "send", {
      generation,
      to: "+33622222222",
      body: "Reply other",
      idempotencyKey: "msg:other",
    });
    assert.deepEqual(
      sends.map((item) => item.jid),
      ["33611111111@s.whatsapp.net", "33622222222@s.whatsapp.net"],
    );
    await assert.rejects(
      broker.execute(id, "send", {
        generation,
        to: "+33633333333",
        body: "Nope",
        idempotencyKey: "msg:unknown",
      }),
    );
    await assert.rejects(
      broker.execute(id, "send", {
        generation,
        to: allPair.business,
        body: "Nope",
        idempotencyKey: "msg:self",
      }),
    );
  } finally {
    await broker.close();
  }
});
test("recent chats are stored after inbound text and can be listed and read", async () => {
  const { broker, sockets } = fixture();
  try {
    await broker.execute(id, "start", { ...pair, generation });
    sockets[0].user.id = "33123456789@s.whatsapp.net";
    sockets[0].ev.emit("connection.update", { connection: "open" });
    const message = {
      key: { fromMe: false, remoteJid: "33612345678@s.whatsapp.net", id: "incoming-chat" },
      messageTimestamp: Date.now() / 1000,
      pushName: "Alex",
      message: { conversation: "Hi there" },
    };
    sockets[0].ev.emit("messages.upsert", { type: "notify", messages: [message] });
    for (let n = 0; n < 20; n++) {
      const listed = await broker.execute(id, "chats", { generation, limit: 10 });
      if (listed.chats.length) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const listed = await broker.execute(id, "chats", { generation, limit: 10 });
    assert.equal(listed.chats[0].phone, pair.recipient);
    assert.equal(listed.chats[0].name, "Alex");
    assert.equal(listed.chats[0].preview, "Hi there");
    assert.equal(listed.chats[0].unread, 1);
    const chat = await broker.execute(id, "messages", {
      generation,
      chat: pair.recipient,
      limit: 20,
    });
    assert.equal(chat.messages[0].text, "Hi there");
    const again = await broker.execute(id, "chats", { generation, limit: 10 });
    assert.equal(again.chats[0].unread, 0);
  } finally {
    await broker.close();
  }
});
test("incorrect business account cannot become connected", async () => {
  const { broker, sockets } = fixture();
  try {
    await broker.execute(id, "start", { ...pair, generation });
    sockets[0].user.id = "33699999999@s.whatsapp.net";
    sockets[0].ev.emit("connection.update", { connection: "open" });
    assert.deepEqual(await broker.execute(id, "status", { generation }), { state: "disconnected" });
    await assert.rejects(broker.execute(id, "status", { generation: "d".repeat(32) }));
  } finally {
    await broker.close();
  }
});

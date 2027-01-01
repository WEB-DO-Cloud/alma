import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { EncryptedSessions, eligible, inboundMessage, Serial, senderPhone } from "./session.mjs";

const id = "a".repeat(32);
const second = "b".repeat(32);
test("session credentials are encrypted and bound to each installation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "alma-wa-test-"));
  try {
    const storage = new EncryptedSessions(dir, randomBytes(32), {});
    await storage.save(id, { creds: "synthetic-secret" });
    assert.deepEqual(await storage.load(id), { creds: "synthetic-secret" });
    assert.equal(
      (await readFile(storage.path(id))).includes(Buffer.from("synthetic-secret")),
      false,
    );
    await copyFile(storage.path(id), storage.path(second));
    await assert.rejects(storage.load(second));
    await assert.rejects(async () => storage.path("../escape"));
    await storage.remove(id);
    assert.equal(await storage.load(id), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("serial operations complete in order, including after failure", async () => {
  const queue = new Serial();
  const result = [];
  await Promise.allSettled([
    queue.run(id, async () => {
      result.push(1);
      throw new Error("synthetic");
    }),
    queue.run(id, async () => {
      result.push(2);
    }),
  ]);
  assert.deepEqual(result, [1, 2]);
});
const decode = (jid) => {
  const [user, server] = jid.split("@");
  return { user: user.split(":")[0], server };
};
test("only approved live text DMs can enter ALMA", () => {
  const recipient = "+33612345678";
  const now = Date.now();
  const message = {
    key: { fromMe: false, remoteJid: "33612345678@s.whatsapp.net", id: "sample" },
    messageTimestamp: now / 1000,
    message: { conversation: "Hello" },
  };
  assert.equal(inboundMessage(message, recipient, decode, now).text, "Hello");
  for (const key of [
    { ...message.key, fromMe: true },
    { ...message.key, remoteJid: "33612345678@g.us" },
    { ...message.key, remoteJid: "33612345678@lid" },
    { ...message.key, remoteJid: "33699999999@s.whatsapp.net" },
  ]) {
    assert.equal(inboundMessage({ ...message, key }, recipient, decode, now), null);
  }
  assert.equal(inboundMessage({ ...message, messageTimestamp: 0 }, recipient, decode, now), null);
  assert.equal(
    inboundMessage({ ...message, message: { imageMessage: {} } }, recipient, decode, now),
    null,
  );
  assert.equal(senderPhone("33612345678:1@s.whatsapp.net", decode), recipient);
});
test("all-contacts mode accepts any live DM and ignores status, groups and the linked account", () => {
  const now = Date.now();
  const message = {
    key: { fromMe: false, remoteJid: "33699999999@s.whatsapp.net", id: "sample" },
    pushName: "Marie",
    messageTimestamp: now / 1000,
    message: { conversation: "Hello" },
  };
  const accepted = inboundMessage(message, "*", decode, now, "+33627993951");
  assert.equal(accepted.from, "+33699999999");
  assert.equal(accepted.fromLabel, "Marie");
  assert.equal(accepted.text, "Hello");
  assert.equal(
    inboundMessage(
      { ...message, key: { ...message.key, remoteJid: "status@broadcast" } },
      "*",
      decode,
      now,
      "+33627993951",
    ),
    null,
  );
  assert.equal(
    inboundMessage(
      { ...message, key: { ...message.key, remoteJid: "33699999999@g.us" } },
      "*",
      decode,
      now,
      "+33627993951",
    ),
    null,
  );
  assert.equal(
    inboundMessage(
      { ...message, key: { ...message.key, remoteJid: "33627993951@s.whatsapp.net" } },
      "*",
      decode,
      now,
      "+33627993951",
    ),
    null,
  );
  assert.equal(
    inboundMessage(
      {
        ...message,
        key: {
          ...message.key,
          remoteJid: "abcd@lid",
          remoteJidAlt: "33699999999@s.whatsapp.net",
        },
      },
      "*",
      decode,
      now,
      "+33627993951",
    ).from,
    "+33699999999",
  );
});
test("Dominican Republic NANP numbers are eligible; other +1 area codes are not", () => {
  for (const phone of ["+18095550111", "+18295550111", "+18495550111"]) {
    assert.equal(eligible(phone), true);
  }
  assert.equal(eligible("+12125550111"), false);
  assert.equal(eligible("+14165550111"), false);
});

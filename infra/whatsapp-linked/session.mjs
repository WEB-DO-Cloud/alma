// No WhatsApp socket is created at import time. The broker must be explicitly started
// by an operator with documented provider and account authorization.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const idPattern = /^[a-f0-9]{32}$/u;
export const phonePattern = /^\+[1-9]\d{7,14}$/u;
export const allContactsRecipient = "*";
export const isAllContacts = (recipient) => recipient === allContactsRecipient;
export const windowMs = 86_400_000;
export const recent = (ms, now = Date.now()) =>
  Number.isFinite(ms) && ms <= now + 60_000 && ms > now - windowMs;
export const pairKey = ({ business, recipient, userId, spaceId }) =>
  JSON.stringify([business, recipient, userId, spaceId]);
export function eligible(phone) {
  return (
    typeof phone === "string" &&
    phonePattern.test(phone) &&
    /^(\+(?:30|31|32|33|34|36|39|40|43|45|46|47|48|49|55|90|35[1246-9]|370|371|372|385|386|420|421|423|1809|1829|1849))/u.test(
      phone,
    )
  );
}
export function validPair(pair) {
  if (
    !pair ||
    typeof pair.business !== "string" ||
    typeof pair.userId !== "string" ||
    !pair.userId ||
    typeof pair.spaceId !== "string" ||
    !pair.spaceId ||
    !eligible(pair.business)
  )
    return false;
  if (isAllContacts(pair.recipient)) return true;
  return eligible(pair.recipient) && pair.business !== pair.recipient;
}

export class EncryptedSessions {
  constructor(dir, key, codec) {
    this.dir = dir;
    this.key = key;
    this.codec = codec;
  }
  path(id) {
    if (!idPattern.test(id)) throw new Error("Invalid id");
    return join(this.dir, id + ".enc");
  }
  async load(id) {
    let bytes;
    try {
      bytes = await readFile(this.path(id));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
    const nonce = bytes.subarray(0, 12);
    const tag = bytes.subarray(12, 28);
    const decipher = createDecipheriv("aes-256-gcm", this.key, nonce);
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(tag);
    return JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(),
      this.codec.reviver,
    );
  }
  async save(id, data) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(Buffer.from(id));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(data, this.codec.replacer)),
      cipher.final(),
    ]);
    const tmp = this.path(id) + "." + randomBytes(8).toString("hex");
    await writeFile(tmp, Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]), {
      mode: 0o600,
      flag: "wx",
    });
    try {
      await rename(tmp, this.path(id));
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }
  async remove(id) {
    await unlink(this.path(id)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

// One broker process per encrypted store. Queue all state changes for one
// installation, including Signal key writes and idempotent send reservations.
export class Serial {
  pending = new Map();
  run(id, fn) {
    const result = (this.pending.get(id) ?? Promise.resolve()).catch(() => {}).then(fn);
    const settled = result.catch(() => {});
    this.pending.set(id, settled);
    void settled.finally(() => {
      if (this.pending.get(id) === settled) this.pending.delete(id);
    });
    return result;
  }
}
export function senderPhone(jid, decode) {
  if (typeof jid !== "string") return null;
  const value = decode(jid);
  if (!value || !["s.whatsapp.net", "c.us"].includes(value.server)) return null;
  const phone = "+" + value.user;
  return phonePattern.test(phone) ? phone : null;
}
function inboundSender(message, decode) {
  return (
    senderPhone(message.key?.remoteJid, decode) ?? senderPhone(message.key?.remoteJidAlt, decode)
  );
}
function ignoredChat(jid) {
  return (
    typeof jid !== "string" ||
    jid === "status@broadcast" ||
    jid.endsWith("@broadcast") ||
    jid.endsWith("@g.us")
  );
}
export function inboundMessage(message, recipient, decode, now = Date.now(), business) {
  if (message.key?.fromMe !== false || ignoredChat(message.key.remoteJid)) return null;
  const from = inboundSender(message, decode);
  if (!from) return null;
  if (isAllContacts(recipient)) {
    if (business && from === business) return null;
  } else if (from !== recipient) return null;
  if (!/^[A-Za-z0-9_.:-]{1,160}$/u.test(message.key.id ?? "")) return null;
  const timestamp = Number(message.messageTimestamp) * 1000;
  if (!recent(timestamp, now)) return null;
  const text = message.message?.conversation ?? message.message?.extendedTextMessage?.text;
  if (typeof text !== "string" || !text.trim() || text.length > 16_384) return null;
  const fromLabel =
    typeof message.pushName === "string" && message.pushName.trim()
      ? message.pushName.trim().slice(0, 128)
      : undefined;
  return {
    messageId: message.key.id,
    from,
    ...(fromLabel ? { fromLabel } : {}),
    text: text.trim(),
    sentAt: new Date(timestamp).toISOString(),
  };
}
export function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export const CHAT_LIMIT = 50;
export const CHAT_MESSAGE_LIMIT = 40;
export const CHAT_TEXT_LIMIT = 4096;

/** Keep a bounded recent-chat log in the encrypted session. History sync stays off. */
export function recordChatMessage(data, entry) {
  const phone = entry.phone;
  if (!phonePattern.test(phone) || typeof entry.text !== "string" || !entry.text.trim()) return;
  data.chats ??= {};
  data.chats[phone] ??= { name: "", unread: 0, messages: [] };
  const chat = data.chats[phone];
  if (entry.name) chat.name = String(entry.name).slice(0, 128);
  const text = entry.text.trim().slice(0, CHAT_TEXT_LIMIT);
  chat.messages.push({
    id: String(entry.id).slice(0, 160),
    text,
    at: entry.at,
    fromMe: entry.fromMe === true,
  });
  if (chat.messages.length > CHAT_MESSAGE_LIMIT)
    chat.messages.splice(0, chat.messages.length - CHAT_MESSAGE_LIMIT);
  chat.lastText = text;
  chat.lastAt = entry.at;
  if (!entry.fromMe) chat.unread = (chat.unread ?? 0) + 1;
  const ranked = Object.entries(data.chats).sort(
    (left, right) => Date.parse(right[1].lastAt ?? 0) - Date.parse(left[1].lastAt ?? 0),
  );
  data.chats = Object.fromEntries(ranked.slice(0, CHAT_LIMIT));
}

export function listChats(data, limit = 10) {
  const take = Math.min(Math.max(Number(limit) || 10, 1), CHAT_LIMIT);
  return Object.entries(data.chats ?? {})
    .map(([phone, chat]) => ({
      phone,
      name: chat.name || phone,
      preview: (chat.lastText ?? "").slice(0, 160),
      at: chat.lastAt ?? null,
      unread: chat.unread ?? 0,
    }))
    .sort((left, right) => Date.parse(right.at ?? 0) - Date.parse(left.at ?? 0))
    .slice(0, take);
}

export function readChat(data, chat, limit = 20) {
  const take = Math.min(Math.max(Number(limit) || 20, 1), CHAT_MESSAGE_LIMIT);
  const needle = String(chat ?? "").trim();
  const entries = Object.entries(data.chats ?? {});
  const byPhone = entries.find(([phone]) => phone === needle);
  const byName = entries.filter(
    ([, row]) => row.name && row.name.toLowerCase() === needle.toLowerCase(),
  );
  const match = byPhone ?? (byName.length === 1 ? byName[0] : null);
  if (!match) return null;
  const [phone, row] = match;
  row.unread = 0;
  return {
    phone,
    name: row.name || phone,
    messages: (row.messages ?? []).slice(-take),
  };
}

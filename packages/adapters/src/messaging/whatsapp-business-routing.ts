import { arrayField, stringField } from "./messaging-platform-descriptor.js";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export const DEFAULT_WHATSAPP_DEBOUNCE_MS = 5_000;
export const MAX_WHATSAPP_DEBOUNCE_MS = 30_000;

const E164_RE = /^\+[1-9]\d{6,14}$/u;
const SCOPED_PREFIX_RE = /^[0-9a-f]{32}:/u;
const REACTION_TEXT_RE = /^\[Reaction(?::.*)?\]$/iu;
const HAS_ALNUM_RE = /[\p{L}\p{N}]/u;

/**
 * Short acknowledgements across Spanish, English, and French that should be
 * stored in the conversation without waking the bot when sent alone.
 */
const TRIVIAL_ACKS = new Set([
  "ok",
  "okay",
  "okey",
  "okis",
  "k",
  "kk",
  "dale",
  "listo",
  "perfecto",
  "genial",
  "super",
  "excelente",
  "bien",
  "bueno",
  "vale",
  "claro",
  "si",
  "yes",
  "yep",
  "yup",
  "yeah",
  "sure",
  "got it",
  "noted",
  "understood",
  "entendido",
  "recibido",
  "gracias",
  "muchas gracias",
  "mil gracias",
  "thanks",
  "thank you",
  "thx",
  "ty",
  "merci",
  "merci beaucoup",
  "d'accord",
  "daccord",
  "parfait",
  "tres bien",
  "de nada",
  "you're welcome",
  "np",
  "no problem",
  "cool",
  "nice",
  "great",
  "awesome",
  "sounds good",
  "perfect",
  "all good",
  "todo bien",
  "todo claro",
  "todo perfecto",
  "muy bien",
  "esta bien",
  "si claro",
  "claro que si",
  "ok gracias",
  "si gracias",
  "dale gracias",
  "listo gracias",
  "perfecto gracias",
  "excelente gracias",
  "ok perfecto",
  "ok listo",
  "ok dale",
  "ok bien",
  "ya",
  "aja",
  "mhm",
  "hmm",
]);

/** Clamp per-installation debounce delay to [0, 30_000] ms; defaults to 5_000 ms. */
export function clampWhatsAppDebounceMs(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_WHATSAPP_DEBOUNCE_MS;
  const rounded = Math.round(value);
  if (rounded < 0) return 0;
  if (rounded > MAX_WHATSAPP_DEBOUNCE_MS) return MAX_WHATSAPP_DEBOUNCE_MS;
  return rounded;
}

/**
 * Normalize a WhatsApp phone number or scoped address into strict E.164 format
 * (for example "+18099198808"). Returns null when the value is not a valid phone.
 */
export function normalizeWhatsAppPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.toLowerCase().startsWith("whatsapp:")) {
    value = value.slice("whatsapp:".length);
  }
  if (SCOPED_PREFIX_RE.test(value)) {
    value = value.slice(33);
  }
  // Remove spaces, hyphens, parentheses, and dots commonly typed in phone numbers.
  const stripped = value.replace(/[\s().-]+/gu, "");
  if (!stripped) return null;
  const normalized = stripped.startsWith("+")
    ? stripped
    : stripped.startsWith("00")
      ? `+${stripped.slice(2)}`
      : `+${stripped}`;
  return E164_RE.test(normalized) ? normalized : null;
}

/**
 * Extract the recipient's E.164 phone number from a raw WhatsApp thread id
 * (`whatsapp:<phoneNumberId>:<waId>`) or raw address.
 */
export function extractRecipientPhoneFromWhatsAppThread(rawThreadId: string): string | null {
  if (!rawThreadId.startsWith("whatsapp:")) return normalizeWhatsAppPhone(rawThreadId);
  const parts = rawThreadId.split(":");
  const waId = parts.at(-1);
  return normalizeWhatsAppPhone(waId);
}

export type WhatsAppTrivialCheckInput = {
  text?: string | null;
  attachments?: readonly { name?: string | null; mimeType?: string | null }[];
  isReaction?: boolean;
};

function isStickerAttachment(attachment: {
  name?: string | null;
  mimeType?: string | null;
}): boolean {
  const name = attachment.name?.trim().toLowerCase() ?? "";
  return name === "sticker" || name === "sticker.webp";
}

function normalizeAckText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/^[\s.,!¡…]+|[\s.,!¡…]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * True when an inbound WhatsApp Business message is a reaction, sticker, empty,
 * emoji-only, or a short trivial acknowledgement ("ok", "👍", "gracias", etc.)
 * that should be recorded in the conversation without waking the bot.
 */
export function isTrivialWhatsAppMessage(input: WhatsAppTrivialCheckInput): boolean {
  if (input.isReaction) return true;
  const attachments = input.attachments ?? [];
  const text = (input.text ?? "").trim();

  if (attachments.length > 0) {
    const allStickers = attachments.every(isStickerAttachment);
    if (!allStickers) return false;
    return !text || text === "[Sticker]";
  }

  if (!text) return true;
  if (text === "[Sticker]" || REACTION_TEXT_RE.test(text)) return true;

  // Emoji-only or punctuation-only messages (no letters or digits).
  if (!HAS_ALNUM_RE.test(text)) return true;

  // Any question or longer text is substantive.
  if (text.includes("?") || text.includes("¿") || text.length > 40) return false;

  const normalized = normalizeAckText(text);
  if (!normalized) return true;
  return TRIVIAL_ACKS.has(normalized);
}

/**
 * A debounced batch is trivial only if every message in it is trivial.
 * For example, "ok" followed 2s later by "check my booking" wakes the bot once.
 */
export function isTrivialWhatsAppBatch(messages: readonly WhatsAppTrivialCheckInput[]): boolean {
  if (messages.length === 0) return true;
  return messages.every((message) => isTrivialWhatsAppMessage(message));
}

export type ParsedWhatsAppReaction = {
  handle: string;
  from: string;
  fromLabel: string | null;
  phoneNumberId: string;
  emoji: string;
  sentAt?: Date;
};

/**
 * Extract WhatsApp Cloud API reaction events from a verified webhook payload.
 * Reactions are stored in the conversation without waking the bot.
 */
export function parseWhatsAppReactions(payload: unknown): ParsedWhatsAppReaction[] {
  const reactions: ParsedWhatsAppReaction[] = [];
  for (const entry of arrayField(asRecord(payload), "entry")) {
    for (const change of arrayField(asRecord(entry), "changes")) {
      const value = asRecord(asRecord(change)?.value);
      if (!value) continue;
      const metadata = asRecord(value.metadata);
      const phoneNumberId = metadata ? stringField(metadata, "phone_number_id") : undefined;
      if (!phoneNumberId) continue;

      const contactNames = new Map<string, string>();
      for (const contact of arrayField(value, "contacts")) {
        const record = asRecord(contact);
        if (!record) continue;
        const waId = stringField(record, "wa_id");
        const profile = asRecord(record.profile);
        const name = profile ? stringField(profile, "name") : undefined;
        if (waId && name) contactNames.set(waId, name);
      }

      for (const message of arrayField(value, "messages")) {
        const record = asRecord(message);
        if (!record || stringField(record, "type") !== "reaction") continue;
        const handle = stringField(record, "id");
        const from = stringField(record, "from");
        const reaction = asRecord(record.reaction);
        if (!handle || !from || !reaction) continue;
        const emoji = typeof reaction.emoji === "string" ? reaction.emoji.trim() : "";
        const tsRaw = stringField(record, "timestamp");
        const tsNum = tsRaw ? Number(tsRaw) : NaN;
        const sentAt = Number.isFinite(tsNum) && tsNum > 0 ? new Date(tsNum * 1000) : undefined;
        reactions.push({
          handle,
          from,
          fromLabel: contactNames.get(from) ?? null,
          phoneNumberId,
          emoji,
          ...(sentAt ? { sentAt } : {}),
        });
      }
    }
  }
  return reactions;
}

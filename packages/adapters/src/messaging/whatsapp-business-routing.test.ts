import { describe, expect, it } from "vitest";
import {
  clampWhatsAppDebounceMs,
  extractRecipientPhoneFromWhatsAppThread,
  isTrivialWhatsAppBatch,
  isTrivialWhatsAppMessage,
  normalizeWhatsAppPhone,
  parseWhatsAppReactions,
} from "./whatsapp-business-routing.js";

describe("whatsapp-business-routing", () => {
  it("normalizes E.164 phone numbers and rejects invalid values", () => {
    expect(normalizeWhatsAppPhone("+1 809-919-8808")).toBe("+18099198808");
    expect(normalizeWhatsAppPhone("18294287020")).toBe("+18294287020");
    expect(normalizeWhatsAppPhone("whatsapp:+33 6 27 99 39 51")).toBe("+33627993951");
    expect(normalizeWhatsAppPhone("a".repeat(32) + ":18099198808")).toBe("+18099198808");
    expect(normalizeWhatsAppPhone("0018099198808")).toBe("+18099198808");
    expect(normalizeWhatsAppPhone("not-a-phone")).toBeNull();
    expect(normalizeWhatsAppPhone("+01234567")).toBeNull();
    expect(normalizeWhatsAppPhone("")).toBeNull();
  });

  it("extracts recipient phone numbers from raw WhatsApp thread ids", () => {
    expect(extractRecipientPhoneFromWhatsAppThread("whatsapp:12345678:18099198808")).toBe(
      "+18099198808",
    );
    expect(extractRecipientPhoneFromWhatsAppThread("+18294287020")).toBe("+18294287020");
  });

  it("clamps debounce window to [0, 30000] with 5000ms default", () => {
    expect(clampWhatsAppDebounceMs(undefined)).toBe(5000);
    expect(clampWhatsAppDebounceMs(-100)).toBe(0);
    expect(clampWhatsAppDebounceMs(0)).toBe(0);
    expect(clampWhatsAppDebounceMs(7500)).toBe(7500);
    expect(clampWhatsAppDebounceMs(90_000)).toBe(30_000);
  });

  it("filters reactions, stickers, emoji-only, and trivial acknowledgements", () => {
    expect(isTrivialWhatsAppMessage({ text: "ok" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "OK!" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "gracias." })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "Muchas gracias!" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "Sí" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "dale" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "listo" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "Merci beaucoup" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "👍" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "🙏🙏" })).toBe(true);
    expect(isTrivialWhatsAppMessage({ text: "[Reaction: ❤️]", isReaction: true })).toBe(true);
    expect(
      isTrivialWhatsAppMessage({
        text: "[Sticker]",
        attachments: [{ name: "sticker", mimeType: "image/webp" }],
      }),
    ).toBe(true);
  });

  it("does not filter substantive messages, questions, or non-sticker attachments", () => {
    expect(isTrivialWhatsAppMessage({ text: "ok?" })).toBe(false);
    expect(isTrivialWhatsAppMessage({ text: "ok, can you check my booking?" })).toBe(false);
    expect(isTrivialWhatsAppMessage({ text: "gracias, necesito cambiar la fecha" })).toBe(false);
    expect(isTrivialWhatsAppMessage({ text: "Hola, quiero información sobre NAHĀRA" })).toBe(false);
    expect(
      isTrivialWhatsAppMessage({
        text: "",
        attachments: [{ name: "invoice.pdf", mimeType: "application/pdf" }],
      }),
    ).toBe(false);
    expect(
      isTrivialWhatsAppMessage({
        text: "ok",
        attachments: [{ name: "photo.jpg", mimeType: "image/jpeg" }],
      }),
    ).toBe(false);
  });

  it("evaluates debounced batches: trivial only when every message is trivial", () => {
    expect(isTrivialWhatsAppBatch([{ text: "ok" }, { text: "👍" }, { text: "gracias" }])).toBe(
      true,
    );
    expect(
      isTrivialWhatsAppBatch([{ text: "ok" }, { text: "actually can you check room 4?" }]),
    ).toBe(false);
  });

  it("parses Meta Cloud API reaction webhooks", () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "987654321" },
                contacts: [{ wa_id: "18099198808", profile: { name: "Edgar" } }],
                messages: [
                  {
                    id: "wamid.react1",
                    from: "18099198808",
                    timestamp: "1735680000",
                    type: "reaction",
                    reaction: { message_id: "wamid.orig", emoji: "👍" },
                  },
                  {
                    id: "wamid.text1",
                    from: "18099198808",
                    timestamp: "1735680001",
                    type: "text",
                    text: { body: "Hello" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const reactions = parseWhatsAppReactions(payload);
    expect(reactions).toHaveLength(1);
    expect(reactions[0]).toMatchObject({
      handle: "wamid.react1",
      from: "18099198808",
      fromLabel: "Edgar",
      phoneNumberId: "987654321",
      emoji: "👍",
    });
    expect(reactions[0]?.sentAt).toEqual(new Date(1735680000 * 1000));
  });
});

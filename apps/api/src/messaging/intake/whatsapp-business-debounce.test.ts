import type { MessagingInboundMessage } from "@rakazo/adapter-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWhatsAppBusinessDebouncer } from "./whatsapp-business-debounce.js";

function makeEvent(overrides: Partial<MessagingInboundMessage> = {}): MessagingInboundMessage {
  return {
    type: "message",
    provider: "whatsapp-business",
    installationId: "a".repeat(32),
    installationSpaceId: "space-nahara",
    installationBotId: "bot-nahara",
    installationUserId: "user-edgar",
    debounceMs: 5000,
    handle: "inst:wamid.1",
    threadId: "whatsapp-business~" + "a".repeat(32) + ":12345:18099198808",
    isDirect: true,
    from: "a".repeat(32) + ":18099198808",
    fromLabel: "Edgar",
    content: "Hola",
    channelName: null,
    mediaUrl: null,
    participants: ["a".repeat(32) + ":18099198808"],
    ...overrides,
  };
}

describe("createWhatsAppBusinessDebouncer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("batches consecutive messages from the same sender into one bot wake", async () => {
    const delivered: MessagingInboundMessage[] = [];
    const debouncer = createWhatsAppBusinessDebouncer(async (event) => {
      delivered.push(event);
    });

    expect(debouncer.enqueue(makeEvent({ handle: "inst:m1", content: "Hola" }))).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(delivered).toHaveLength(0);

    expect(
      debouncer.enqueue(makeEvent({ handle: "inst:m2", content: "Necesito revisar la reserva" })),
    ).toBe(true);
    await vi.advanceTimersByTimeAsync(4999);
    expect(delivered).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.content).toBe("Hola\nNecesito revisar la reserva");
    expect(delivered[0]?.handle).toBe("inst:m1");
    expect(delivered[0]?.nonWaking).toBe(false);
  });

  it("keeps batches separate per sender and marks all-trivial batches nonWaking", async () => {
    const delivered: MessagingInboundMessage[] = [];
    const debouncer = createWhatsAppBusinessDebouncer(async (event) => {
      delivered.push(event);
    });

    debouncer.enqueue(
      makeEvent({ handle: "inst:a1", from: "a".repeat(32) + ":18091111111", content: "ok" }),
    );
    debouncer.enqueue(
      makeEvent({ handle: "inst:a2", from: "a".repeat(32) + ":18091111111", content: "👍" }),
    );
    debouncer.enqueue(
      makeEvent({
        handle: "inst:b1",
        from: "a".repeat(32) + ":18092222222",
        content: "Can you send the invoice?",
      }),
    );

    await vi.advanceTimersByTimeAsync(5000);
    expect(delivered).toHaveLength(2);
    const trivial = delivered.find((d) => d.from.endsWith("18091111111"));
    const substantive = delivered.find((d) => d.from.endsWith("18092222222"));
    expect(trivial?.nonWaking).toBe(true);
    expect(trivial?.content).toBe("ok\n👍");
    expect(substantive?.nonWaking).toBe(false);
  });

  it("deduplicates webhook retries by message handle (idempotency)", async () => {
    const delivered: MessagingInboundMessage[] = [];
    const debouncer = createWhatsAppBusinessDebouncer(async (event) => {
      delivered.push(event);
    });

    const msg = makeEvent({ handle: "inst:dup-1", content: "Check availability" });
    expect(debouncer.enqueue(msg)).toBe(true);
    // Duplicate while buffered:
    expect(debouncer.enqueue(msg)).toBe(true);

    await vi.advanceTimersByTimeAsync(5000);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.content).toBe("Check availability");

    // Duplicate after flush:
    expect(debouncer.enqueue(msg)).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(delivered).toHaveLength(1);
  });

  it("flushes pending batches immediately on shutdown", async () => {
    const delivered: MessagingInboundMessage[] = [];
    const debouncer = createWhatsAppBusinessDebouncer(async (event) => {
      delivered.push(event);
    });

    debouncer.enqueue(makeEvent({ handle: "inst:s1", content: "Before restart" }));
    expect(debouncer.pendingCount()).toBe(1);
    await debouncer.flushAll();
    expect(debouncer.pendingCount()).toBe(0);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.content).toBe("Before restart");
  });
});

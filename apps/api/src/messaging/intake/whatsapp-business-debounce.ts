import type { MessagingInboundMessage } from "@rakazo/adapter-kit";
import {
  isTrivialWhatsAppBatch,
  MAX_WHATSAPP_DEBOUNCE_MS,
  WHATSAPP_BUSINESS_PROVIDER,
} from "@rakazo/adapters";
import { getLogger } from "@rakazo/logging";

const HANDLE_TTL_MS = 10 * 60_000;
const MAX_SEEN_HANDLES = 10_000;

type PendingBatch = {
  key: string;
  entries: MessagingInboundMessage[];
  firstAt: number;
  maxWaitMs: number;
  timer: ReturnType<typeof setTimeout>;
};

export interface WhatsAppBusinessDebouncer {
  /**
   * Accepts an inbound message. Returns true when handled (buffered or ignored as a
   * duplicate), or false when the caller should deliver the message immediately.
   */
  enqueue(event: MessagingInboundMessage): boolean;
  /** Flush all pending batches immediately (used on graceful shutdown and in tests). */
  flushAll(): Promise<void>;
  /** Number of currently buffered senders. */
  pendingCount(): number;
}

/**
 * Deduplicates webhook retries by message handle and batches consecutive
 * WhatsApp Business messages from the same sender into a single bot wake.
 */
export function createWhatsAppBusinessDebouncer(
  deliver: (event: MessagingInboundMessage) => Promise<void>,
  options: { now?: () => number } = {},
): WhatsAppBusinessDebouncer {
  const now = options.now ?? (() => Date.now());
  const batches = new Map<string, PendingBatch>();
  const seenHandles = new Map<string, number>();
  const inFlightFlushes = new Set<Promise<void>>();

  function pruneSeen(currentTime: number): void {
    if (seenHandles.size < MAX_SEEN_HANDLES) return;
    for (const [handle, expiresAt] of seenHandles) {
      if (expiresAt <= currentTime) seenHandles.delete(handle);
    }
    while (seenHandles.size >= MAX_SEEN_HANDLES) {
      const oldest = seenHandles.keys().next().value;
      if (!oldest) break;
      seenHandles.delete(oldest);
    }
  }

  function isDuplicateHandle(handle: string): boolean {
    const currentTime = now();
    const expiresAt = seenHandles.get(handle);
    if (expiresAt !== undefined && expiresAt > currentTime) {
      return true;
    }
    pruneSeen(currentTime);
    seenHandles.set(handle, currentTime + HANDLE_TTL_MS);
    return false;
  }

  function mergeBatch(entries: MessagingInboundMessage[]): MessagingInboundMessage {
    const first = entries[0]!;
    if (entries.length === 1) {
      const trivial =
        first.nonWaking === true ||
        isTrivialWhatsAppBatch([
          {
            text: first.content,
            attachments: first.attachments,
          },
        ]);
      return { ...first, nonWaking: trivial };
    }
    const content = entries
      .map((entry) => entry.content.trim())
      .filter(Boolean)
      .join("\n");
    const attachments = entries.flatMap((entry) => entry.attachments ?? []);
    const latestSentAt = entries.reduce<Date | undefined>((latest, entry) => {
      if (!entry.sentAt) return latest;
      if (!latest || entry.sentAt > latest) return entry.sentAt;
      return latest;
    }, undefined);
    const nonWaking = isTrivialWhatsAppBatch(
      entries.map((entry) => ({
        text: entry.content,
        attachments: entry.attachments,
        isReaction: entry.nonWaking === true && /^\[Reaction(?::.*)?\]$/iu.test(entry.content),
      })),
    );
    return {
      ...first,
      content,
      ...(attachments.length > 0 ? { attachments } : { attachments: undefined }),
      ...(latestSentAt ? { sentAt: latestSentAt } : {}),
      nonWaking,
    };
  }

  function flushKey(key: string): Promise<void> {
    const batch = batches.get(key);
    if (!batch) return Promise.resolve();
    clearTimeout(batch.timer);
    batches.delete(key);
    const merged = mergeBatch(batch.entries);
    const task = deliver(merged)
      .catch((error: unknown) => {
        getLogger().error("whatsapp business debounced batch delivery failed", error);
      })
      .finally(() => {
        inFlightFlushes.delete(task);
      });
    inFlightFlushes.add(task);
    return task;
  }

  return {
    enqueue(event: MessagingInboundMessage): boolean {
      if (event.provider !== WHATSAPP_BUSINESS_PROVIDER || !event.isDirect) {
        return false;
      }
      if (isDuplicateHandle(event.handle)) {
        return true;
      }
      const debounceMs = event.debounceMs ?? 0;
      if (debounceMs <= 0) {
        return false;
      }

      const key = JSON.stringify([
        event.installationId ?? "",
        event.from,
        event.installationSpaceId ?? "",
        event.installationBotId ?? "",
      ]);
      const currentTime = now();
      const existing = batches.get(key);
      if (existing) {
        existing.entries.push(event);
        clearTimeout(existing.timer);
        const elapsed = currentTime - existing.firstAt;
        const remainingCap = Math.max(0, existing.maxWaitMs - elapsed);
        const delay = Math.min(debounceMs, remainingCap);
        existing.timer = setTimeout(() => {
          void flushKey(key);
        }, delay);
        return true;
      }

      const maxWaitMs = Math.min(debounceMs * 4, MAX_WHATSAPP_DEBOUNCE_MS);
      const batch: PendingBatch = {
        key,
        entries: [event],
        firstAt: currentTime,
        maxWaitMs,
        timer: setTimeout(() => {
          void flushKey(key);
        }, debounceMs),
      };
      batches.set(key, batch);
      return true;
    },

    async flushAll(): Promise<void> {
      const keys = [...batches.keys()];
      await Promise.all([...keys.map((key) => flushKey(key)), ...inFlightFlushes]);
    },

    pendingCount(): number {
      return batches.size;
    },
  };
}

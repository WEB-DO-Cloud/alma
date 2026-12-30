import type { MessagingSendResult } from "../messaging.js";
import type { AdapterContext } from "../types.js";

/** Linked-device WhatsApp reads and approved sends. Draft-only still blocks automatic replies. */
export interface WhatsAppLinkedSurface {
  listWhatsAppChats?(
    request: { installationId: string; limit: number },
    context: AdapterContext,
  ): Promise<{
    chats: Array<{
      phone: string;
      name: string;
      preview: string;
      at: string | null;
      unread: number;
    }>;
  }>;
  readWhatsAppChat?(
    request: { installationId: string; chat: string; limit: number },
    context: AdapterContext,
  ): Promise<{
    phone: string;
    name: string;
    messages: Array<{ id: string; text: string; at: string; fromMe: boolean }>;
  }>;
  sendApprovedWhatsApp?(
    request: {
      provider: string;
      address: string;
      body: string;
      idempotencyKey: string;
      threadId?: string;
    },
    context: AdapterContext,
  ): Promise<MessagingSendResult>;
}

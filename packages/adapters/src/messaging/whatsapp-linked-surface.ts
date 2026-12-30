import type {
  AdapterContext,
  MessagingInboundEvent,
  MessagingPlatformDescriptor,
  MessagingSendRequest,
  MessagingSendResult,
  MessagingSurface,
} from "@rakazo/adapter-kit";
import { sanitizeMessagingLabel } from "@rakazo/core";
import { whatsappOutbound } from "../providers/messaging/whatsapp/whatsapp-messaging.js";
import {
  installationIdPattern,
  isAllContactsRecipient,
  LINKED_PROVIDER,
  LINKED_WINDOW_MS,
  LinkedIncoming,
  phonePattern,
  verifyLinkedSignature,
} from "./whatsapp-linked-gateway.js";
import type {
  LinkedInstallation,
  WhatsAppLinkedInstallations,
} from "./whatsapp-linked-installations.js";
import {
  linkedAddress,
  linkedInboundHandle,
  linkedThread,
  parseLinkedContactThread,
} from "./whatsapp-linked-installations.js";

const descriptor: MessagingPlatformDescriptor = {
  provider: LINKED_PROVIDER,
  outbound: { ...whatsappOutbound, windowMs: LINKED_WINDOW_MS },
  capabilities: { direct: true, groups: false, receipt: null, files: false, replyOnly: true },
};
const prefix = `${LINKED_PROVIDER}~`;

function isRecent(date: Date | null) {
  return (
    !!date &&
    date.getTime() <= Date.now() + 60_000 &&
    date.getTime() > Date.now() - LINKED_WINDOW_MS
  );
}

export class WhatsAppLinkedMessagingSurface implements MessagingSurface {
  private sink?: (event: MessagingInboundEvent) => Promise<void>;
  constructor(
    private readonly store: WhatsAppLinkedInstallations,
    private readonly fallback: MessagingSurface,
  ) {}

  describe() {
    return this.fallback.describe();
  }
  platforms() {
    return this.fallback.platforms();
  }
  async resolvePlatforms() {
    return (await this.fallback.resolvePlatforms?.()) ?? this.fallback.platforms();
  }
  async describePlatform(provider: string) {
    return provider === LINKED_PROVIDER
      ? descriptor
      : ((await this.fallback.describePlatform?.(provider)) ??
          this.fallback.platforms().find((p) => p.provider === provider));
  }
  resolveAddresses(signal?: AbortSignal) {
    return this.fallback.resolveAddresses?.(signal) ?? Promise.resolve({});
  }
  onInbound(sink: (event: MessagingInboundEvent) => Promise<void>) {
    this.sink = sink;
    this.fallback.onInbound(sink);
  }
  initialize() {
    return this.fallback.initialize?.() ?? Promise.resolve();
  }
  stopReceiving() {
    this.sink = undefined;
    return this.fallback.stopReceiving?.() ?? Promise.resolve();
  }
  shutdown() {
    this.sink = undefined;
    return this.fallback.shutdown?.() ?? Promise.resolve();
  }
  handleWebhook(provider: string, request: Request) {
    return provider === LINKED_PROVIDER ? null : this.fallback.handleWebhook(provider, request);
  }

  handleInstallationWebhook(provider: string, id: string, request: Request) {
    return provider === LINKED_PROVIDER
      ? this.dispatch(id, request)
      : (this.fallback.handleInstallationWebhook?.(provider, id, request) ?? null);
  }

  private async dispatch(id: string, request: Request) {
    if (request.method !== "POST" || !installationIdPattern.test(id))
      return new Response(null, { status: 404 });
    // Bound body size before reading. The ingress also has a general body limit.
    if (Number(request.headers.get("content-length")) > 64_000 || !request.body)
      return new Response(null, { status: 413 });
    const reader = request.body.getReader();
    const parts: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 64_000) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      parts.push(value);
    }
    const body = Buffer.concat(parts).toString("utf8");
    if (
      !verifyLinkedSignature(
        this.store.gateway.settings.webhookSecret,
        body,
        request.headers.get("x-alma-signature"),
      )
    )
      return new Response(null, { status: 403 });
    let event: ReturnType<typeof LinkedIncoming.safeParse>;
    try {
      event = LinkedIncoming.safeParse(JSON.parse(body));
    } catch {
      return new Response(null, { status: 400 });
    }
    if (!event.success) return new Response(null, { status: 400 });
    const row = await this.store.load(id);
    if (!row || event.data.generation !== row.generation)
      return new Response(null, { status: 403 });
    const allContacts = isAllContactsRecipient(row.recipient);
    if (allContacts) {
      if (!phonePattern.test(event.data.from) || event.data.from === row.business)
        return new Response(null, { status: 403 });
    } else if (event.data.from !== row.recipient) return new Response(null, { status: 403 });
    const sentAt = new Date(event.data.sentAt);
    if (!isRecent(sentAt)) return new Response(null, { status: 204 });
    if (!this.sink) return new Response(null, { status: 503 });
    // The broker attests that this account was connected and its phone verified.
    if ((await this.store.gateway.status(id, row.generation)).state !== "connected")
      return new Response(null, { status: 403 });
    if (!(await this.store.verifyInbound(row, sentAt))) return new Response(null, { status: 403 });
    const address = linkedAddress(id, row.recipient);
    const sender = allContacts ? event.data.from : row.recipient;
    const fromLabel = allContacts ? linkedSenderLabel(event.data.from, event.data.fromLabel) : null;
    await this.sink({
      type: "message",
      provider: LINKED_PROVIDER,
      handle: linkedInboundHandle(id, event.data.messageId, allContacts ? sender : undefined),
      sentAt,
      threadId: linkedThread(id, sender),
      isDirect: true,
      from: address,
      fromLabel,
      channelName: null,
      participants: [address],
      content: fromLabel ? `${fromLabel}: ${event.data.text}` : event.data.text,
      mediaUrl: null,
      workspaceId: id,
      installationId: id,
      installationSpaceId: row.spaceId,
      installationBotId: row.botId,
      installationUserId: row.userId,
    });
    return new Response(null, { status: 204 });
  }

  private async resolve(
    address: string,
    context?: AdapterContext,
  ): Promise<LinkedInstallation | null> {
    const id = address.slice(0, 32);
    const row = await this.store.load(id);
    if (!row) return null;
    if (isAllContactsRecipient(row.recipient)) {
      const contact = parseLinkedContactThread(`${prefix}${address}`, id);
      if (address !== linkedAddress(id, row.recipient) && !contact) return null;
    } else if (address !== linkedAddress(id, row.recipient)) return null;
    if (
      context &&
      (row.userId !== context.userId ||
        row.spaceId !== context.spaceId ||
        row.botId !== context.botId)
    )
      return null;
    return row;
  }

  async canSendDirect(provider: string, target: { address: string; lastInboundAt: Date | null }) {
    if (provider !== LINKED_PROVIDER)
      return (await this.fallback.canSendDirect?.(provider, target)) ?? true;
    const row = await this.resolve(target.address);
    return (
      !!row &&
      !row.draftOnly &&
      isRecent(target.lastInboundAt) &&
      isRecent(await this.store.lastInbound(row))
    );
  }

  async sendToThread(
    request: MessagingSendRequest,
    context: AdapterContext,
  ): Promise<MessagingSendResult> {
    if (!request.threadId.startsWith(prefix)) return this.fallback.sendToThread(request, context);
    return this.sendLinked(request, context, false);
  }

  async listWhatsAppChats(
    request: { installationId: string; limit: number },
    context: AdapterContext,
  ) {
    const row = await this.store.load(request.installationId);
    if (
      !row ||
      row.userId !== context.userId ||
      row.spaceId !== context.spaceId ||
      row.botId !== context.botId
    )
      throw new Error("WhatsApp is not connected for this bot.");
    return this.store.gateway.chats(row.id, row.generation, request.limit, context.signal);
  }

  async readWhatsAppChat(
    request: { installationId: string; chat: string; limit: number },
    context: AdapterContext,
  ) {
    const row = await this.store.load(request.installationId);
    if (
      !row ||
      row.userId !== context.userId ||
      row.spaceId !== context.spaceId ||
      row.botId !== context.botId
    )
      throw new Error("WhatsApp is not connected for this bot.");
    return this.store.gateway.messages(
      row.id,
      row.generation,
      request.chat,
      request.limit,
      context.signal,
    );
  }

  async sendApprovedWhatsApp(
    request: {
      provider: string;
      address: string;
      body: string;
      idempotencyKey: string;
      threadId?: string;
    },
    context: AdapterContext,
  ): Promise<MessagingSendResult> {
    if (request.provider !== LINKED_PROVIDER) {
      if (this.fallback.sendApprovedWhatsApp)
        return this.fallback.sendApprovedWhatsApp(request, context);
      const threadId =
        request.threadId ??
        (await this.fallback.openDirectThread(request.provider, request.address, context));
      return this.fallback.sendToThread(
        { threadId, body: request.body, idempotencyKey: request.idempotencyKey },
        context,
      );
    }
    const installationId = request.address.slice(0, 32);
    const recipient = request.address.slice(installationId.length + 1);
    const threadId = linkedThread(installationId, recipient);
    return this.sendLinked(
      { threadId, body: request.body, idempotencyKey: request.idempotencyKey },
      context,
      true,
    );
  }

  private async sendLinked(
    request: MessagingSendRequest,
    context: AdapterContext,
    approved: boolean,
  ): Promise<MessagingSendResult> {
    const row = await this.resolve(request.threadId.slice(prefix.length), context);
    if (
      !row ||
      (!approved && row.draftOnly) ||
      !isRecent(await this.store.lastInbound(row)) ||
      !request.idempotencyKey ||
      request.attachment ||
      request.broadcastToChannel ||
      !request.body.trim() ||
      request.body.length > 4096
    )
      throw new Error("WhatsApp linked reply refused");
    const recipient = parseLinkedContactThread(request.threadId, row.id);
    const to =
      recipient && !isAllContactsRecipient(recipient)
        ? recipient
        : isAllContactsRecipient(row.recipient)
          ? null
          : row.recipient;
    if (!to) throw new Error("WhatsApp linked reply refused");
    const result = await this.store.gateway.send(
      row.id,
      row,
      row.generation,
      request.body,
      request.idempotencyKey,
      context.signal,
      to,
    );
    return { handle: `${row.id}:${result.handle}` };
  }

  async openDirectThread(provider: string, address: string, context: AdapterContext) {
    if (provider !== LINKED_PROVIDER)
      return this.fallback.openDirectThread(provider, address, context);
    const row = await this.resolve(address, context);
    if (!row || row.draftOnly || !isRecent(await this.store.lastInbound(row)))
      throw new Error("WhatsApp linked reply refused");
    const recipient = parseLinkedContactThread(`${prefix}${address}`, row.id);
    return linkedThread(row.id, recipient ?? row.recipient);
  }

  async acknowledge(threadId: string, handle: string, context: AdapterContext) {
    if (!threadId.startsWith(prefix)) await this.fallback.acknowledge(threadId, handle, context);
  }
}

function linkedSenderLabel(phone: string, name?: string) {
  const label = name ? sanitizeMessagingLabel(name) : "";
  return label ? `${label} (${phone})` : phone;
}

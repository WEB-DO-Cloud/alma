import type {
  AdapterContext,
  MessagingInboundEvent,
  MessagingInboundMessage,
  MessagingPlatformDescriptor,
  MessagingSendRequest,
  MessagingSendResult,
  MessagingSurface,
} from "@rakazo/adapter-kit";
import { ATTACHMENT_MAX_BYTES } from "@rakazo/contracts";
import { bestEffort, getLogger } from "@rakazo/logging";
import {
  whatsappMessaging,
  whatsappOutbound,
} from "../providers/messaging/whatsapp/whatsapp-messaging.js";
import { ChatSdkMessagingSurface, MessagingSendError } from "./chat-sdk-surface.js";
import type { MessagingMountContext } from "./messaging-platform-descriptor.js";
import type {
  LoadedWhatsAppBusiness,
  ResolvedWhatsAppBusinessRoute,
  WhatsAppBusinessInstallations,
} from "./whatsapp-business-installations.js";
import { WHATSAPP_BUSINESS_PROVIDER } from "./whatsapp-business-installations.js";
import {
  extractRecipientPhoneFromWhatsAppThread,
  isTrivialWhatsAppMessage,
  normalizeWhatsAppPhone,
  parseWhatsAppReactions,
} from "./whatsapp-business-routing.js";

const INSTALLATION_ID_RE = /^[0-9a-f]{32}$/;
const MAX_CACHED_SURFACES = 128;
const THREAD_PREFIX = `${WHATSAPP_BUSINESS_PROVIDER}~`;

type CachedSurface = {
  loaded: LoadedWhatsAppBusiness;
  surface: ChatSdkMessagingSurface;
};

/**
 * Per-account WhatsApp Business Cloud API connections. Each installation mounts
 * the official adapter with its own credentials, routes inbound senders to their
 * assigned organization/space/bot (or the installation's default bot), and
 * authorizes outbound replies per routed space.
 */
export class WhatsAppBusinessMessagingSurface implements MessagingSurface {
  private readonly cached = new Map<string, CachedSurface>();
  private sink: ((event: MessagingInboundEvent) => Promise<void>) | undefined;

  constructor(
    private readonly store: WhatsAppBusinessInstallations,
    private readonly context: MessagingMountContext = {},
    private readonly fallback?: MessagingSurface,
  ) {}

  describe() {
    return {
      id: "whatsapp-business-messaging",
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { providers: this.platforms().map((platform) => platform.provider) },
    };
  }

  platforms(): MessagingPlatformDescriptor[] {
    return this.fallback?.platforms() ?? [];
  }

  async resolvePlatforms(): Promise<MessagingPlatformDescriptor[]> {
    return (await this.fallback?.resolvePlatforms?.()) ?? this.fallback?.platforms() ?? [];
  }

  async describePlatform(provider: string): Promise<MessagingPlatformDescriptor | undefined> {
    const fromFallback = this.fallback?.describePlatform
      ? await this.fallback.describePlatform(provider)
      : ((await this.fallback?.resolvePlatforms?.()) ?? this.fallback?.platforms() ?? []).find(
          (platform) => platform.provider === provider,
        );
    if (fromFallback) return fromFallback;
    if (provider === WHATSAPP_BUSINESS_PROVIDER) {
      return {
        provider: WHATSAPP_BUSINESS_PROVIDER,
        outbound: whatsappOutbound,
        capabilities: { direct: true, groups: false, receipt: null, files: true },
      };
    }
    return undefined;
  }

  resolveAddresses(signal?: AbortSignal): Promise<Record<string, string>> {
    return this.fallback?.resolveAddresses?.(signal) ?? Promise.resolve({});
  }

  onInbound(sink: (event: MessagingInboundEvent) => Promise<void>): void {
    this.sink = sink;
    this.fallback?.onInbound(sink);
  }

  initialize(): Promise<void> {
    return this.fallback?.initialize?.() ?? Promise.resolve();
  }

  stopReceiving(): Promise<void> {
    return this.fallback?.stopReceiving?.() ?? Promise.resolve();
  }

  async shutdown(): Promise<void> {
    const surfaces = [...this.cached.values()].map((entry) => entry.surface);
    this.cached.clear();
    await Promise.all(
      surfaces.map((surface) =>
        bestEffort("shut down WhatsApp Business surface", surface.shutdown()),
      ),
    );
    await this.fallback?.shutdown?.();
  }

  handleWebhook(provider: string, request: Request): Promise<Response> | null {
    return this.fallback?.handleWebhook(provider, request) ?? null;
  }

  handleInstallationWebhook(
    provider: string,
    installationId: string,
    request: Request,
  ): Promise<Response> | null {
    if (provider !== WHATSAPP_BUSINESS_PROVIDER) {
      return this.fallback?.handleInstallationWebhook?.(provider, installationId, request) ?? null;
    }
    return this.dispatch(installationId, request);
  }

  async sendToThread(
    request: MessagingSendRequest,
    context: AdapterContext,
  ): Promise<MessagingSendResult> {
    return this.sendBusinessThread(request, context, false);
  }

  /** The send_whatsapp tool calls this only after a person approves its draft. */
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
    if (request.provider !== WHATSAPP_BUSINESS_PROVIDER) {
      if (this.fallback?.sendApprovedWhatsApp)
        return this.fallback.sendApprovedWhatsApp(request, context);
      const threadId =
        request.threadId ??
        (await this.fallback?.openDirectThread(request.provider, request.address, context));
      if (!threadId || !this.fallback) throw new Error("WhatsApp is not available");
      return this.fallback.sendToThread(
        { threadId, body: request.body, idempotencyKey: request.idempotencyKey },
        context,
      );
    }
    const threadId =
      request.threadId ?? (await this.openDirectThread(request.provider, request.address, context));
    const thread = parseScopedThread(threadId);
    const address = parseScopedAddress(request.address);
    if (
      !thread ||
      !address ||
      thread.installationId !== address.installationId ||
      extractRecipientPhoneFromWhatsAppThread(thread.rawThreadId) !==
        normalizeWhatsAppPhone(address.rawAddress)
    )
      throw new Error("WhatsApp Business reply refused");
    return this.sendBusinessThread(
      { threadId, body: request.body, idempotencyKey: request.idempotencyKey },
      context,
      true,
    );
  }

  private async sendBusinessThread(
    request: MessagingSendRequest,
    context: AdapterContext,
    approved: boolean,
  ): Promise<MessagingSendResult> {
    const scoped = parseScopedThread(request.threadId);
    if (!scoped) {
      if (!this.fallback) throw new Error("Messaging provider unavailable");
      return this.fallback.sendToThread(request, context);
    }
    const loaded = await this.store.load(scoped.installationId);
    const recipient = extractRecipientPhoneFromWhatsAppThread(scoped.rawThreadId);
    if (!loaded || !(await this.canSend(loaded, context.spaceId, recipient))) {
      throw new Error("WhatsApp Business connection is not available");
    }
    if (
      !approved &&
      !(await this.store.allowsTransportSend(scoped.installationId, request, context, recipient))
    ) {
      throw new MessagingSendError(
        new Error("WhatsApp Business reply requires approval in the bot's chat"),
        { permanent: true, retryAfterMs: null },
      );
    }
    const entry = await this.mount(loaded);
    const result = await entry.surface.sendToThread(
      { ...request, threadId: scoped.rawThreadId },
      context,
    );
    return { ...result, handle: `${loaded.id}:${result.handle}` };
  }

  async openDirectThread(
    provider: string,
    address: string,
    context: AdapterContext,
  ): Promise<string> {
    if (provider === WHATSAPP_BUSINESS_PROVIDER) {
      const scoped = parseScopedAddress(address);
      if (scoped) {
        const loaded = await this.store.load(scoped.installationId);
        if (!loaded || !(await this.canSend(loaded, context.spaceId, scoped.rawAddress))) {
          throw new Error("WhatsApp Business connection is not available");
        }
        const entry = await this.mount(loaded);
        const rawThreadId = await entry.surface.openDirectThread(
          "whatsapp",
          scoped.rawAddress,
          context,
        );
        return scopeThread(loaded.id, rawThreadId);
      }
    }
    if (!this.fallback) throw new Error("Messaging provider unavailable");
    return this.fallback.openDirectThread(provider, address, context);
  }

  async acknowledge(threadId: string, handle: string, context: AdapterContext): Promise<void> {
    const scoped = parseScopedThread(threadId);
    if (!scoped) {
      await this.fallback?.acknowledge(threadId, handle, context);
      return;
    }
    const loaded = await this.store.load(scoped.installationId);
    const recipient = extractRecipientPhoneFromWhatsAppThread(scoped.rawThreadId);
    if (!loaded || !(await this.canSend(loaded, context.spaceId, recipient))) return;
    const entry = await this.mount(loaded);
    const prefix = `${loaded.id}:`;
    const rawHandle = handle.startsWith(prefix) ? handle.slice(prefix.length) : handle;
    await entry.surface.acknowledge(scoped.rawThreadId, rawHandle, context);
  }

  private async canSend(
    loaded: LoadedWhatsAppBusiness,
    spaceId: string | undefined,
    recipientPhone: string | null,
  ): Promise<boolean> {
    if (!spaceId || loaded.spaceId === spaceId) return true;
    return this.store.canSpaceSendViaInstallation(loaded.id, spaceId, recipientPhone);
  }

  private async dispatch(installationId: string, request: Request): Promise<Response> {
    if (!INSTALLATION_ID_RE.test(installationId)) {
      return new Response("Unknown provider", { status: 404 });
    }
    const loaded = await this.store.load(installationId);
    if (!loaded) {
      await this.evict(installationId);
      return new Response("Unknown provider", { status: 404 });
    }
    const entry = await this.mount(loaded);
    const reactionClone = request.method === "POST" ? request.clone() : null;
    const response =
      (await entry.surface.handleWebhook("whatsapp", request)) ??
      new Response("Unknown provider", { status: 404 });

    // Only parse reactions after the adapter verified the webhook signature and returned 2xx.
    if (reactionClone && response.ok && this.sink) {
      await bestEffort(
        "record WhatsApp Business reactions",
        this.emitReactions(loaded, reactionClone),
      );
    }
    return response;
  }

  private async emitReactions(loaded: LoadedWhatsAppBusiness, request: Request): Promise<void> {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return;
    }
    const reactions = parseWhatsAppReactions(payload);
    for (const reaction of reactions) {
      const resolved = await this.resolveRoute(loaded, reaction.from);
      if (!resolved) continue;
      const content = reaction.emoji ? `[Reaction: ${reaction.emoji}]` : "[Reaction removed]";
      const event: MessagingInboundMessage = {
        type: "message",
        provider: WHATSAPP_BUSINESS_PROVIDER,
        workspaceId: loaded.id,
        installationId: loaded.id,
        installationSpaceId: resolved.spaceId,
        installationBotId: resolved.botId,
        installationUserId: resolved.userId,
        debounceMs: resolved.debounceMs,
        nonWaking: true,
        handle: `${loaded.id}:${reaction.handle}`,
        ...(reaction.sentAt ? { sentAt: reaction.sentAt } : {}),
        threadId: scopeThread(loaded.id, `whatsapp:${reaction.phoneNumberId}:${reaction.from}`),
        isDirect: true,
        from: `${loaded.id}:${reaction.from}`,
        fromLabel: reaction.fromLabel,
        content,
        channelName: null,
        mediaUrl: null,
        participants: [`${loaded.id}:${reaction.from}`],
      };
      await this.sink?.(event);
    }
  }

  private async resolveRoute(
    loaded: LoadedWhatsAppBusiness,
    rawFrom: string,
  ): Promise<Exclude<ResolvedWhatsAppBusinessRoute, { kind: "blocked" }> | null> {
    const resolved = await this.store.resolveInboundRoute(loaded.id, rawFrom);
    if (!resolved) return null;
    if (resolved.kind === "blocked") {
      getLogger().info("whatsapp business inbound blocked by route policy", {
        installationId: loaded.id,
        reason: resolved.reason,
      });
      return null;
    }
    return resolved;
  }

  private async mount(loaded: LoadedWhatsAppBusiness): Promise<CachedSurface> {
    const existing = this.cached.get(loaded.id);
    if (existing && existing.loaded.digest === loaded.digest) {
      existing.loaded = loaded;
      return existing;
    }
    if (existing) {
      this.cached.delete(loaded.id);
      await bestEffort("shut down rotated WhatsApp Business surface", existing.surface.shutdown());
    }
    const platform = whatsappMessaging.mount(
      {
        whatsappAccessToken: loaded.accessToken,
        whatsappPhoneNumberId: loaded.phoneNumberId,
        whatsappAppSecret: loaded.appSecret,
        whatsappVerifyToken: loaded.verifyToken,
        whatsappApiUrl: undefined,
        whatsappBotUsername: undefined,
        whatsappMediaMaxBytes: ATTACHMENT_MAX_BYTES,
      },
      this.context,
    );
    const surface = new ChatSdkMessagingSurface([platform]);
    const entry: CachedSurface = { loaded, surface };
    surface.onInbound(async (event) => {
      if (event.type === "message") {
        const resolved = await this.resolveRoute(entry.loaded, event.from);
        if (!resolved) return;
        await this.sink?.(scopeMessage(entry.loaded, resolved, event));
        return;
      }
      await this.sink?.({
        ...event,
        provider: WHATSAPP_BUSINESS_PROVIDER,
        handle: `${entry.loaded.id}:${event.handle}`,
      });
    });
    await bestEffort("initialize WhatsApp Business surface", surface.initialize());
    if (this.cached.size >= MAX_CACHED_SURFACES) {
      const oldest = this.cached.keys().next().value;
      if (oldest) await this.evict(oldest);
    }
    this.cached.set(loaded.id, entry);
    return entry;
  }

  private async evict(id: string): Promise<void> {
    const existing = this.cached.get(id);
    if (!existing) return;
    this.cached.delete(id);
    await bestEffort("shut down evicted WhatsApp Business surface", existing.surface.shutdown());
  }
}

function scopeThread(installationId: string, threadId: string): string {
  if (!threadId.startsWith("whatsapp:")) {
    throw new Error("Expected whatsapp: thread id");
  }
  return `${THREAD_PREFIX}${installationId}${threadId.slice("whatsapp".length)}`;
}

function parseScopedThread(
  threadId: string,
): { installationId: string; rawThreadId: string } | null {
  if (!threadId.startsWith(THREAD_PREFIX)) return null;
  const colon = threadId.indexOf(":", THREAD_PREFIX.length);
  if (colon < 0) return null;
  const installationId = threadId.slice(THREAD_PREFIX.length, colon);
  if (!INSTALLATION_ID_RE.test(installationId)) return null;
  return {
    installationId,
    rawThreadId: `whatsapp${threadId.slice(colon)}`,
  };
}

function parseScopedAddress(
  address: string,
): { installationId: string; rawAddress: string } | null {
  const colon = address.indexOf(":");
  if (colon !== 32) return null;
  const installationId = address.slice(0, colon);
  if (!INSTALLATION_ID_RE.test(installationId)) return null;
  return { installationId, rawAddress: address.slice(colon + 1) };
}

function scopeMessage(
  loaded: LoadedWhatsAppBusiness,
  resolved: Exclude<ResolvedWhatsAppBusinessRoute, { kind: "blocked" }>,
  event: MessagingInboundMessage,
): MessagingInboundMessage {
  const nonWaking =
    event.nonWaking === true ||
    isTrivialWhatsAppMessage({
      text: event.content,
      attachments: event.attachments,
    });
  return {
    ...event,
    provider: WHATSAPP_BUSINESS_PROVIDER,
    workspaceId: loaded.id,
    installationId: loaded.id,
    installationSpaceId: resolved.spaceId,
    installationBotId: resolved.botId,
    installationUserId: resolved.userId,
    debounceMs: resolved.debounceMs,
    ...(nonWaking ? { nonWaking: true } : {}),
    handle: `${loaded.id}:${event.handle}`,
    from: `${loaded.id}:${event.from}`,
    participants: event.participants.map((participant) => `${loaded.id}:${participant}`),
    threadId: scopeThread(loaded.id, event.threadId),
  };
}

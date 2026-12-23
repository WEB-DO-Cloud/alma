import { randomBytes } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError, runAsSystem } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { credentialDigest } from "../secrets/credential-digest.js";

export const WHATSAPP_BUSINESS_PROVIDER = "whatsapp-business";
const INSTALLATION_ID_RE = /^[0-9a-f]{32}$/;

type WhatsAppBusinessConfig = {
  accessToken: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  displayPhone: string;
};

type WhatsAppBusinessSummary = {
  id: string;
  phoneNumberId: string;
  displayPhone: string;
  botId: string;
  botName?: string;
  webhookUrl: string;
  state: "connected" | "revoked";
};

type WhatsAppBusinessSaveInput = {
  id?: string;
  botId: string;
  accessToken?: string;
  phoneNumberId: string;
  appSecret?: string;
  verifyToken?: string;
  displayPhone: string;
};

export type LoadedWhatsAppBusiness = WhatsAppBusinessConfig & {
  id: string;
  spaceId: string;
  botId: string;
  userId: string;
  digest: string;
};

function webhookUrl(origin: string | undefined, id: string) {
  const path = `/api/v1/messaging/webhook/${WHATSAPP_BUSINESS_PROVIDER}/${id}`;
  return origin ? new URL(path, origin).toString() : path;
}

function secretContext(actor: Actor, id: string) {
  return {
    operationId: id,
    traceId: id,
    spaceId: actor.spaceId,
    userId: actor.userId,
    signal: AbortSignal.timeout(10_000),
  };
}

function parseConfig(
  input: WhatsAppBusinessSaveInput,
  previous?: WhatsAppBusinessConfig,
): WhatsAppBusinessConfig {
  const accessToken = input.accessToken?.trim() || previous?.accessToken || "";
  const phoneNumberId = input.phoneNumberId.trim();
  const appSecret = input.appSecret?.trim() || previous?.appSecret || "";
  const verifyToken = input.verifyToken?.trim() || previous?.verifyToken || "";
  const displayPhone = input.displayPhone.trim();
  if (!accessToken || !phoneNumberId || !appSecret || !verifyToken || !displayPhone) {
    throw new ClientError("BAD_REQUEST", "WhatsApp Business credentials are incomplete");
  }
  if (!/^\d{5,32}$/.test(phoneNumberId)) {
    throw new ClientError("BAD_REQUEST", "WhatsApp phone number id is invalid");
  }
  return { accessToken, phoneNumberId, appSecret, verifyToken, displayPhone };
}

export class WhatsAppBusinessInstallations {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: SecretStore,
    private readonly inboundOrigin?: string,
  ) {}

  async list(actor: Actor): Promise<WhatsAppBusinessSummary[]> {
    const rows = await runAsSystem("list WhatsApp Business installations", () =>
      this.prisma.messagingInstallation.findMany({
        where: {
          userId: actor.userId,
          spaceId: actor.spaceId,
          provider: WHATSAPP_BUSINESS_PROVIDER,
        },
        include: { bot: { select: { name: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      phoneNumberId: row.workspaceId,
      displayPhone: row.workspaceName,
      botId: row.botId,
      ...(row.bot?.name ? { botName: row.bot.name } : {}),
      webhookUrl: webhookUrl(this.inboundOrigin, row.id),
      state: "connected" as const,
    }));
  }

  async save(actor: Actor, input: WhatsAppBusinessSaveInput): Promise<WhatsAppBusinessSummary> {
    const bot = await runAsSystem("resolve WhatsApp Business bot", () =>
      this.prisma.bot.findFirst({
        where: {
          id: input.botId,
          userId: actor.userId,
          spaceId: actor.spaceId,
          archivedAt: null,
        },
        select: { id: true, name: true },
      }),
    );
    if (!bot) throw new IsolationError("Bot not found");
    if (input.id && !INSTALLATION_ID_RE.test(input.id)) {
      throw new ClientError("BAD_REQUEST", "Invalid installation id");
    }
    const id = input.id ?? randomBytes(16).toString("hex");
    const existing = await runAsSystem("check WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        select: { id: true, userId: true, spaceId: true, provider: true, ciphertext: true },
      }),
    );
    if (
      existing &&
      (existing.userId !== actor.userId ||
        existing.spaceId !== actor.spaceId ||
        existing.provider !== WHATSAPP_BUSINESS_PROVIDER)
    ) {
      throw new ClientError("BAD_REQUEST", "WhatsApp connection cannot be updated");
    }
    const previous = existing ? await this.readConfig(existing.ciphertext, id) : undefined;
    const config = parseConfig(input, previous);
    const duplicate = await runAsSystem("check WhatsApp phone uniqueness", () =>
      this.prisma.messagingInstallation.findFirst({
        where: {
          provider: WHATSAPP_BUSINESS_PROVIDER,
          workspaceId: config.phoneNumberId,
          NOT: { id },
        },
        select: { id: true },
      }),
    );
    if (duplicate) {
      throw new ClientError("CONFLICT", "That WhatsApp Business number is already connected");
    }
    const sealed = await this.secrets.put(JSON.stringify(config), secretContext(actor, id), {
      recordId: id,
    });
    await runAsSystem("save WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.upsert({
        where: { id },
        create: {
          id,
          provider: WHATSAPP_BUSINESS_PROVIDER,
          workspaceId: config.phoneNumberId,
          workspaceName: config.displayPhone,
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId: bot.id,
          ciphertext: sealed.ciphertext,
        },
        update: {
          workspaceId: config.phoneNumberId,
          workspaceName: config.displayPhone,
          botId: bot.id,
          ciphertext: sealed.ciphertext,
        },
      }),
    );
    if (existing?.ciphertext && existing.ciphertext !== sealed.ciphertext) {
      await bestEffort(
        "delete replaced WhatsApp Business credentials",
        this.secrets.delete(existing.ciphertext, id),
      );
    }
    return {
      id,
      phoneNumberId: config.phoneNumberId,
      displayPhone: config.displayPhone,
      botId: bot.id,
      botName: bot.name,
      webhookUrl: webhookUrl(this.inboundOrigin, id),
      state: "connected",
    };
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const existing = await runAsSystem("load WhatsApp Business installation", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        select: { id: true, userId: true, spaceId: true, provider: true, ciphertext: true },
      }),
    );
    if (
      !existing ||
      existing.userId !== actor.userId ||
      existing.spaceId !== actor.spaceId ||
      existing.provider !== WHATSAPP_BUSINESS_PROVIDER
    ) {
      throw new IsolationError("WhatsApp connection not found");
    }
    await runAsSystem("remove WhatsApp Business installation", async () => {
      await this.prisma.messagingIdentity.deleteMany({ where: { installationId: id } });
      await this.prisma.messagingInstallation.delete({ where: { id } });
    });
    await bestEffort(
      "delete revoked WhatsApp Business credentials",
      this.secrets.delete(existing.ciphertext, id),
    );
  }

  async load(id: string): Promise<LoadedWhatsAppBusiness | null> {
    const row = await runAsSystem("load WhatsApp Business credentials", () =>
      this.prisma.messagingInstallation.findUnique({
        where: { id },
        select: {
          id: true,
          provider: true,
          ciphertext: true,
          spaceId: true,
          botId: true,
          userId: true,
          space: { select: { pausedAt: true, deletingAt: true } },
        },
      }),
    );
    if (!row || row.provider !== WHATSAPP_BUSINESS_PROVIDER) return null;
    if (row.space.pausedAt || row.space.deletingAt) return null;
    const plaintext = await this.secrets.load(row.ciphertext, id);
    const config = JSON.parse(plaintext) as WhatsAppBusinessConfig;
    return {
      ...config,
      id: row.id,
      spaceId: row.spaceId,
      botId: row.botId,
      userId: row.userId,
      digest: credentialDigest(plaintext),
    };
  }

  private async readConfig(ciphertext: string, id: string): Promise<WhatsAppBusinessConfig> {
    return JSON.parse(await this.secrets.load(ciphertext, id)) as WhatsAppBusinessConfig;
  }
}

export function whatsappBusinessChallenge(verifyToken: string, request: Request): Response | null {
  const url = new URL(request.url);
  if (request.method !== "GET") return null;
  if (url.searchParams.get("hub.mode") !== "subscribe") {
    return new Response("Forbidden", { status: 403 });
  }
  if (url.searchParams.get("hub.verify_token") !== verifyToken) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
}

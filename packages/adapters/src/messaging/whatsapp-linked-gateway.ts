import { createHmac } from "node:crypto";
import { deadlineSignal } from "@rakazo/core";
import { verifyHexHmac } from "@rakazo/core/node/secret-equals";
import { z } from "zod";

export const LINKED_PROVIDER = "whatsapp-linked";
export const LINKED_WINDOW_MS = 24 * 60 * 60 * 1000;
export const installationIdPattern = /^[a-f0-9]{32}$/u;
export const phonePattern = /^\+[1-9]\d{7,14}$/u;
export const recipientPattern = /^(\+[1-9]\d{7,14}|\*)$/u;

export function isAllContactsRecipient(recipient: string): boolean {
  return recipient === "*";
}

// Meta's currently published AI-provider markets (reviewed 2026-12-23), plus
// Dominican Republic NANP area codes. Use only explicit recipient numbers, not
// a country inferred from IP or server location. Other +1 area codes stay blocked.
const eligiblePrefixes = [
  "30",
  "31",
  "32",
  "33",
  "34",
  "36",
  "39",
  "40",
  "43",
  "45",
  "46",
  "47",
  "48",
  "49",
  "55",
  "90",
  "351",
  "352",
  "353",
  "354",
  "356",
  "357",
  "358",
  "359",
  "370",
  "371",
  "372",
  "385",
  "386",
  "420",
  "421",
  "423",
  "1809",
  "1829",
  "1849",
];

function eligiblePhone(phone: string): boolean {
  return (
    phonePattern.test(phone) && eligiblePrefixes.some((prefix) => phone.startsWith(`+${prefix}`))
  );
}

const LinkedStatus = z.object({
  state: z.enum(["pairing", "connected", "disconnected", "expired"]),
  qr: z.string().max(4096).optional(),
  qrPng: z
    .string()
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/u)
    .max(100_000)
    .optional(),
  expiresAt: z.string().datetime().optional(),
});

export const LinkedIncoming = z
  .object({
    generation: z.string().regex(installationIdPattern),
    messageId: z.string().regex(/^[A-Za-z0-9_.:-]{1,160}$/u),
    from: z.string().regex(phonePattern),
    fromLabel: z.string().trim().min(1).max(128).optional(),
    text: z.string().trim().min(1).max(16_384),
    sentAt: z.string().datetime(),
  })
  .strict();

type LinkedPair = { business: string; recipient: string; userId: string; spaceId: string };

export function approvedLinkedPair(pair: LinkedPair): boolean {
  if (!eligiblePhone(pair.business) || !pair.userId || !pair.spaceId) return false;
  if (isAllContactsRecipient(pair.recipient)) return true;
  return eligiblePhone(pair.recipient) && pair.business !== pair.recipient;
}

/** Signature the API sends with start so the broker accepts a database-approved pair. */
export function linkedApproval(secret: string, pair: LinkedPair, generation: string): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify([pair.business, pair.recipient, pair.userId, pair.spaceId, generation]))
    .digest("hex");
}
type LinkedGatewaySettings = {
  origin: string;
  token: string;
  webhookSecret: string;
  pairs: ReadonlySet<string>;
};

export function pairKey(pair: LinkedPair) {
  return JSON.stringify([pair.business, pair.recipient, pair.userId, pair.spaceId]);
}

/** HTTPS anywhere, or HTTP on loopback and single-label Compose service names. */
function allowedLinkedOrigin(value: string | undefined): URL | null {
  const url = URL.parse(value ?? "");
  if (!url || url.username || url.password || url.search || url.hash || url.pathname !== "/")
    return null;
  if (url.protocol === "https:") return url;
  if (url.protocol !== "http:") return null;
  const host = url.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]")
    return url;
  if (!host.includes(".")) return url;
  return null;
}

export function linkedGatewayFromEnv(
  env: Record<string, string | undefined>,
): LinkedGatewaySettings | null {
  // Do not enable on a developer machine or simply because a number can be linked.
  if (env.ALMA_WHATSAPP_LINKED_ENABLED !== "true") return null;
  const url = allowedLinkedOrigin(env.ALMA_WHATSAPP_LINKED_GATEWAY_URL);
  const token = env.ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN ?? "";
  const webhookSecret = env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET ?? "";
  if (
    !url ||
    token.length < 32 ||
    webhookSecret.length < 32 ||
    token === webhookSecret ||
    !env.ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF?.trim()
  )
    return null;
  const pairs = new Set<string>();
  try {
    const approved = z
      .array(
        z
          .object({
            business: z.string(),
            recipient: z.string().regex(recipientPattern),
            userId: z.string().min(1),
            spaceId: z.string().min(1),
          })
          .strict(),
      )
      .max(1000)
      .parse(JSON.parse(env.ALMA_WHATSAPP_LINKED_APPROVED_PAIRS ?? "[]"));
    for (const pair of approved) {
      if (!approvedLinkedPair(pair)) return null;
      pairs.add(pairKey(pair));
    }
  } catch {
    return null;
  }
  return { origin: url.origin, token, webhookSecret, pairs };
}

export function verifyLinkedSignature(
  secret: string,
  body: string,
  signature: string | null,
): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/u.test(signature)) return false;
  return verifyHexHmac(signature, secret, body, "sha256=");
}

export class WhatsAppLinkedGateway {
  constructor(
    readonly settings: LinkedGatewaySettings,
    private readonly fetcher = fetch,
  ) {}

  hasApproval(actor: { userId: string; spaceId: string }): boolean {
    for (const key of this.settings.pairs) {
      const [, , userId, spaceId] = JSON.parse(key) as string[];
      if (userId === actor.userId && spaceId === actor.spaceId) return true;
    }
    return false;
  }

  allowed(pair: LinkedPair): boolean {
    return approvedLinkedPair(pair) && this.settings.pairs.has(pairKey(pair));
  }

  private async request(
    id: string,
    action: string,
    data?: object,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (!installationIdPattern.test(id)) throw new Error("Invalid linked installation");
    const response = await this.fetcher(
      new URL(`/v1/sessions/${id}/${action}`, this.settings.origin),
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.settings.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(data ?? {}),
        redirect: "error",
        signal: deadlineSignal(10_000, signal),
      },
    );
    if (!response.ok) throw new Error("WhatsApp linked gateway unavailable");
    if (!response.body || Number(response.headers.get("content-length")) > 128_000)
      throw new Error("Invalid linked gateway response");
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 128_000) {
        await reader.cancel();
        throw new Error("Invalid linked gateway response");
      }
      parts.push(value);
    }
    try {
      return JSON.parse(Buffer.concat(parts).toString("utf8"));
    } catch {
      throw new Error("Invalid linked gateway response");
    }
  }

  async start(id: string, pair: LinkedPair, generation: string) {
    if (!approvedLinkedPair(pair)) throw new Error("WhatsApp pair is not authorized");
    return safeStatus(
      await this.request(id, "start", {
        ...pair,
        generation,
        approval: linkedApproval(this.settings.webhookSecret, pair, generation),
      }),
    );
  }

  async status(id: string, generation: string) {
    return safeStatus(await this.request(id, "status", { generation }));
  }

  async revoke(id: string, generation: string) {
    await this.request(id, "revoke", { generation });
  }

  async send(
    id: string,
    pair: LinkedPair,
    generation: string,
    body: string,
    idempotencyKey: string,
    signal: AbortSignal,
    to = pair.recipient,
  ) {
    if (!approvedLinkedPair(pair)) throw new Error("WhatsApp pair is not authorized");
    if (isAllContactsRecipient(pair.recipient)) {
      if (!phonePattern.test(to) || to === pair.business)
        throw new Error("WhatsApp linked reply refused");
    } else if (to !== pair.recipient) throw new Error("WhatsApp linked reply refused");
    return z
      .object({ handle: z.string().min(1).max(160) })
      .parse(await this.request(id, "send", { generation, to, body, idempotencyKey }, signal));
  }

  async chats(id: string, generation: string, limit: number, signal?: AbortSignal) {
    return z
      .object({
        chats: z.array(
          z.object({
            phone: z.string().regex(phonePattern),
            name: z.string().max(128),
            preview: z.string().max(4096),
            at: z.string().nullable(),
            unread: z.number().int().nonnegative(),
          }),
        ),
      })
      .parse(await this.request(id, "chats", { generation, limit }, signal));
  }

  async messages(
    id: string,
    generation: string,
    chat: string,
    limit: number,
    signal?: AbortSignal,
  ) {
    return z
      .object({
        phone: z.string().regex(phonePattern),
        name: z.string().max(128),
        messages: z.array(
          z.object({
            id: z.string().max(160),
            text: z.string().max(4096),
            at: z.string(),
            fromMe: z.boolean(),
          }),
        ),
      })
      .parse(await this.request(id, "messages", { generation, chat, limit }, signal));
  }
}

function safeStatus(input: unknown): z.infer<typeof LinkedStatus> {
  const parsed = LinkedStatus.safeParse(input);
  if (!parsed.success) throw new Error("Invalid linked gateway status");
  const status = parsed.data;
  if (status.state !== "pairing") return { state: status.state };
  const now = Date.now();
  if (
    !status.expiresAt ||
    Date.parse(status.expiresAt) <= now ||
    Date.parse(status.expiresAt) > now + 120_000
  )
    return { state: "expired" };
  return status;
}

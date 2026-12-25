import { eligible, isAllContacts, pairKey } from "./session.mjs";

/** HTTPS anywhere, or HTTP on loopback and single-label Compose service names. */
export function allowedLinkedOrigin(value) {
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

export function parseApprovedPairs(raw) {
  const approved = JSON.parse(raw ?? "[]");
  if (!Array.isArray(approved) || approved.length > 1000) throw new Error();
  return new Set(
    approved.map((pair) => {
      if (
        !eligible(pair.business) ||
        typeof pair.userId !== "string" ||
        !pair.userId ||
        typeof pair.spaceId !== "string" ||
        !pair.spaceId ||
        (!isAllContacts(pair.recipient) &&
          (!eligible(pair.recipient) || pair.business === pair.recipient))
      )
        throw new Error();
      return pairKey(pair);
    }),
  );
}

const binds = new Set(["127.0.0.1", "0.0.0.0", "::1", "::"]);

export function linkedBrokerConfigFromEnv(env) {
  const token = env.ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN ?? "";
  const secret = env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET ?? "";
  const key = Buffer.from(env.ALMA_WHATSAPP_LINKED_STORAGE_KEY ?? "", "base64");
  const origin = allowedLinkedOrigin(env.ALMA_WHATSAPP_LINKED_CALLBACK_ORIGIN);
  const bind = env.ALMA_WHATSAPP_LINKED_BIND ?? "127.0.0.1";
  const port = Number(env.ALMA_WHATSAPP_LINKED_PORT ?? 4318);
  let pairs;
  try {
    pairs = parseApprovedPairs(env.ALMA_WHATSAPP_LINKED_APPROVED_PAIRS);
  } catch {
    throw new Error("Invalid approved pair configuration");
  }
  if (
    env.ALMA_WHATSAPP_LINKED_ENABLED !== "true" ||
    !env.ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF?.trim() ||
    !pairs.size ||
    token.length < 32 ||
    secret.length < 32 ||
    token === secret ||
    key.length !== 32 ||
    !origin ||
    !binds.has(bind) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(
      "Linked-device broker disabled: documented authorization, approved pairs and secure configuration required.",
    );
  }
  const dir = env.ALMA_WHATSAPP_LINKED_STORAGE_DIR;
  if (!dir) throw new Error("Encrypted persistent session directory required");
  return { token, secret, key, origin, pairs, dir, port, bind };
}

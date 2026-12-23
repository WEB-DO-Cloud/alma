import { timingSafeEqual } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { createLinkedBroker } from "./broker.mjs";
import { EncryptedSessions, eligible, pairKey } from "./session.mjs";

const env = process.env;
const token = env.ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN ?? "";
const secret = env.ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET ?? "";
const key = Buffer.from(env.ALMA_WHATSAPP_LINKED_STORAGE_KEY ?? "", "base64");
const origin = URL.parse(env.ALMA_WHATSAPP_LINKED_CALLBACK_ORIGIN ?? "");
let pairs;
try {
  const approved = JSON.parse(env.ALMA_WHATSAPP_LINKED_APPROVED_PAIRS ?? "[]");
  if (!Array.isArray(approved) || approved.length > 1000) throw new Error();
  pairs = new Set(
    approved.map((pair) => {
      if (
        !eligible(pair.business) ||
        !eligible(pair.recipient) ||
        pair.business === pair.recipient ||
        typeof pair.userId !== "string" ||
        !pair.userId ||
        typeof pair.spaceId !== "string" ||
        !pair.spaceId
      )
        throw new Error();
      return pairKey(pair);
    }),
  );
} catch {
  throw new Error("Invalid approved pair configuration");
}

if (
  env.ALMA_WHATSAPP_LINKED_ENABLED !== "true" ||
  env.PRIVACY_GATEWAY_REQUIRED !== "true" ||
  !env.ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF?.trim() ||
  !pairs.size ||
  token.length < 32 ||
  secret.length < 32 ||
  token === secret ||
  key.length !== 32 ||
  !origin ||
  origin.protocol !== "https:" ||
  origin.username ||
  origin.password ||
  origin.pathname !== "/" ||
  origin.search ||
  origin.hash
) {
  throw new Error(
    "Linked-device broker disabled: documented authorization, approved pairs, privacy and secure configuration required.",
  );
}
const dir = env.ALMA_WHATSAPP_LINKED_STORAGE_DIR;
if (!dir) throw new Error("Encrypted persistent session directory required");
await mkdir(dir, { recursive: true, mode: 0o700 });
const lockPath = join(dir, ".broker.lock");
const lock = await open(lockPath, "wx", 0o600);
const {
  default: makeWASocket,
  BufferJSON,
  DisconnectReason,
  initAuthCreds,
  jidDecode,
  proto,
} = await import("baileys");
const storage = new EncryptedSessions(dir, key, BufferJSON);
const broker = createLinkedBroker({
  storage,
  pairs,
  origin,
  secret,
  driver: { makeWASocket, DisconnectReason, initAuthCreds, jidDecode, proto },
});

function authorized(request) {
  const actual = Buffer.from(request.headers.authorization ?? "");
  const required = Buffer.from("Bearer " + token);
  return actual.length === required.length && timingSafeEqual(actual, required);
}
async function input(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 64_000) throw new Error("Too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
const server = createServer(async (request, response) => {
  response.setHeader("cache-control", "no-store");
  response.setHeader("content-type", "application/json");
  const route = /^\/v1\/sessions\/([a-f0-9]{32})\/(start|status|revoke|send)$/u.exec(
    request.url ?? "",
  );
  if (!route || request.method !== "POST" || !authorized(request)) {
    response.writeHead(403).end("{}");
    return;
  }
  try {
    const body = await input(request);
    const result = await broker.execute(route[1], route[2], body);
    response.end(JSON.stringify(result));
  } catch {
    response.writeHead(409).end("{}");
  }
});
// Loopback-only by default. Put behind a private authenticated HTTPS proxy, never the public web app.
server.listen(Number(env.ALMA_WHATSAPP_LINKED_PORT ?? 4318), "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    server.close();
    await broker.close();
    await lock.close();
    await unlink(lockPath);
    process.exit(0);
  });

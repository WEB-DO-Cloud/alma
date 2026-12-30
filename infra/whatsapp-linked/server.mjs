import { timingSafeEqual } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { createLinkedBroker } from "./broker.mjs";
import { linkedBrokerConfigFromEnv } from "./config.mjs";
import { EncryptedSessions } from "./session.mjs";

const { token, secret, key, origin, pairs, dir, port, bind } = linkedBrokerConfigFromEnv(
  process.env,
);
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
  const required = Buffer.from(`Bearer ${token}`);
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
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200).end('{"ok":true}');
    return;
  }
  const route = /^\/v1\/sessions\/([a-f0-9]{32})\/(start|status|revoke|send|chats|messages)$/u.exec(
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
// Loopback by default. Containers set ALMA_WHATSAPP_LINKED_BIND=0.0.0.0 on a private network.
server.listen(port, bind);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    server.close();
    await broker.close();
    await lock.close();
    await unlink(lockPath);
    process.exit(0);
  });

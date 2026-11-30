import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { AgentImportErrorReason } from "@rakazo/contracts";
import { MEMORY_INDEX_PATH } from "@rakazo/contracts";
import { isUniqueViolation } from "@rakazo/db";

/** Every list in a create request is a set, so keys and lists are sorted before hashing. */
export function requestDigest(request: unknown): string {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value
          .map((item) => JSON.stringify(canonical(item)))
          .sort()
          .map((item) => JSON.parse(item) as unknown)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
          )
        : value;
  return createHash("sha256")
    .update(JSON.stringify(canonical(request)))
    .digest("hex");
}

/** The provider's own error text is never passed on: it can echo details of the request. */
export function keyCheckFailure(error: unknown, providerName: string) {
  if (signalAborted(error)) return error;
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  const reason: AgentImportErrorReason = message.includes("rejected")
    ? "key_rejected"
    : message.includes("could not verify")
      ? "key_unverified"
      : "key_check_failed";
  return new ORPCError("BAD_REQUEST", {
    message: `The ${providerName} API key could not be connected.`,
    data: { reason, provider: providerName },
  });
}

function signalAborted(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

export function refused(
  code: "BAD_REQUEST" | "CONFLICT" | "NOT_FOUND" | "PRECONDITION_FAILED",
  reason: AgentImportErrorReason,
  message: string,
) {
  return new ORPCError(code, { message, data: { reason } });
}

export function conflict(message: string) {
  return (error: unknown): never => {
    if (isUniqueViolation(error)) throw refused("CONFLICT", "name_just_taken", message);
    throw error;
  };
}

export function freeSlug(slug: string, used: Set<string>): string {
  let candidate = slug;
  for (let n = 2; used.has(candidate); n += 1) {
    const tail = `-${n}`;
    candidate = `${slug.slice(0, 64 - tail.length)}${tail}`;
  }
  used.add(candidate);
  return candidate;
}

/** Daily logs and other notes first (in plan order, oldest first), then USER.md, then MEMORY.md. */
export function curatedRank(path: string): number {
  return path === MEMORY_INDEX_PATH ? 2 : path === "USER.md" ? 1 : 0;
}

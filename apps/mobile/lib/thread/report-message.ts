import { bestEffort } from "@rakazo/logging/best-effort";
import { rpc } from "../api/api";

/** Sends a support message again after delivery to the support inbox failed. */
export function retrySupportMessage(botId: string, messageId: string): Promise<void> {
  return bestEffort(
    "retry a support message",
    rpc("threads/retrySupport", { botId, messageId }).then(() => undefined),
  );
}

/** Records that the person flagged an assistant response. Does not start a turn. */
export function reportAssistantMessage(
  target: { botId: string } | { groupId: string },
  messageId: string,
): Promise<void> {
  return bestEffort(
    "report a response",
    rpc("threads/report", { ...target, messageId }).then(() => undefined),
  );
}

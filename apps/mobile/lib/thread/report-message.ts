import { bestEffort } from "@rakazo/logging/best-effort";
import { rpc } from "../api/api";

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

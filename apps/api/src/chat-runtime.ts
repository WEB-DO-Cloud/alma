import type { AgentRuntime } from "@rakazo/adapter-kit";
import { PiAgentRuntime, ScriptedAgentRuntime, selectChatRuntime } from "@rakazo/adapters";

/** The chat runtime for this process: scripted in tests, otherwise the plan's hosted model. */
export function apiChatRuntime(
  agentRuntime: string,
  sessionRoot: string | undefined,
): AgentRuntime {
  const base =
    agentRuntime === "scripted" ? new ScriptedAgentRuntime() : new PiAgentRuntime({ sessionRoot });
  return selectChatRuntime(agentRuntime, base);
}

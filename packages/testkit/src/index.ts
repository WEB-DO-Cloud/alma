export { DestinationEmulator, McpEmulator } from "@rakazo/adapters";
export { discardBotIntroRun } from "./discard-bot-intro.js";

export function sessionCookieHeader(response: Response) {
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length) return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
  return response.headers.get("set-cookie")?.split(",")[0]?.split(";")[0] ?? "";
}

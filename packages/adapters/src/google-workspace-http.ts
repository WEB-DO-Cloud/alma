import type { AdapterContext } from "@rakazo/adapter-kit";
import type { DrivePick } from "./google-scope-mode.js";

const RESPONSE_LIMIT = 1_000_000;

export function actorContext(input: {
  spaceId: string;
  userId: string;
  signal: AbortSignal;
}): AdapterContext {
  return {
    operationId: "google-workspace",
    traceId: "google-workspace",
    spaceId: input.spaceId,
    userId: input.userId,
    signal: input.signal,
  };
}

function headerValue(value: string): string {
  if (/[\r\n]/.test(value)) throw new Error("That value cannot contain a new line.");
  return value;
}

function isoTime(value: unknown, name: string): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw new Error(`${name} must be a time.`);
  }
  return new Date(value).toISOString();
}

export function textArg(args: Record<string, unknown>, name: string): string {
  const value = args[name];
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is required.`);
  return value;
}

function rfc822(headers: Record<string, string>, body: string): string {
  const lines = Object.entries(headers).map(([name, value]) => `${name}: ${headerValue(value)}`);
  lines.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", body);
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export function toolRequest(
  name: string,
  args: Record<string, unknown>,
  now: Date,
): { url: string; method: "GET" | "POST"; body?: string } {
  if (name === "gmail_list_labels") {
    return { url: "https://gmail.googleapis.com/gmail/v1/users/me/labels", method: "GET" };
  }
  if (name === "gmail_search_threads") {
    const q = textArg(args, "q");
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/threads");
    url.searchParams.set("q", q);
    url.searchParams.set("maxResults", "10");
    return { url: url.toString(), method: "GET" };
  }
  if (name === "gmail_read_thread") {
    const id = textArg(args, "id");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("id is not a thread id.");
    const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}`);
    url.searchParams.set("format", "full");
    return { url: url.toString(), method: "GET" };
  }
  if (name === "gmail_create_draft") {
    const raw = rfc822(
      { To: textArg(args, "to"), Subject: headerValue(textArg(args, "subject")) },
      textArg(args, "body"),
    );
    return {
      url: "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
      method: "POST",
      body: JSON.stringify({ message: { raw } }),
    };
  }
  if (name === "gmail_send") {
    const subject = typeof args.subject === "string" ? args.subject.trim() : "";
    const raw = rfc822(
      { To: textArg(args, "to"), Subject: subject ? headerValue(subject) : "" },
      textArg(args, "body"),
    );
    return {
      url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      method: "POST",
      body: JSON.stringify({ raw }),
    };
  }
  if (name === "calendar_list_calendars") {
    return {
      url: "https://www.googleapis.com/calendar/v3/users/me/calendarList",
      method: "GET",
    };
  }
  if (name === "calendar_list_events") {
    const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    url.searchParams.set("maxResults", "10");
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("timeMin", now.toISOString());
    return { url: url.toString(), method: "GET" };
  }
  if (name === "calendar_create_event") {
    return {
      url: "https://www.googleapis.com/calendar/v3/calendars/primary/events",
      method: "POST",
      body: JSON.stringify({
        summary: headerValue(textArg(args, "summary")),
        start: { dateTime: isoTime(args.start, "start") },
        end: { dateTime: isoTime(args.end, "end") },
      }),
    };
  }
  if (name === "drive_search_files") {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", textArg(args, "q"));
    url.searchParams.set("pageSize", "10");
    url.searchParams.set("fields", "files(id,name,mimeType,modifiedTime)");
    return { url: url.toString(), method: "GET" };
  }
  throw new Error("Unknown Google tool.");
}

export async function readGoogleJson(response: Response): Promise<unknown> {
  const text = await readLimitedText(response);
  if (!response.ok) throw new Error(`Google returned ${response.status}.`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("The response was not JSON.");
  }
}

export async function readLimitedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (reader) {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      total += step.value.byteLength;
      if (total > RESPONSE_LIMIT) {
        await reader.cancel().catch(() => undefined);
        throw new Error("The response was too large.");
      }
      chunks.push(step.value);
    }
  }
  const text = reader ? Buffer.concat(chunks).toString("utf8") : await response.text();
  if (!reader && text.length > RESPONSE_LIMIT) throw new Error("The response was too large.");
  return text;
}

export function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

export function drivePicks(value: unknown): DrivePick[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const picks: DrivePick[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { id?: unknown; name?: unknown; mimeType?: unknown };
    if (
      typeof record.id !== "string" ||
      typeof record.name !== "string" ||
      typeof record.mimeType !== "string"
    ) {
      continue;
    }
    picks.push({ id: record.id, name: record.name, mimeType: record.mimeType });
  }
  return picks;
}

export function exportMime(mime: string): string | null {
  if (mime === "application/vnd.google-apps.document") return "text/plain";
  if (mime === "application/vnd.google-apps.presentation") return "text/plain";
  if (mime === "application/vnd.google-apps.spreadsheet") return "text/csv";
  return null;
}

export function textMime(mime: string): boolean {
  return (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    mime.endsWith("+json") ||
    mime.endsWith("+xml")
  );
}

export function exportFileUrl(id: string, mime: string): string {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${id}/export`);
  url.searchParams.set("mimeType", mime);
  return url.toString();
}

export function mediaFileUrl(id: string): string {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${id}`);
  url.searchParams.set("alt", "media");
  return url.toString();
}

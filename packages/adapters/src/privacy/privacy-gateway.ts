import { createHash } from "node:crypto";
import { ALMA_INFERENCE_BASE_URL } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";

const PRIVACY_GATEWAY_TIMEOUT_MS = 8_000;
const MUNITO_HOST = "api.eu.munito.ai";

type PrivacyEntity = {
  label: string;
  text: string;
  start: number;
  end: number;
};

type PrivacyGatewayConfig = {
  url: string;
  token: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

type PrivacyScope = { organizationId: string; spaceId: string; requestId: string };

export class PrivacyGatewayError extends ClientError {
  constructor(message: string) {
    super("SERVICE_UNAVAILABLE", message);
  }
}

const PLACEHOLDER = /\[ALMA_[A-Z0-9]+_\d+_[A-F0-9]{8}\]/g;

export function privacyGatewayFromEnv(
  source: Record<string, string | undefined> = process.env,
): PrivacyGatewayConfig | null {
  const url = source.PRIVACY_GATEWAY_URL?.trim();
  const token = source.PRIVACY_GATEWAY_TOKEN?.trim();
  if (!url && !token) return null;
  if (!url || !token) {
    throw new PrivacyGatewayError("Privacy gateway is not fully configured");
  }
  return { url: url.replace(/\/$/, ""), token };
}

export function assertAlmaInferenceTarget(
  target: string | URL,
  source: Record<string, string | undefined> = process.env,
): void {
  if (!source.ALMA_INFERENCE_API_KEY?.trim() && source.PRIVACY_GATEWAY_REQUIRED !== "true") {
    return;
  }
  const url = typeof target === "string" ? new URL(target) : target;
  const expected = new URL(source.ALMA_INFERENCE_BASE_URL?.trim() || ALMA_INFERENCE_BASE_URL);
  if (url.hostname !== expected.hostname || url.hostname !== MUNITO_HOST) {
    throw new PrivacyGatewayError("Inference provider mismatch");
  }
  if (url.protocol !== "https:") {
    throw new PrivacyGatewayError("Inference region failure");
  }
}

export async function detectPrivacyEntities(
  text: string,
  config: PrivacyGatewayConfig,
): Promise<{ entities: PrivacyEntity[] }> {
  const send = config.fetch ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    config.timeoutMs ?? PRIVACY_GATEWAY_TIMEOUT_MS,
  );
  try {
    const response = await send(`${config.url}/v1/detect`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new PrivacyGatewayError("Privacy gateway rejected the request");
    }
    const body = (await response.json()) as { entities?: unknown };
    if (!Array.isArray(body.entities)) {
      throw new PrivacyGatewayError("Privacy gateway returned invalid output");
    }
    const entities: PrivacyEntity[] = [];
    for (const item of body.entities) {
      if (!item || typeof item !== "object") {
        throw new PrivacyGatewayError("Privacy gateway returned invalid output");
      }
      const row = item as Record<string, unknown>;
      if (
        typeof row.label !== "string" ||
        typeof row.text !== "string" ||
        typeof row.start !== "number" ||
        typeof row.end !== "number"
      ) {
        throw new PrivacyGatewayError("Privacy gateway returned invalid output");
      }
      entities.push({
        label: row.label,
        text: row.text,
        start: row.start,
        end: row.end,
      });
    }
    return { entities };
  } catch (error) {
    if (error instanceof PrivacyGatewayError) throw error;
    throw new PrivacyGatewayError("Privacy gateway is unavailable");
  } finally {
    clearTimeout(timer);
  }
}

type PlaceholderMap = Map<string, string>;

function scopeTag(scope: PrivacyScope): string {
  return createHash("sha256")
    .update(`${scope.organizationId}\0${scope.spaceId}\0${scope.requestId}`)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
}

export async function redactForInference(
  text: string,
  scope: PrivacyScope,
  config: PrivacyGatewayConfig,
  existing: PlaceholderMap = new Map(),
): Promise<{ text: string; placeholders: PlaceholderMap }> {
  if (!text) return { text, placeholders: existing };
  const detected = await detectPrivacyEntities(text, config);
  const placeholders = new Map(existing);
  const reverse = new Map([...placeholders].map(([placeholder, value]) => [value, placeholder]));
  const spans = [...detected.entities].sort((a, b) => b.start - a.start);
  let next = text;
  let index = placeholders.size;
  const tag = scopeTag(scope);
  for (const span of spans) {
    if (span.start < 0 || span.end > next.length || span.start >= span.end) {
      throw new PrivacyGatewayError("Privacy gateway returned invalid output");
    }
    const value = next.slice(span.start, span.end);
    if (value !== span.text) {
      throw new PrivacyGatewayError("Privacy gateway returned invalid output");
    }
    let placeholder = reverse.get(value);
    if (!placeholder) {
      index += 1;
      placeholder = `[ALMA_${span.label.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "PII"}_${index}_${tag}]`;
      placeholders.set(placeholder, value);
      reverse.set(value, placeholder);
    }
    next = `${next.slice(0, span.start)}${placeholder}${next.slice(span.end)}`;
  }
  return { text: next, placeholders };
}

export function restorePlaceholders(text: string, placeholders: PlaceholderMap): string {
  return text.replace(PLACEHOLDER, (match) => placeholders.get(match) ?? match);
}

async function redactJsonPayload(
  value: unknown,
  scope: PrivacyScope,
  config: PrivacyGatewayConfig,
  placeholders: PlaceholderMap = new Map(),
): Promise<{ value: unknown; placeholders: PlaceholderMap }> {
  if (typeof value === "string") {
    const redacted = await redactForInference(value, scope, config, placeholders);
    return { value: redacted.text, placeholders: redacted.placeholders };
  }
  if (Array.isArray(value)) {
    const items = [];
    let maps = placeholders;
    for (const item of value) {
      const next = await redactJsonPayload(item, scope, config, maps);
      items.push(next.value);
      maps = next.placeholders;
    }
    return { value: items, placeholders: maps };
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    let maps = placeholders;
    for (const [key, item] of Object.entries(value)) {
      const next = await redactJsonPayload(item, scope, config, maps);
      out[key] = next.value;
      maps = next.placeholders;
    }
    return { value: out, placeholders: maps };
  }
  return { value, placeholders };
}

function payloadText(body: BodyInit | null | undefined): string {
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return new TextDecoder().decode(body);
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  throw new PrivacyGatewayError("Privacy gateway requires a text inference payload");
}

export function privacyFetch(
  inner: typeof fetch,
  config: PrivacyGatewayConfig,
  scope: PrivacyScope,
  options: { checkInferenceTarget?: boolean } = {},
): typeof fetch {
  return async (input, init) => {
    const target =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (options.checkInferenceTarget !== false) assertAlmaInferenceTarget(target);
    let parsed: unknown;
    try {
      parsed = JSON.parse(payloadText(init?.body));
    } catch (error) {
      if (error instanceof PrivacyGatewayError) throw error;
      throw new PrivacyGatewayError("Privacy gateway could not read the inference payload");
    }
    const redacted = await redactJsonPayload(parsed, scope, config);
    const response = await inner(input, { ...init, body: JSON.stringify(redacted.value) });
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream") && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let pending = "";
      const stream = new ReadableStream({
        async pull(controller) {
          const { done, value } = await reader.read();
          if (done) {
            if (pending) {
              controller.enqueue(
                encoder.encode(restorePlaceholders(pending, redacted.placeholders)),
              );
            }
            controller.close();
            return;
          }
          pending += decoder.decode(value, { stream: true });
          const parts = pending.split(/(?<=\])/);
          pending = parts.pop() ?? "";
          const restored = parts
            .map((part) => restorePlaceholders(part, redacted.placeholders))
            .join("");
          if (restored) controller.enqueue(encoder.encode(restored));
        },
        cancel() {
          return reader.cancel();
        },
      });
      return new Response(stream, response);
    }
    const text = await response.text();
    return new Response(restorePlaceholders(text, redacted.placeholders), response);
  };
}

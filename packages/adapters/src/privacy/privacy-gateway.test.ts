import { describe, expect, it } from "vitest";
import {
  assertAlmaInferenceTarget,
  detectPrivacyEntities,
  PrivacyGatewayError,
  privacyFetch,
  privacyGatewayFromEnv,
  redactForInference,
  restorePlaceholders,
} from "./privacy-gateway.js";

const scope = { organizationId: "org-1", spaceId: "space-1", requestId: "req-1" };

function detector(entities: { label: string; text: string; start: number; end: number }[]) {
  return async () =>
    new Response(JSON.stringify({ entities }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

describe("privacy gateway", () => {
  it("fails closed when the detector is missing, times out, or returns invalid output", async () => {
    expect(privacyGatewayFromEnv({})).toBeNull();
    expect(() => privacyGatewayFromEnv({ PRIVACY_GATEWAY_URL: "http://privacy" })).toThrow(
      PrivacyGatewayError,
    );
    await expect(
      detectPrivacyEntities("hola", {
        url: "http://privacy",
        token: "secret",
        fetch: async () => new Response("nope", { status: 503 }),
      }),
    ).rejects.toThrow("Privacy gateway rejected the request");
    await expect(
      detectPrivacyEntities("hola", {
        url: "http://privacy",
        token: "secret",
        fetch: async () => new Response(JSON.stringify({}), { status: 200 }),
      }),
    ).rejects.toThrow("invalid output");
  });

  it("redacts multilingual names, phones, emails and Dominican IDs with scoped placeholders", async () => {
    const text =
      "María Pérez, cédula 001-1234567-8, +1 809 555 0148, marie.dupont@example.fr, Calle El Conde 12";
    const entities = [
      { label: "person", text: "María Pérez", start: 0, end: 11 },
      { label: "national_id_number", text: "001-1234567-8", start: 20, end: 33 },
      { label: "phone_number", text: "+1 809 555 0148", start: 35, end: 50 },
      { label: "email", text: "marie.dupont@example.fr", start: 52, end: 75 },
      { label: "address", text: "Calle El Conde 12", start: 77, end: 94 },
    ];
    const redacted = await redactForInference(text, scope, {
      url: "http://privacy",
      token: "secret",
      fetch: detector(entities),
    });
    expect(redacted.text).not.toContain("María Pérez");
    expect(redacted.text).not.toContain("001-1234567-8");
    expect(redacted.text).not.toContain("marie.dupont@example.fr");
    expect(restorePlaceholders(redacted.text, redacted.placeholders)).toBe(text);
    const other = await redactForInference(
      text,
      { organizationId: "org-2", spaceId: "space-2", requestId: "req-2" },
      {
        url: "http://privacy",
        token: "secret",
        fetch: detector(entities),
      },
    );
    expect([...redacted.placeholders.keys()][0]).not.toBe([...other.placeholders.keys()][0]);
  });

  it("filters tool results and restores streamed placeholders", async () => {
    let placeholder = "";
    const fetchImpl = privacyFetch(
      async (_input, init) => {
        expect(String(init?.body)).not.toContain("ana@example.com");
        placeholder = String(init?.body).match(/\[ALMA_EMAIL_1_[A-F0-9]{8}\]/)?.[0] ?? "";
        return new Response(`data: {"text":"${placeholder}"}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      },
      {
        url: "http://privacy",
        token: "secret",
        fetch: async (_url, init) => {
          const text = JSON.parse(String(init?.body)).text as string;
          const start = text.indexOf("ana@example.com");
          const entities =
            start >= 0 ? [{ label: "email", text: "ana@example.com", start, end: start + 15 }] : [];
          return new Response(JSON.stringify({ entities }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        },
      },
      scope,
    );
    const response = await fetchImpl("https://api.eu.munito.ai/inference/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        messages: [
          { role: "user", content: "escribe ana@example.com" },
          { role: "tool", content: "Luis Peña lives at Calle El Conde 12" },
        ],
      }),
    });
    expect(await response.text()).toContain("ana@example.com");
  });

  it("fails closed on timeout and inference provider mismatch", async () => {
    await expect(
      detectPrivacyEntities("hola", {
        url: "http://privacy",
        token: "secret",
        timeoutMs: 5,
        fetch: (_url, init) =>
          new Promise((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      }),
    ).rejects.toThrow("unavailable");
    const previous = process.env.ALMA_INFERENCE_API_KEY;
    process.env.ALMA_INFERENCE_API_KEY = "k";
    try {
      expect(() => assertAlmaInferenceTarget("https://api.openai.com/v1/chat/completions")).toThrow(
        "provider mismatch",
      );
    } finally {
      if (previous === undefined) delete process.env.ALMA_INFERENCE_API_KEY;
      else process.env.ALMA_INFERENCE_API_KEY = previous;
    }
  });
});

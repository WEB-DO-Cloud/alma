import { describe, expect, it } from "vitest";
import { createOpenAiCompatibleFetch } from "./pi-openai-compatible-provider.js";

const url = "https://api.eu.munito.ai/inference/v1/chat/completions";

function recorder(statuses: { status: number; body?: string }[]) {
  const tiers: (string | null)[] = [];
  const bodies: string[] = [];
  const impl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    tiers.push(new Headers(init?.headers).get("munito-service-tier"));
    bodies.push(String(init?.body ?? ""));
    const next = statuses.shift() ?? { status: 200 };
    return new Response(next.body ?? "{}", { status: next.status });
  }) as typeof fetch;
  return { impl, tiers, bodies };
}

describe("flex tier fallback", () => {
  it("retries once on the standard tier when flex is refused with 503", async () => {
    const r = recorder([{ status: 503, body: '{"error":{"code":"capacity"}}' }, { status: 200 }]);
    const f = createOpenAiCompatibleFetch(r.impl, undefined, {
      headers: { "munito-service-tier": "flex" },
    });
    const res = await f(url, { method: "POST", body: '{"a":1}' });
    expect(res.status).toBe(200);
    expect(r.tiers).toEqual(["flex", "standard"]);
    expect(r.bodies).toEqual(['{"a":1}', '{"a":1}']);
  });

  it("retries once when flex is refused with 429 no spare capacity", async () => {
    const r = recorder([
      { status: 429, body: '{"error":{"code":"rate_limit_exceeded"}}' },
      { status: 200 },
    ]);
    const f = createOpenAiCompatibleFetch(r.impl, undefined, {
      headers: { "munito-service-tier": "flex" },
    });
    expect((await f(url, { method: "POST", body: "{}" })).status).toBe(200);
    expect(r.tiers).toEqual(["flex", "standard"]);
  });

  it("does not retry a spend-limit refusal", async () => {
    const r = recorder([
      { status: 429, body: '{"error":{"code":"organization_spend_limit_exceeded"}}' },
    ]);
    const f = createOpenAiCompatibleFetch(r.impl, undefined, {
      headers: { "munito-service-tier": "flex" },
    });
    expect((await f(url, { method: "POST", body: "{}" })).status).toBe(429);
    expect(r.tiers).toEqual(["flex"]);
  });

  it("leaves priority and untiered requests unchanged", async () => {
    const r = recorder([{ status: 503 }, { status: 429 }]);
    const priority = createOpenAiCompatibleFetch(r.impl, undefined, {
      headers: { "munito-service-tier": "priority" },
    });
    expect((await priority(url, { method: "POST", body: "{}" })).status).toBe(503);
    const plain = createOpenAiCompatibleFetch(r.impl);
    expect((await plain(url, { method: "POST", body: "{}" })).status).toBe(429);
    expect(r.tiers).toEqual(["priority", null]);
  });

  it("returns the standard refusal when the fallback is also refused", async () => {
    const r = recorder([{ status: 503 }, { status: 503 }]);
    const f = createOpenAiCompatibleFetch(r.impl, undefined, {
      headers: { "munito-service-tier": "flex" },
    });
    expect((await f(url, { method: "POST", body: "{}" })).status).toBe(503);
    expect(r.tiers).toEqual(["flex", "standard"]);
  });
});

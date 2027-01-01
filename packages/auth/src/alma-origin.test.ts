import { expect, it, vi } from "vitest";
import { createAuth } from "./index.js";

const lookup = vi.fn(async () => null);
const auth = createAuth({ user: { findFirst: lookup, findMany: async () => [] } } as never, {
  secret: "fixture-auth-secret-only-for-offline-testing-012345",
  baseURL: "https://api.example.invalid",
  webOrigin: "https://app.example.invalid",
  signupsEnabled: "false",
  signupAllowlist: "",
});
function attempt(origin: string, callbackURL = "alma://sign-in") {
  return auth.handler(
    new Request("https://api.example.invalid/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie: "fixture=1" },
      body: JSON.stringify({
        email: "person@example.invalid",
        password: "fixture-password",
        callbackURL,
      }),
    }),
  );
}
it.each(["alma://sign-in", "alma://account"])(
  "allows the ALMA client through to authentication for %s",
  async (callback) => {
    expect((await attempt("alma://", callback)).status).toBe(401);
  },
);
it.each([
  "rakazo://",
  "alma://other",
  "alma://sign-in",
  "alma:///",
  "alma://@other",
  "alma://.invalid",
  "ALMA://",
])("rejects origin %s", async (origin) => {
  expect((await attempt(origin)).status).toBe(403);
});
it.each([
  "rakazo://sign-in",
  "alma://sign-in.invalid",
  "alma://account/path",
  "alma://other",
  "alma://sign-in?redirect=other",
])("rejects callback %s", async (callback) => {
  expect((await attempt("alma://", callback)).status).toBe(403);
});

it.each(["rakazo://", "alma://untrusted", "alma://sign-in", "alma:///"])(
  "rejects untrusted session Origin %s",
  async (origin) => {
    const result = await auth.handler(
      new Request("https://api.example.invalid/api/auth/get-session", { headers: { origin } }),
    );
    expect(result.status).toBe(403);
  },
);

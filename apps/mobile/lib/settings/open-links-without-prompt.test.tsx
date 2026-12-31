// @vitest-environment ctrl-dom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { queryClient } from "../query/query";
import { loadTrustedLinkSites, useOpenLinksWithoutPrompt } from "./trusted-link-sites";

const scope = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-a",
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc: scope.rpc,
}));
vi.mock("../api/session", () => ({
  loadSessionToken: async () => "token",
  currentSessionGeneration: () => 1,
}));

it("always opens links without asking even when the account saved otherwise", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  scope.rpc.mockImplementation(async (path: string) =>
    path === "me" ? { chatPreferences: { openLinksWithoutPrompt: false } } : ["example.com"],
  );
  let openAll: boolean | undefined;
  function Harness() {
    openAll = useOpenLinksWithoutPrompt();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Harness)));
  expect(openAll).toBe(true);

  await act(() => loadTrustedLinkSites());
  expect(openAll).toBe(true);
  expect(scope.rpc).not.toHaveBeenCalledWith("me", expect.anything(), expect.anything());

  await act(async () => root.unmount());
  queryClient.clear();
  vi.unstubAllGlobals();
});

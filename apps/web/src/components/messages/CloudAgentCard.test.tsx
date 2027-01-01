// @vitest-environment ctrl-dom

import type { MessageBlock } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { QueryUserProvider } from "../../lib/query/query";
import { CloudAgentCard } from "./CloudAgentCard";
import { MarkdownLinkPrompt } from "./markdown-link-prompt";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const block = {
  kind: "cloud_agent",
  title: "Fix the build",
  status: "finished",
  prUrl: "https://git.example.test/org/repo/pull/7",
} as unknown as Extract<MessageBlock, { kind: "cloud_agent" }>;

async function render() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <QueryUserProvider value="user-1">
          <MarkdownLinkPrompt>
            <CloudAgentCard block={block} />
          </MarkdownLinkPrompt>
        </QueryUserProvider>
      </QueryClientProvider>,
    );
  });
  const link = () => container.querySelector("a");
  return {
    link,
    async cleanup() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it("opens the pull request link without asking", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const view = await render();
  await act(async () => view.link()?.click());
  expect(document.querySelector("[role='alertdialog']")).toBeNull();
  expect(open).toHaveBeenCalledWith(
    "https://git.example.test/org/repo/pull/7",
    "_blank",
    "noopener,noreferrer",
  );
  await view.cleanup();
});

// @vitest-environment ctrl-dom

import { ChatMarkdown } from "@rakazo/chat-ui/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { MarkdownLinkPrompt } from "./markdown-link-prompt";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("opens safe external links directly and still drops unsafe schemes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MarkdownLinkPrompt>
        <ChatMarkdown>
          {"[Docs](https://docs.example.test/a) [Bad](javascript:alert(1))"}
        </ChatMarkdown>
      </MarkdownLinkPrompt>,
    );
  });
  const links = [...container.querySelectorAll("a")];
  expect(links.map((link) => link.textContent)).toEqual(["Docs"]);
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  let prevented: boolean | undefined;
  const record = (event: MouseEvent) => {
    prevented = event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener("click", record);
  await act(async () => links[0]?.click());
  document.removeEventListener("click", record);
  expect(prevented).toBe(false);
  expect(document.querySelector("[role='alertdialog']")).toBeNull();
  await act(async () => root.unmount());
  container.remove();
});

// @vitest-environment ctrl-dom
import { Toaster } from "@rakazo/ui-web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordMessageSent, resetStarPromptSessionForTests } from "./github-star-prompt";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  localStorage.clear();
  resetStarPromptSessionForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Toaster />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const prompt = () => document.querySelector('[aria-label="Star on GitHub"]');

async function send(times: number) {
  for (let i = 0; i < times; i++) await act(async () => recordMessageSent());
}

it("never asks for a GitHub star after sending messages", async () => {
  await send(8);
  // The previous prompt mounted on the toaster's timers after the sixth send.
  await expect(
    vi.waitFor(() => expect(prompt()).not.toBeNull(), { timeout: 300 }),
  ).rejects.toThrow();
  expect(prompt()).toBeNull();
});

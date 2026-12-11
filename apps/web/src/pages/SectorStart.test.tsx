// @vitest-environment jsdom

import { ORPCError } from "@orpc/client";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SectorStartPage } from "./SectorStart";

const sector = vi.hoisted(() => vi.fn());

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ i18n: { locale: "en" } }),
}));
vi.mock("@rakazo/ui-web", () => ({
  Button: ({ variant: _variant, ...props }: ComponentProps<"button"> & { variant?: string }) => (
    <button {...props} />
  ),
  Input: (props: ComponentProps<"input">) => <input {...props} />,
}));
vi.mock("../lib/query/rpc", () => ({
  rpc: { onboarding: { sector } },
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function render() {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/onboarding/sector"]}>
        <Routes>
          <Route path="/onboarding/sector" element={<SectorStartPage />} />
          <Route path="/app" element={<p>App</p>} />
          <Route path="/onboarding" element={<p>Onboarding</p>} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

it("opens the app when the person cannot answer for this organization", async () => {
  sector.mockRejectedValue(
    new ORPCError("FORBIDDEN", { message: "Only an owner can choose this" }),
  );
  await render();
  const personal = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Personal use",
  );
  await act(async () => {
    personal?.click();
  });
  expect(host.textContent).toContain("App");
  expect(host.textContent).not.toContain("Could not save");
});

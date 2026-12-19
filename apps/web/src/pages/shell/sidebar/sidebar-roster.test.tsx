// @vitest-environment jsdom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatMenuState } from "../chat/chat-context-menu";
import { SidebarRoster } from "./sidebar-roster";
import { sidebarGroupsForSpaces } from "./space-sidebar";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function chat(id: string, name: string, kind: "standard" | "support") {
  return {
    id,
    name,
    title: "",
    kind,
    pinned: true,
    sectionId: null,
    spaceId: "space-1",
    color: "#8B5CF6",
    notifyOnFinish: true,
    parentBotId: null,
    runErrorId: null,
    status: "idle",
    unread: false,
    preview: "",
    updatedAt: "2026-12-02T12:00:00.000Z",
    conversationMode: "shared" as const,
  };
}

const chatMenu: ChatMenuState = {
  menu: null,
  setMenu: () => undefined,
  content: null,
  has: () => false,
};

it("draws the support tile smaller than the other pinned tiles", () => {
  const sidebarGroups = sidebarGroupsForSpaces(
    [
      {
        id: "space-1",
        name: "Personal",
        bots: [chat("support", "Support", "support"), chat("marketing", "Marketing", "standard")],
        groups: [],
        botSections: [],
      },
    ],
    "",
  );
  act(() => {
    root.render(
      <SidebarRoster
        inbox={{
          options: [],
          selected: undefined,
          labels: new Map(),
          spaces: [],
        }}
        setFilter={() => undefined}
        sidebarGroups={sidebarGroups}
        collapsedSidebarSections={new Set()}
        bootstrapMe={{ spaceId: "space-1" }}
        botSections={[]}
        spaces={[]}
        rosterDropKey={null}
        setRosterDropKey={() => undefined}
        rosterDropAction={() => null}
        applyRosterDrop={() => undefined}
        openSpaceChat={() => undefined}
        openSpaceSettings={() => undefined}
        setRenameSectionTarget={() => undefined}
        setDeleteSectionTarget={() => undefined}
        toggleSidebarSection={() => undefined}
        inGroup={false}
        active={undefined}
        activeGroup={undefined}
        botsSidebarDensity="comfortable"
        dismissedRunErrorIds={new Set()}
        displayedRunError={null}
        draggedBotId={null}
        setDraggedBotId={() => undefined}
        chatMenu={chatMenu}
        reorderRosterBot={() => undefined}
        activeSnapshot={null}
      />,
    );
  });

  const support = container.querySelector('[data-bot-avatar="support"]');
  expect(support?.getAttribute("style")).toContain("width: 36px");
  expect(support?.getAttribute("style")).toContain("height: 36px");
  const supportLabel = [...container.querySelectorAll("span")].find(
    (node) => node.textContent === "Support",
  );
  expect(supportLabel?.className).toContain("text-caption");
  expect(supportLabel?.className).not.toContain("text-body-sm");

  const marketing = container.querySelector(".rakazo-organic-avatar");
  expect(marketing?.getAttribute("style")).toContain("width: 56px");
  expect(marketing?.getAttribute("style")).toContain("height: 56px");
  expect(marketing?.getAttribute("data-bot-avatar")).toBeNull();
  const marketingLabel = [...container.querySelectorAll("span")].find(
    (node) => node.textContent === "Marketing",
  );
  expect(marketingLabel?.className).toContain("text-body-sm");

  const supportTile = support?.closest("button");
  expect(supportTile?.className).toContain("justify-center");
  expect(supportTile?.parentElement?.className).toContain("flex");
  expect(marketing?.closest("button")?.className).not.toContain("justify-center");
});

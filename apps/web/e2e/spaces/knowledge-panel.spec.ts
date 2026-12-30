import { expect, test } from "@playwright/test";
import type { MemoryDocument } from "@rakazo/contracts";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  createNamedBot,
  openBotSettings,
  openUserSettings,
  rpc,
  signup,
} from "../helpers/helpers";

test("memory and skills are readable and editable in the app", async ({ page }, testInfo) => {
  const stamp = Date.now();
  const userName = `Knowledge ${stamp}`;
  await signup(page, `knowledge-${stamp}@rakazo.test`, "password12", userName);
  await completeOnboarding(page);
  await page.goto("/app");
  await page.waitForURL(/\/app\/[^/]+$/);
  // A run moves the ended entry into ARCHIVE.md, a second shared document the user can
  // delete later in this test. Saving shared memory from chat writes directly, without an
  // approval card.
  const retiredPath = "ARCHIVE.md";
  const retiredContent = `Retired project ${stamp} (saved 2020-01-01, ends 2020-01-02)`;
  const sharedIndex = (await rpc<MemoryDocument[]>(page, "memory/list", { scope: "user" })).find(
    (doc) => doc.path === "MEMORY.md",
  )!;
  await rpc(page, "memory/update", {
    documentId: sharedIndex.id,
    content: `# Memory\n\n${retiredContent}\n`,
  });
  const savedFact = `Printing jobs go to Clyde ${stamp}`;
  const setupComposer = page.getByRole("combobox", { name: "Message Chief" });
  await setupComposer.fill(`save shared memory with: ${savedFact}`);
  await setupComposer.press("Enter");
  await expect
    .poll(
      async () => {
        const docs = await rpc<MemoryDocument[]>(page, "memory/list", { scope: "user" });
        return docs.map((doc) => [doc.path, doc.content.includes(savedFact)]).sort();
      },
      { timeout: 30_000 },
    )
    .toEqual([
      ["ARCHIVE.md", false],
      ["MEMORY.md", true],
    ]);
  expect(
    (await rpc<MemoryDocument[]>(page, "memory/list", { scope: "user" })).find(
      (doc) => doc.path === retiredPath,
    )?.content,
  ).toBe(`${retiredContent}\n`);
  await expect(page.getByRole("button", { name: "Allow once", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Deny", exact: true })).toHaveCount(0);

  // Standard clients hide Settings → Memory. Shared documents stay reachable over RPC.
  const settingsOverlay = await openUserSettings(page, "memory");
  await expect(settingsOverlay).toHaveAttribute("data-settings-section", "general");
  await expect(settingsOverlay.getByTestId("space-memory-documents")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "83-space-memory-hidden");
  await page.getByRole("button", { name: "Close user settings" }).click();
  await expect(page.getByTestId("user-settings")).toHaveCount(0);

  const seededDocs = await rpc<MemoryDocument[]>(page, "memory/list", {
    botId: activeBotId(page),
    scope: "bot",
  });
  await rpc(page, "memory/update", {
    documentId: seededDocs[0]!.id,
    content: "# Chief\n\nA remembered preference.\n",
  });
  await openBotSettings(page);
  const settings = page.getByTestId("bot-settings");
  await expect(settings.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  const botMemory = settings.getByTestId("bot-knowledge-memory");
  const botMemoryRow = botMemory.getByRole("button", { name: /Main memory/ });
  await expect(botMemoryRow).toBeVisible();
  await botMemoryRow.click();
  const botDocEditor = botMemory.locator("textarea");
  await expect(botDocEditor).toHaveValue(/# Chief/);
  const botMarker = `Bot memory e2e ${stamp}`;
  await botDocEditor.fill(`# Chief\n\n${botMarker}\n`);
  await botMemory.getByRole("button", { name: "Save", exact: true }).scrollIntoViewIfNeeded();
  await captureScreenshot(page, testInfo, "80-knowledge-bot-memory");
  const botMemorySaved = page.waitForResponse(
    (response) => response.url().includes("/rpc/memory/update") && response.ok(),
  );
  await botMemory.getByRole("button", { name: "Save", exact: true }).click();
  await botMemorySaved;
  expect(
    await rpc<MemoryDocument[]>(page, "memory/list", {
      botId: activeBotId(page),
      scope: "bot",
    }),
  ).toContainEqual(expect.objectContaining({ content: `# Chief\n\n${botMarker}\n`, revision: 3 }));
  await botMemoryRow.click();
  await expect(botDocEditor).toHaveValue(new RegExp(botMarker));
  await botMemory.getByRole("button", { name: "Cancel", exact: true }).click();

  // Skills stay hidden on standard clients.
  await expect(settings.getByTestId("bot-knowledge-skills")).toHaveCount(0);
  await page.getByTestId("user-menu-trigger").click();
  await expect(page.getByRole("button", { name: "Skills", exact: true })).toHaveCount(0);
  await captureScreenshot(page, testInfo, "81-skills-hidden");
});

test("a new bot hides its untouched memory index", async ({ page }, testInfo) => {
  await signup(page, `empty-memory-${Date.now()}@example.test`, "password12", "Sample");
  await completeOnboarding(page);
  const botId = await createNamedBot(page, "Researcher");
  const docs = await rpc<MemoryDocument[]>(page, "memory/list", { botId, scope: "bot" });
  expect(docs).toEqual([
    expect.objectContaining({ path: "MEMORY.md", content: "# Researcher\n\n" }),
  ]);
  const memoryLoaded = page.waitForResponse(
    (response) => response.url().includes("/rpc/memory/list") && response.ok(),
  );
  await openBotSettings(page);
  await memoryLoaded;
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const settings = page.getByTestId("bot-settings");
  await expect(settings.getByRole("button", { name: "Edit name" })).toHaveText("Researcher");
  await expect(settings.getByTestId("bot-knowledge-memory")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "bot-settings-empty-memory");
});

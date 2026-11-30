import type { ArtifactStore, NotificationProvider } from "@rakazo/adapter-kit";
import type { GoogleWorkspaceConnector } from "@rakazo/adapters";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import type { Hono } from "hono";
import { googleDrivePickerRoutes } from "./google-drive-picker.js";
import { helpIndexHtml, helpIndexMarkdown, readHelpDoc } from "./help-docs.js";
import { mountSupportWebhook } from "./support-chatwoot-webhook.js";

/** Docs, the Drive file chooser, and the support inbox webhook. */
export function mountAlmaHttp(
  app: Hono,
  deps: {
    google?: GoogleWorkspaceConnector;
    prisma: PrismaClient;
    events: ThreadEvents;
    artifacts: ArtifactStore;
    notifications?: NotificationProvider;
  },
) {
  app.get("/docs", (c) =>
    c.body(helpIndexHtml(), 200, { "content-type": "text/html; charset=utf-8" }),
  );
  app.get("/docs.md", (c) => c.text(helpIndexMarkdown()));
  app.get("/docs/:file", (c) => {
    const file = c.req.param("file");
    if (!file.endsWith(".md")) return c.notFound();
    const page = readHelpDoc(file.slice(0, -3));
    if (!page) return c.notFound();
    return c.text(page.markdown);
  });
  if (deps.google) app.route("/", googleDrivePickerRoutes(deps.google));
  mountSupportWebhook(app, deps);
}

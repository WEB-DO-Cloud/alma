import type { AdapterContext, SecretStore } from "@rakazo/adapter-kit";
import { phoneCallSettings, uploadSizeFromEnv } from "@rakazo/core";
import { resolveEncryptionKey } from "@rakazo/core/node/secrets-guard";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { EmailImapConnector } from "../../email-imap-connector.js";
import { deploymentGoogleClientId } from "../../google-oauth.js";
import { readGooglePickerEnv, readGoogleScopeMode } from "../../google-scope-mode.js";
import { GoogleWorkspaceConnector } from "../../google-workspace.js";
import { mcpStdioOptionsFromEnv } from "../../mcp/mcp-connector.js";
import { parseMcpOAuthPresetClients } from "../../mcp-oauth-presets.js";
import { resolveDeploymentModel } from "../../models/deployment-model.js";
import { ComposioConnector } from "../../providers/integration/composio/composio-connector.js";
import { FakeComposioClient } from "../../providers/integration/composio/composio-fake.js";
import type { SecretCleanupDeps } from "../../secrets/secret-cleanup.js";
import { webOriginFromEnv } from "../../server/server-foundation.js";
import { workspaceSaveLimits } from "../../storage/workspace-save-policy.js";
import { deploymentLabsFromEnv } from "../labs-env.js";
import {
  createConnectorRuntime,
  omitWorkspaceFromComposioCatalog,
  runRuntimeEnvFromProcess,
} from "./run-runtime.js";

// What the worker read inline before it shared the runtime builder with the API.
function previousWorkerValues(source: NodeJS.ProcessEnv) {
  const { key, configured, provider, model } = resolveDeploymentModel(source);
  return {
    dataDir: source.DATA_DIR ?? "./data",
    encryptionKey: resolveEncryptionKey(source),
    composioApiKey: source.COMPOSIO_API_KEY,
    googleByoOauth: source.ALMA_GOOGLE_BYO_OAUTH === "true",
    composioIntegrations: source.ALMA_COMPOSIO_INTEGRATIONS === "true",
    emailImapConnector: source.ALMA_EMAIL_IMAP_CONNECTOR === "true",
    googleOAuthClientId: deploymentGoogleClientId(source.ALMA_GOOGLE_OAUTH_CLIENT_ID) ?? undefined,
    googleScopeMode: readGoogleScopeMode(source),
    googlePicker: readGooglePickerEnv(source),
    cursorApiKey: source.CURSOR_API_KEY,
    deploymentModelKey: key,
    deploymentModelConfigured: configured,
    // The API's ambient team-chat judge settings, which the worker's jobs now use too.
    defaultProvider: provider,
    defaultModel: model,
    teamChatJudgeProvider: source.TEAM_CHAT_JUDGE_PROVIDER?.trim() || undefined,
    teamChatJudgeModel: source.TEAM_CHAT_JUDGE_MODEL?.trim() || undefined,
    mcpStdioEnabled: source.MCP_STDIO_ENABLED === "true",
    mcpStdioAllowedCommands: (source.MCP_STDIO_ALLOWED_COMMANDS ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
    mcpStdio: mcpStdioOptionsFromEnv(source),
    mcpAllowPrivateEndpoint: source.MCP_ALLOW_PRIVATE_ENDPOINT === "true",
    mcpOAuthPresets: parseMcpOAuthPresetClients(source.MCP_OAUTH_PRESET_CLIENTS),
    mcpOAuthDefaultClients: {},
    pipedreamClientId: source.PIPEDREAM_CLIENT_ID,
    pipedreamClientSecret: source.PIPEDREAM_CLIENT_SECRET,
    pipedreamProjectId: source.PIPEDREAM_PROJECT_ID,
    pipedreamEnvironment: source.PIPEDREAM_ENVIRONMENT,
    deploymentLabs: deploymentLabsFromEnv(source),
    ...phoneCallSettings(source),
    maxUploadSizeBytes: uploadSizeFromEnv(source),
    workspaceSaveLimits: workspaceSaveLimits(source),
    inboundEmailDomain: source.INBOUND_EMAIL_DOMAIN?.trim().toLowerCase() || undefined,
    webOrigin: webOriginFromEnv(source),
  };
}

describe("runRuntimeEnvFromProcess", () => {
  it.each<NodeJS.ProcessEnv>([
    { NODE_ENV: "test" },
    {
      NODE_ENV: "test",
      DATA_DIR: "/var/rakazo",
      ENCRYPTION_KEY: "offline-encryption-key-at-least-32-chars",
      COMPOSIO_API_KEY: " composio-key ",
      CURSOR_API_KEY: " cursor-key ",
      PI_DEFAULT_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "openrouter-key",
      MCP_STDIO_ENABLED: "true",
      MCP_STDIO_ALLOWED_COMMANDS: " npx, uvx ,,",
      MCP_STDIO_IDLE_MS: "1000",
      MCP_ALLOW_PRIVATE_ENDPOINT: "true",
      PIPEDREAM_CLIENT_ID: " client ",
      PIPEDREAM_CLIENT_SECRET: "secret",
      PIPEDREAM_PROJECT_ID: "project",
      PIPEDREAM_ENVIRONMENT: "production",
      TICKET_BOARD_ENABLED: "true",
      PHONE_CALLS_ENABLED: "true",
      PHONE_CALL_RING_SECONDS: "30",
      MAX_UPLOAD_SIZE_MB: "20",
      WORKSPACE_SAVE_MAX_GB: "20",
      INBOUND_EMAIL_DOMAIN: " Bots.Example.Test ",
      TEAM_CHAT_JUDGE_PROVIDER: " openrouter ",
      TEAM_CHAT_JUDGE_MODEL: "small-model",
    },
    { NODE_ENV: "test", INBOUND_EMAIL_DOMAIN: "  ", PIPEDREAM_ENVIRONMENT: "staging" },
    { NODE_ENV: "test", ALMA_GOOGLE_BYO_OAUTH: "yes" },
    { NODE_ENV: "test", ALMA_GOOGLE_BYO_OAUTH: "true" },
    { NODE_ENV: "test", ALMA_COMPOSIO_INTEGRATIONS: "yes" },
    { NODE_ENV: "test", ALMA_COMPOSIO_INTEGRATIONS: "true" },
  ])("reads the values the worker read before (%#)", (source) => {
    const { maxAttachmentsPerMessage: _, ...env } = runRuntimeEnvFromProcess(source);
    expect(env).toEqual(previousWorkerValues(source));
  });

  it("reads the configured attachment count for the worker", () => {
    expect(
      runRuntimeEnvFromProcess({ NODE_ENV: "test", MAX_ATTACHMENTS_PER_MESSAGE: "7" })
        .maxAttachmentsPerMessage,
    ).toBe(7);
  });

  it("reads the default MCP OAuth clients and rejects a malformed value", () => {
    const env = (MCP_OAUTH_DEFAULT_CLIENTS?: string) =>
      runRuntimeEnvFromProcess({ NODE_ENV: "test", MCP_OAUTH_DEFAULT_CLIENTS });
    expect(
      env(
        '{"https://issuer.example":{"client_id":"fake-client","servers":["https://mcp.example.test"]}}',
      ).mcpOAuthDefaultClients,
    ).toEqual({
      "https://issuer.example/": {
        client_id: "fake-client",
        servers: ["https://mcp.example.test"],
      },
    });
    expect(() => env("{oops")).toThrow("MCP_OAUTH_DEFAULT_CLIENTS");
  });

  it("reads the computer save limit and rejects a bad one", () => {
    const env = (WORKSPACE_SAVE_MAX_GB?: string) =>
      runRuntimeEnvFromProcess({ NODE_ENV: "test", WORKSPACE_SAVE_MAX_GB });
    expect(env("20").workspaceSaveLimits.maxBytes).toBe(20 * 1024 ** 3);
    expect(env().workspaceSaveLimits.maxBytes).toBe(5 * 1024 ** 3);
    expect(() => env("0")).toThrow("WORKSPACE_SAVE_MAX_GB");
  });
});

const CLIENT_ID = "100-abc.apps.googleusercontent.com";

function googleSignInEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    WEB_ORIGIN: "https://app.alma.com.do",
    ALMA_GOOGLE_OAUTH_CLIENT_ID: CLIENT_ID,
    ALMA_GOOGLE_BYO_OAUTH: "true",
    MCP_OAUTH_PRESET_CLIENTS: JSON.stringify({
      "*.googleapis.com": { clientId: CLIENT_ID, clientSecret: "preset-secret-value" },
    }),
    ...extra,
  };
}

const runtimeDeps = {
  prisma: {} as PrismaClient,
  secrets: {} as SecretStore,
  events: {} as ThreadEvents,
  jobs: {} as SecretCleanupDeps["jobs"],
};

const catalogContext: AdapterContext = {
  operationId: "op",
  traceId: "trace",
  spaceId: "space-1",
  userId: "user-1",
  signal: new AbortController().signal,
};

describe("Composio integrations flag", () => {
  it("keeps ALMA's Google connector registered until the flag is exactly true", () => {
    const off = createConnectorRuntime(runRuntimeEnvFromProcess(googleSignInEnv()), runtimeDeps);
    expect(off.google).toBeInstanceOf(GoogleWorkspaceConnector);
    expect(off.stack.connector.managed("google")?.describe().id).toBe("google");
    expect(
      omitWorkspaceFromComposioCatalog(runRuntimeEnvFromProcess(googleSignInEnv()), true),
    ).toBe(true);

    const on = createConnectorRuntime(
      runRuntimeEnvFromProcess(googleSignInEnv({ ALMA_COMPOSIO_INTEGRATIONS: "true" })),
      runtimeDeps,
    );
    expect(on.google).toBeUndefined();
    expect(on.stack.connector.managed("google")).toBeUndefined();
    expect(
      omitWorkspaceFromComposioCatalog(
        runRuntimeEnvFromProcess(googleSignInEnv({ ALMA_COMPOSIO_INTEGRATIONS: "true" })),
        true,
      ),
    ).toBe(false);
    expect(
      omitWorkspaceFromComposioCatalog(
        runRuntimeEnvFromProcess(googleSignInEnv({ ALMA_COMPOSIO_INTEGRATIONS: "yes" })),
        true,
      ),
    ).toBe(true);
  });

  it("lists Gmail, Calendar, and Drive from Composio when the flag is on", async () => {
    const on = runRuntimeEnvFromProcess(googleSignInEnv({ ALMA_COMPOSIO_INTEGRATIONS: "true" }));
    const off = runRuntimeEnvFromProcess(googleSignInEnv());
    const shown = await new ComposioConnector({
      client: new FakeComposioClient(),
      omitWorkspaceCatalog: omitWorkspaceFromComposioCatalog(on, true),
    }).catalog(catalogContext);
    const hidden = await new ComposioConnector({
      client: new FakeComposioClient(),
      omitWorkspaceCatalog: omitWorkspaceFromComposioCatalog(off, true),
    }).catalog(catalogContext);
    expect(shown.map((item) => item.slug).sort()).toEqual([
      "GITHUB",
      "GMAIL",
      "GOOGLECALENDAR",
      "GOOGLEDRIVE",
      "NOTION",
      "SLACK",
    ]);
    expect(shown.every((item) => item.connectorId === "composio")).toBe(true);
    expect(hidden.map((item) => item.slug).sort()).toEqual(["GITHUB", "NOTION", "SLACK"]);
  });
});

describe("email IMAP connector flag", () => {
  it("registers the mailbox connector only when the flag is exactly true, beside Composio", () => {
    const off = createConnectorRuntime(runRuntimeEnvFromProcess({ NODE_ENV: "test" }), runtimeDeps);
    expect(off.stack.connector.managed("email-imap")).toBeUndefined();
    const on = createConnectorRuntime(
      runRuntimeEnvFromProcess({
        NODE_ENV: "test",
        ALMA_EMAIL_IMAP_CONNECTOR: "true",
        ALMA_COMPOSIO_INTEGRATIONS: "true",
      }),
      runtimeDeps,
    );
    expect(on.stack.connector.managed("email-imap")).toBeInstanceOf(EmailImapConnector);
    expect(on.google).toBeUndefined();
  });
});

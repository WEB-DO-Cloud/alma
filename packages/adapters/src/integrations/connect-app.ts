import type {
  AdapterContext,
  ConnectorCatalogItem,
  ManagedConnectorProvider,
} from "@rakazo/adapter-kit";
import type { McpSourcePreset } from "@rakazo/contracts";
import { spaceToolKey } from "@rakazo/contracts";
import {
  appConnectCard,
  itemMatchesMailTarget,
  MCP_PRESET_CONNECTOR_ID,
  mailTargetsForQuery,
  matchAppCatalog,
  matchAppCatalogEntries,
  matchesAppConnection,
  mcpEndpointRequiresOAuthClient,
  mcpPresetCatalogItem,
  normalizeMcpEndpoint,
  presetsOutsideCatalog,
} from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  allowedCapabilityInstallWhere,
  appendEventInTransaction,
  assertToolAllowed,
  createThreadMessageInTransaction,
  organizationPolicyForSpace,
  personalOrOrganizationItemIn,
  storedMessageBlocks,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  ToolNotAllowedError,
  usableMcpServerIn,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { loadOrganizationReconnectCheck } from "./connection-context.js";
import { DEFAULT_CONNECTOR_ID } from "./connector-registry.js";

type PresetDb = Pick<PrismaClient, "capabilityInstall" | "mcpServer" | "space" | "spacePolicy">;

const RECENT_MESSAGES = 50;
const OFFERED_APPS = 12;

function unavailableAppMessage(app: string, catalog: { slug: string; name: string }[]): string {
  const ranked = [...catalog].sort((left, right) => {
    const rank = (item: { slug: string; name: string }) =>
      itemMatchesMailTarget(item, "gmail") ? 0 : itemMatchesMailTarget(item, "outlook") ? 1 : 2;
    return rank(left) - rank(right) || left.name.localeCompare(right.name);
  });
  const names: string[] = [];
  for (const item of ranked) {
    if (!names.includes(item.name)) names.push(item.name);
  }
  const shown = names.slice(0, OFFERED_APPS);
  const extra = names.length > shown.length ? ` and ${names.length - shown.length} more` : "";
  const available = shown.length
    ? ` Apps you can connect with connect_app: ${shown.join(", ")}${extra}.`
    : " This server has no app catalog, so there is no connection card to show.";
  return `No app matching "${app}" is in the catalog.${available} Offer those in the chat. Do not tell the user to open settings, admin, or billing.`;
}

function presetKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function installPresetId(config: unknown): string | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const preset = (config as { preset?: unknown }).preset;
  return typeof preset === "string" && preset.trim() ? preset.trim().toLowerCase() : null;
}

/**
 * Built-in MCP presets as catalog entries, marked connected when the user (or their organization)
 * already has a matching install or MCP server with a saved credential (any saved one for a preset
 * that needs no credential). Fixed-URL presets match by endpoint; editable-URL presets match by
 * default endpoint, saved preset id, or server name/slug.
 */
export async function mcpPresetCatalogItems(
  prisma: PresetDb,
  scope: { spaceId: string; userId: string },
  presets: readonly McpSourcePreset[],
): Promise<ConnectorCatalogItem[]> {
  if (presets.length === 0) return [];
  const [installsAllowed, serversAllowed, policy] = await Promise.all([
    allowedCapabilityInstallWhere(prisma, scope.spaceId),
    usableMcpServerIn(prisma, scope),
    organizationPolicyForSpace(prisma, scope.spaceId),
  ]);
  const [installs, servers] = await Promise.all([
    prisma.capabilityInstall.findMany({
      where: { ...personalOrOrganizationItemIn(scope), kind: "mcp", AND: [installsAllowed] },
      select: { source: true, secretId: true, config: true },
    }),
    prisma.mcpServer.findMany({
      where: { ...serversAllowed, endpoint: { not: null } },
      select: { endpoint: true, secretId: true, name: true, slug: true },
    }),
  ]);
  const saved = [
    ...installs.map((row) => ({
      url: normalizeMcpEndpoint(row.source),
      secretId: row.secretId,
      presetId: installPresetId(row.config),
      nameKey: null as string | null,
      slugKey: null as string | null,
    })),
    ...servers.map((row) => ({
      url: normalizeMcpEndpoint(row.endpoint),
      secretId: row.secretId,
      presetId: null as string | null,
      nameKey: row.name ? presetKey(row.name) : null,
      slugKey: row.slug ? presetKey(row.slug) : null,
    })),
  ];
  const eligibleRows = (noAuth: boolean) =>
    noAuth ? saved : saved.filter((row) => Boolean(row.secretId));
  return presets.flatMap((preset) => {
    const rows = eligibleRows(Boolean(preset.noAuth));
    const fixedUrl = normalizeMcpEndpoint(preset.url);
    let connected: boolean;
    if (fixedUrl !== null) {
      connected = rows.some((row) => row.url === fixedUrl);
    } else {
      const defaultUrl = normalizeMcpEndpoint(preset.defaultUrl);
      const id = preset.id.toLowerCase();
      const idKey = presetKey(preset.id);
      const nameKey = presetKey(preset.name);
      connected = rows.some(
        (row) =>
          (defaultUrl !== null && row.url === defaultUrl) ||
          row.presetId === id ||
          row.nameKey === nameKey ||
          row.slugKey === idKey,
      );
    }
    return connected || policy.allowPersonalMcp ? [mcpPresetCatalogItem(preset, connected)] : [];
  });
}

/** Append preset entries not already offered by a managed connector catalog. */
export function appendPresetsOutsideCatalog(
  managed: readonly ConnectorCatalogItem[],
  presets: readonly ConnectorCatalogItem[],
): ConnectorCatalogItem[] {
  if (presets.length === 0) return [...managed];
  return [
    ...managed,
    ...presetsOutsideCatalog(
      presets.map((entry) => ({ ...entry, id: entry.slug })),
      managed,
    ),
  ];
}

export async function isMcpPresetConnected(
  prisma: PresetDb,
  scope: { spaceId: string; userId: string },
  preset: McpSourcePreset,
): Promise<boolean> {
  const items = await mcpPresetCatalogItems(prisma, scope, [preset]);
  return items[0]?.connected === true;
}

/** Catalog data is the only source of card content; serialize dedupe with the message write. */
export async function connectApp(
  deps: {
    prisma: PrismaClient;
    events: ThreadEvents;
    hasDefaultMcpOAuthClient?: (endpoint: string) => Promise<boolean>;
  },
  providers: ManagedConnectorProvider[],
  context: AdapterContext,
  target: { id: string; spaceId: string; threadId: string; botId: string },
  app: unknown,
  effectId: string,
  presets: readonly McpSourcePreset[] = [],
) {
  if (typeof app !== "string" || !app.trim() || app.length > 100) {
    return { error: "Provide an app name or slug of at most 100 characters." };
  }
  const managedCatalog = (
    await Promise.all(
      providers.map(async (provider) => {
        try {
          const query = await provider.catalog(context, app.trim());
          const own = query.filter((entry) => entry.connectorId === provider.describe().id);
          const targets = mailTargetsForQuery(app.trim());
          const found = matchAppCatalogEntries(own, app.trim());
          // A provider's text search may not recognize a featured alias such as gcal,
          // and a mail phrase can name more than the first hit.
          const complete = found.length > 0 && (!targets || found.length >= targets.length);
          const entries = complete ? own : await provider.catalog(context);
          return entries
            .filter((entry) => entry.connectorId === provider.describe().id)
            .map((entry) => {
              const shared = context.connectedConnections?.some(
                (connection) =>
                  connection.organizationId &&
                  connection.connectorId === entry.connectorId &&
                  connection.externalId.toLowerCase() === entry.slug.toLowerCase(),
              );
              return shared ? { ...entry, connected: true } : entry;
            });
        } catch {
          return [];
        }
      }),
    )
  ).flat();
  const presetCatalog = presets.length
    ? await mcpPresetCatalogItems(deps.prisma, context, presets)
    : [];
  const catalog = appendPresetsOutsideCatalog(managedCatalog, presetCatalog);
  const query = app.trim();
  const mailTargets = mailTargetsForQuery(query);
  const mailEntries =
    mailTargets && mailTargets.length > 1
      ? catalog.filter(
          (item) =>
            !item.connected && mailTargets.some((target) => itemMatchesMailTarget(item, target)),
        )
      : [];
  // An app connected through any provider counts, even if another provider lists it first.
  const entry =
    mailEntries.length > 0
      ? undefined
      : (matchAppCatalog(
          catalog.filter((item) => item.connected),
          app,
        ) ?? matchAppCatalog(catalog, app));
  if (!entry && mailEntries.length === 0) return { error: unavailableAppMessage(query, catalog) };
  try {
    await assertToolAllowed(
      deps.prisma,
      context,
      (entry ? [entry.slug] : mailEntries.map((item) => item.slug)).map((slug) =>
        spaceToolKey("app", slug),
      ),
    );
  } catch (error) {
    if (error instanceof ToolNotAllowedError) return { error: error.message };
    throw error;
  }
  const preset =
    entry?.connectorId === MCP_PRESET_CONNECTOR_ID
      ? presets.find((candidate) => candidate.id.toLowerCase() === entry.slug.toLowerCase())
      : undefined;
  const oauthEndpoint = preset?.signIn && !preset.deviceFlow ? preset.url : undefined;
  let reconnect = false;
  let blocks: ReturnType<typeof appConnectCard>[];
  let parent:
    | {
        id: string;
        endpoint: string | null;
        spaceId: string | null;
        installId: string | null;
        secretId: string | null;
      }
    | undefined;
  if (!entry) {
    blocks = mailEntries.map((item) => appConnectCard({ ...item, connected: false }));
  } else {
    const provider = providers.find((provider) => provider.describe().id === entry.connectorId);
    const matching = context.connectedConnections?.filter(
      (row) =>
        row.connectorId === entry.connectorId &&
        row.externalId.toLowerCase() === entry.slug.toLowerCase(),
    );
    const sharedAccounts = matching?.filter((row) => row.organizationId) ?? [];
    const shared = sharedAccounts[0];
    const orgOnly = shared && !matching?.some((row) => !row.organizationId);
    const checkShared =
      orgOnly && provider
        ? await bestEffort(
            "check organization app sign-in",
            loadOrganizationReconnectCheck(provider, {
              ...context,
              organizationId: shared.organizationId,
            }),
          )
        : undefined;
    reconnect = Boolean(
      orgOnly
        ? checkShared &&
            sharedAccounts.every((row) =>
              checkShared({ provider: entry.slug, providerRef: row.providerRef ?? null }),
            )
        : entry.connected && ((await provider?.needsReconnect?.(context, entry.slug)) ?? false),
    );
    if (entry.connected && !reconnect && (orgOnly || (!provider && !oauthEndpoint)))
      return { status: "connected", accessVerified: false };

    // A saved OAuth client alone can mark a preset connected, even before sign-in succeeds.
    parent = oauthEndpoint
      ? (
          await deps.prisma.mcpServer.findMany({
            where: {
              ...personalOrOrganizationItemIn(context),
              userId: context.userId,
              organizationId: null,
              enabled: true,
              accountOfId: null,
              endpoint: { not: null },
              transport: { not: "stdio" },
            },
            select: { id: true, endpoint: true, spaceId: true, installId: true, secretId: true },
            orderBy: { createdAt: "asc" },
          })
        ).find(
          (server) => normalizeMcpEndpoint(server.endpoint) === normalizeMcpEndpoint(oauthEndpoint),
        )
      : undefined;
    blocks = [
      {
        ...appConnectCard({ ...entry, connected: false }),
        ...(oauthEndpoint ? { requestedByUserId: context.userId } : {}),
        ...(orgOnly && reconnect ? { organizationConnectionId: shared.id } : {}),
        ...(parent
          ? parent.spaceId === context.spaceId && !parent.installId
            ? { accountParentId: parent.id }
            : { accountServerId: parent.id }
          : {}),
      },
    ];
  }
  const committed = await deps.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR UPDATE`;
    const nonce = `connect-app:${effectId}`;
    const replayed = await tx.message.findFirst({
      where: { threadId: target.threadId, clientNonce: nonce },
      select: { id: true, blocks: true },
    });
    // A later request needs a card tied to its own run, even when the app is the same.
    const recent = replayed
      ? [replayed]
      : await tx.message.findMany({
          where: {
            threadId: target.threadId,
            runId: target.id,
            clientNonce: { startsWith: "connect-app:" },
          },
          select: { id: true, blocks: true },
          orderBy: { createdAt: "desc" },
          take: RECENT_MESSAGES,
        });
    for (const message of recent) {
      for (const candidate of storedMessageBlocks(message)) {
        if (entry) {
          if (
            matchesAppConnection(candidate, entry.connectorId, entry.slug, DEFAULT_CONNECTOR_ID) &&
            candidate.organizationConnectionId === blocks[0]?.organizationConnectionId
          )
            return candidate.status;
        } else if (
          candidate.kind === "app_connect" &&
          candidate.status === "pending" &&
          mailEntries.some((item) =>
            matchesAppConnection(candidate, item.connectorId, item.slug, DEFAULT_CONNECTOR_ID),
          )
        ) {
          return "pending";
        }
      }
    }
    if (replayed) return "pending" as const;
    const message = await createThreadMessageInTransaction(tx, {
      threadId: target.threadId,
      botId: target.botId,
      runId: target.id,
      role: "bot",
      blocks,
      clientNonce: nonce,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: target.spaceId,
      threadId: target.threadId,
      botId: target.botId,
      runId: target.id,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks },
    });
    return event;
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (committed === "connected") return { status: "connected", accessVerified: false };
  if (committed !== "pending")
    await deps.events.notify(
      target.threadId,
      committed.seq,
      committed.firstResponse ? target.id : undefined,
    );
  const shown =
    committed !== "pending" ? "Connection card shown." : "Connection card already shown.";
  if (reconnect) {
    return {
      status: "pending",
      message: `${shown} The saved connection gives this app no tools, so the user must reconnect it. Wait for them to do so.`,
    };
  }
  // A saved secret may already contain a client. Let sign-in discover whether setup is needed.
  const presetUrl = parent?.secretId ? undefined : preset?.url;
  const hasDefaultClient =
    presetUrl && mcpEndpointRequiresOAuthClient(presetUrl) && deps.hasDefaultMcpOAuthClient
      ? ((await bestEffort(
          "check default MCP OAuth client",
          deps.hasDefaultMcpOAuthClient(presetUrl),
        )) ?? false)
      : false;
  const needsOAuthClient =
    Boolean(presetUrl && mcpEndpointRequiresOAuthClient(presetUrl)) && !hasDefaultClient;
  if (needsOAuthClient) {
    const hasComposio = presets.some((candidate) => candidate.id === "composio");
    return {
      status: "pending",
      message: hasComposio
        ? `${shown} Connecting directly requires an OAuth client ID and secret (clicking Connect on the card opens an inline setup form with the redirect URI and setup links). Alternatively, the user can connect Composio for 1-click sign-in without creating an OAuth app — mention both options and wait for them.`
        : `${shown} Connecting requires an OAuth client ID and secret (clicking Connect on the card opens an inline setup form with the redirect URI and setup links). Wait for the user to finish setup.`,
    };
  }
  return {
    status: "pending",
    message: `${shown} Wait for the user to connect the app.`,
  };
}

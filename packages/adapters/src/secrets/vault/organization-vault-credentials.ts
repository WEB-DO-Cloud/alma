import { randomBytes } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { BotSecretDestination, OrganizationVaultCredentialPut } from "@rakazo/contracts";
import {
  BotSecretAuth,
  commandVariableName,
  commandVariableProblem,
  VAULT_ITEM_LIMIT,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import {
  canonicalSecretValue,
  credentialHeader,
  isCommandCredential,
  normalizeSecretDestination,
  percentEncoded,
} from "../bot-secret-destination.js";
import type { BotSecretScope, VaultItemUse } from "./vault-access.js";
import { VaultFullError, VaultItemRefusedError, vaultFields } from "./vault-access.js";
import { sealVaultValue } from "./vault-values.js";

const SHARED_AUTH = new Set(["bearer", "header", "basic", "command"]);

type OrganizationVaultCredentialRow = {
  id: string;
  organizationId: string;
  name: string;
  title: string;
  note: string;
  origin: string;
  auth: unknown;
  ciphertext: string;
  policy: string;
  grants: { botId: string }[];
};

type OrganizationVaultCredentialMetadata = {
  id: string;
  name: string;
  title: string;
  note: string;
  origin: string;
  auth: Extract<BotSecretDestination["auth"], { type: "bearer" | "header" | "basic" | "command" }>;
  policy: "allow" | "off";
  allBots: boolean;
  botIds: string[];
};

class OrganizationVaultCredentialNotFoundError extends ClientError {
  constructor() {
    super("NOT_FOUND", "Shared credential not found");
  }
}

function metadataOf(row: OrganizationVaultCredentialRow): OrganizationVaultCredentialMetadata {
  const auth = BotSecretAuth.parse(row.auth);
  if (!SHARED_AUTH.has(auth.type))
    throw new VaultItemRefusedError("Shared credential cannot be read");
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    note: row.note,
    origin: row.origin,
    auth: auth as OrganizationVaultCredentialMetadata["auth"],
    policy: row.policy === "off" ? "off" : "allow",
    allBots: row.grants.length === 0,
    botIds: row.grants.map((grant) => grant.botId).sort(),
  };
}

function usableByBot(row: OrganizationVaultCredentialRow, botId: string | undefined) {
  if (row.policy === "off") return false;
  if (!botId || row.grants.length === 0) return true;
  return row.grants.some((grant) => grant.botId === botId);
}

async function organizationIdOf(prisma: PrismaClient, spaceId: string) {
  const space = await prisma.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  return space?.organizationId ?? null;
}

const credentialSelect = {
  id: true,
  organizationId: true,
  name: true,
  title: true,
  note: true,
  origin: true,
  auth: true,
  ciphertext: true,
  policy: true,
  grants: { select: { botId: true } },
} as const;

/** Shared API keys and command variables of the Space's organization. */
export async function listOrganizationVaultCredentials(
  prisma: PrismaClient,
  organizationId: string,
): Promise<OrganizationVaultCredentialMetadata[]> {
  return runAsSystem("list shared organization vault credentials", async () => {
    const rows = await prisma.organizationVaultCredential.findMany({
      where: { organizationId },
      select: credentialSelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    return rows.flatMap((row) => {
      try {
        return [metadataOf(row)];
      } catch {
        return [];
      }
    });
  });
}

async function loadOrganizationCredentials(
  prisma: PrismaClient,
  spaceId: string,
): Promise<OrganizationVaultCredentialRow[]> {
  const organizationId = await organizationIdOf(prisma, spaceId);
  if (!organizationId) return [];
  return runAsSystem("read shared organization vault credentials", () =>
    prisma.organizationVaultCredential.findMany({
      where: { organizationId },
      select: credentialSelect,
      orderBy: { name: "asc" },
    }),
  );
}

async function memberVaultNames(prisma: PrismaClient, scope: BotSecretScope) {
  const rows = await prisma.vaultCredential.findMany({
    where: await vaultFields(prisma, scope),
    select: { name: true, auth: true },
  });
  const names = new Set(rows.map((row) => row.name));
  const variables = new Set(
    rows.flatMap((row) => (isCommandCredential(row.auth) ? [commandVariableName(row.name)] : [])),
  );
  return { names, variables };
}

function overridden(
  row: OrganizationVaultCredentialRow,
  taken: { names: Set<string>; variables: Set<string> },
) {
  if (taken.names.has(row.name)) return true;
  return isCommandCredential(row.auth) && taken.variables.has(commandVariableName(row.name));
}

/** Shared items a bot may use, skipping names the member's own vault already holds. */
export async function usableOrganizationVaultCredentials(
  prisma: PrismaClient,
  scope: BotSecretScope,
): Promise<OrganizationVaultCredentialRow[]> {
  const [rows, taken] = await Promise.all([
    loadOrganizationCredentials(prisma, scope.spaceId),
    memberVaultNames(prisma, scope),
  ]);
  return rows.filter((row) => !overridden(row, taken) && usableByBot(row, scope.botId));
}

/** Every shared item, including blocked ones, for redaction. Member names still win. */
export async function organizationVaultCredentialsForRedaction(
  prisma: PrismaClient,
  scope: BotSecretScope,
): Promise<OrganizationVaultCredentialRow[]> {
  const [rows, taken] = await Promise.all([
    loadOrganizationCredentials(prisma, scope.spaceId),
    memberVaultNames(prisma, scope),
  ]);
  return rows.filter((row) => !overridden(row, taken));
}

export async function findOrganizationVaultCredential(
  prisma: PrismaClient,
  scope: BotSecretScope,
  name: string,
): Promise<OrganizationVaultCredentialRow | { hidden: true } | null> {
  const taken = await memberVaultNames(prisma, scope);
  if (taken.names.has(name)) return null;
  const rows = await loadOrganizationCredentials(prisma, scope.spaceId);
  const row = rows.find((entry) => entry.name === name);
  if (!row || overridden(row, taken)) return null;
  if (scope.botId && !usableByBot(row, scope.botId)) return { hidden: true };
  return row;
}

export async function findUsableOrganizationVaultCredential(
  prisma: PrismaClient,
  scope: BotSecretScope,
  name: string,
) {
  const found = await findOrganizationVaultCredential(prisma, scope, name);
  return found && !("hidden" in found) ? found : null;
}

export function organizationVaultItemUse(row: OrganizationVaultCredentialRow): VaultItemUse {
  const type = BotSecretAuth.safeParse(row.auth).data?.type ?? "bearer";
  return { id: row.id, name: row.name, spaceId: null, kind: type };
}

function canonicalSharedValue(destination: BotSecretDestination, plaintext: string) {
  if (destination.auth.type === "command") {
    if (plaintext.includes("\0") || percentEncoded(plaintext) === undefined) {
      throw new VaultItemRefusedError("Credential cannot be used with this authentication method");
    }
    return plaintext;
  }
  credentialHeader(destination, plaintext);
  return canonicalSecretValue(destination, plaintext);
}

async function validateAgents(tx: Prisma.TransactionClient, organizationId: string, ids: string[]) {
  const botIds = [...new Set(ids)];
  if (botIds.length === 0) return botIds;
  const active = await tx.bot.findMany({
    where: { id: { in: botIds }, archivedAt: null, space: { organizationId } },
    select: { id: true },
  });
  if (active.length !== botIds.length) {
    throw new ClientError("BAD_REQUEST", "Choose active agents in this organization");
  }
  return botIds;
}

async function readCredential(tx: Prisma.TransactionClient, organizationId: string, id: string) {
  const row = await tx.organizationVaultCredential.findFirst({
    where: { id, organizationId },
    select: credentialSelect,
  });
  if (!row) throw new OrganizationVaultCredentialNotFoundError();
  return metadataOf(row);
}

async function commandConflict(
  tx: Prisma.TransactionClient,
  organizationId: string,
  destination: BotSecretDestination,
  exceptId?: string,
) {
  if (destination.auth.type !== "command") return;
  const variable = commandVariableName(destination.name);
  if (commandVariableProblem(variable)) {
    throw new VaultItemRefusedError(
      "Invalid credential destination — name: not a command variable",
    );
  }
  const rows = await tx.organizationVaultCredential.findMany({
    where: { organizationId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { name: true, auth: true },
  });
  const taken = rows.find(
    (row) => isCommandCredential(row.auth) && commandVariableName(row.name) === variable,
  );
  if (taken) {
    throw new VaultItemRefusedError(
      `Invalid credential destination — name: ${taken.name} is already exported as $${variable}`,
    );
  }
}

/** Create or replace a shared API key or command variable. The value is never returned. */
export async function saveOrganizationVaultCredential(
  prisma: PrismaClient,
  tx: Prisma.TransactionClient,
  secretStore: SecretStore,
  actor: { userId: string; spaceId: string },
  organizationId: string,
  input: OrganizationVaultCredentialPut,
) {
  const destination = normalizeSecretDestination(input.destination);
  if (!SHARED_AUTH.has(destination.auth.type)) {
    throw new VaultItemRefusedError("A shared vault item is an API key or a command variable");
  }
  if (input.value === undefined && !input.credentialId) {
    throw new VaultItemRefusedError("A new item needs its value");
  }
  const plaintext =
    input.value === undefined ? undefined : canonicalSharedValue(destination, input.value);
  const existing = input.credentialId
    ? await tx.organizationVaultCredential.findFirst({
        where: { id: input.credentialId, organizationId },
        select: credentialSelect,
      })
    : await tx.organizationVaultCredential.findFirst({
        where: { organizationId, name: destination.name },
        select: credentialSelect,
      });
  if (input.credentialId && !existing) throw new OrganizationVaultCredentialNotFoundError();
  if (
    !existing &&
    (await tx.organizationVaultCredential.count({ where: { organizationId } })) >= VAULT_ITEM_LIMIT
  ) {
    throw new VaultFullError();
  }
  if (existing && existing.name !== destination.name) {
    const clash = await tx.organizationVaultCredential.findFirst({
      where: { organizationId, name: destination.name },
      select: { id: true },
    });
    if (clash) throw new VaultItemRefusedError("A credential with this name is already saved");
  }
  await commandConflict(tx, organizationId, destination, existing?.id);
  const id = existing?.id ?? randomBytes(12).toString("hex");
  const ciphertext =
    plaintext === undefined
      ? existing!.ciphertext
      : await sealVaultValue(prisma, secretStore, { id, organizationId }, plaintext, {
          operationId: id,
          traceId: id,
          userId: actor.userId,
          spaceId: actor.spaceId,
          signal: new AbortController().signal,
        });
  const data = {
    name: destination.name,
    origin: destination.origin,
    auth: destination.auth,
    ciphertext,
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
    ...(input.policy !== undefined ? { policy: input.policy } : {}),
  };
  if (existing) {
    await tx.organizationVaultCredential.update({ where: { id }, data });
  } else {
    await tx.organizationVaultCredential.create({
      data: {
        id,
        organizationId,
        title: input.title ?? "",
        note: input.note ?? "",
        policy: input.policy ?? "allow",
        ...data,
      },
    });
  }
  if (input.allBots || input.botIds) {
    const botIds = input.allBots
      ? []
      : await validateAgents(tx, organizationId, input.botIds ?? []);
    await tx.organizationVaultCredentialGrant.deleteMany({ where: { credentialId: id } });
    if (botIds.length) {
      await tx.organizationVaultCredentialGrant.createMany({
        data: botIds.map((botId) => ({ credentialId: id, botId })),
      });
    }
  }
  return readCredential(tx, organizationId, id);
}

export async function removeOrganizationVaultCredential(
  tx: Prisma.TransactionClient,
  organizationId: string,
  credentialId: string,
) {
  const { count } = await tx.organizationVaultCredential.deleteMany({
    where: { id: credentialId, organizationId },
  });
  if (!count) throw new OrganizationVaultCredentialNotFoundError();
  return { ok: true as const };
}

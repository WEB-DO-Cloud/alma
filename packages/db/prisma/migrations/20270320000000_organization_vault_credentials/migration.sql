-- Shared organization API keys and command variables. Additive: previous release ignores these tables.

CREATE TABLE "organization_vault_credentials" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "origin" TEXT NOT NULL,
  "auth" JSONB NOT NULL,
  "ciphertext" TEXT NOT NULL,
  "policy" TEXT NOT NULL DEFAULT 'allow',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "organization_vault_credentials_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "organization_vault_credentials_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "organization_vault_credentials_organizationId_name_key"
  ON "organization_vault_credentials"("organizationId", "name");
CREATE INDEX "organization_vault_credentials_organizationId_idx"
  ON "organization_vault_credentials"("organizationId");

CREATE TABLE "organization_vault_credential_grants" (
  "credentialId" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  CONSTRAINT "organization_vault_credential_grants_pkey" PRIMARY KEY ("credentialId", "botId"),
  CONSTRAINT "organization_vault_credential_grants_credentialId_fkey" FOREIGN KEY ("credentialId")
    REFERENCES "organization_vault_credentials"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "organization_vault_credential_grants_botId_fkey" FOREIGN KEY ("botId")
    REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "organization_vault_credential_grants_botId_idx"
  ON "organization_vault_credential_grants"("botId");

ALTER TABLE "organization_vault_credentials" ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_vault_credentials_system ON "organization_vault_credentials"
  USING ((SELECT app_rls_bypass()));
ALTER TABLE "organization_vault_credential_grants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_vault_credential_grants_system ON "organization_vault_credential_grants"
  USING ((SELECT app_rls_bypass()));

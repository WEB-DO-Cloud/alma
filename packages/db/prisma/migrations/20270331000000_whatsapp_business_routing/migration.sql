-- Additive: previous release ignores these columns and table.
-- Cross-organization shared WhatsApp Business routing stays off until a target
-- organization's owner or admin explicitly enables it.
ALTER TABLE "organization"
  ADD COLUMN "allowSharedWhatsappBusiness" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sharedWhatsappBusinessApprovedAt" TIMESTAMP(3),
  ADD COLUMN "sharedWhatsappBusinessApprovedByUserId" TEXT;

ALTER TABLE "messaging_installations"
  ADD COLUMN "debounceMs" INTEGER NOT NULL DEFAULT 5000;

CREATE TABLE "whatsapp_business_routes" (
  "id" TEXT NOT NULL,
  "installationId" TEXT NOT NULL,
  "senderPhone" TEXT NOT NULL,
  "label" TEXT,
  "targetOrgId" TEXT NOT NULL,
  "targetSpaceId" TEXT NOT NULL,
  "targetBotId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "whatsapp_business_routes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "whatsapp_business_routes_installationId_senderPhone_key"
  ON "whatsapp_business_routes"("installationId", "senderPhone");

CREATE INDEX "whatsapp_business_routes_installationId_targetSpaceId_idx"
  ON "whatsapp_business_routes"("installationId", "targetSpaceId");

CREATE INDEX "whatsapp_business_routes_targetOrgId_idx"
  ON "whatsapp_business_routes"("targetOrgId");

ALTER TABLE "whatsapp_business_routes"
  ADD CONSTRAINT "whatsapp_business_routes_installationId_fkey"
  FOREIGN KEY ("installationId") REFERENCES "messaging_installations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "whatsapp_business_routes"
  ADD CONSTRAINT "whatsapp_business_routes_targetOrgId_fkey"
  FOREIGN KEY ("targetOrgId") REFERENCES "organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "whatsapp_business_routes"
  ADD CONSTRAINT "whatsapp_business_routes_targetSpaceId_fkey"
  FOREIGN KEY ("targetSpaceId") REFERENCES "spaces"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "whatsapp_business_routes"
  ADD CONSTRAINT "whatsapp_business_routes_targetBotId_fkey"
  FOREIGN KEY ("targetBotId") REFERENCES "bots"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Additive: previous release ignores these organization-scoped columns.
-- Pairing stays off for existing organizations until an owner or admin enables it.
ALTER TABLE "organization"
  ADD COLUMN "allowWhatsappLinked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "whatsappLinkedApprovedAt" TIMESTAMP(3),
  ADD COLUMN "whatsappLinkedApprovedByUserId" TEXT;

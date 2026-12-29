-- Additive: previous release ignores this column. Default off keeps current auto-reply behavior.
ALTER TABLE "messaging_installations" ADD COLUMN "draftOnly" BOOLEAN NOT NULL DEFAULT false;

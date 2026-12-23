-- Enable Mail, Calendar, Board, CRM and Brief updates for every existing account.
ALTER TABLE "user" ALTER COLUMN "labs" SET DEFAULT ARRAY['mail', 'calendar', 'board', 'collections', 'brief_updates']::TEXT[];
UPDATE "user"
SET "labs" = ARRAY['mail', 'calendar', 'board', 'collections', 'brief_updates']::TEXT[];

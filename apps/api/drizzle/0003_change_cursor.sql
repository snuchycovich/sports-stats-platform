-- Changes are read in game revision order. Each retained play revision records the game revision
-- of the command that wrote it. Revisions written before this migration stay null: their game
-- revision cannot be recovered. Each existing game starts its supported changes at the revision
-- it has now, so every change a client can be served has a recorded game revision.
ALTER TABLE "play_revisions" ADD COLUMN "game_revision" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "changes_from_revision" integer;--> statement-breakpoint
UPDATE "games" SET "changes_from_revision" = "revision";--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "changes_from_revision" SET NOT NULL;

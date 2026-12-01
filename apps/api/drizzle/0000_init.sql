CREATE TABLE "command_receipts" (
	"command_id" text PRIMARY KEY NOT NULL,
	"content_hash" text NOT NULL,
	"game_revision" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "games" (
	"game_id" text PRIMARY KEY NOT NULL,
	"revision" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "play_revisions" (
	"game_id" text NOT NULL,
	"play_id" text NOT NULL,
	"order_key" text NOT NULL,
	"revision" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"capture_completeness" text NOT NULL,
	"review_status" text NOT NULL,
	"observation" jsonb NOT NULL,
	CONSTRAINT "play_revisions_game_id_play_id_revision_pk" PRIMARY KEY("game_id","play_id","revision")
);
--> statement-breakpoint
CREATE TABLE "plays" (
	"game_id" text NOT NULL,
	"play_id" text NOT NULL,
	"order_key" text NOT NULL,
	"revision" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"capture_completeness" text NOT NULL,
	"review_status" text NOT NULL,
	"observation" jsonb NOT NULL,
	CONSTRAINT "plays_game_id_play_id_pk" PRIMARY KEY("game_id","play_id")
);

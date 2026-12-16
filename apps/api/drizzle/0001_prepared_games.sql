CREATE TABLE "roster_entries" (
	"game_id" text NOT NULL,
	"team_id" text NOT NULL,
	"player_id" text NOT NULL,
	"position" integer NOT NULL,
	"jersey_number" integer NOT NULL,
	"display_name" text,
	CONSTRAINT "roster_entries_game_id_team_id_player_id_pk" PRIMARY KEY("game_id","team_id","player_id"),
	CONSTRAINT "roster_entries_jersey_unique" UNIQUE("game_id","team_id","jersey_number")
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"team_id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "home_team_id" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "away_team_id" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "starting_possession" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "starting_ball_side" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "starting_ball_yard_line" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "ruleset_version" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "statistical_policy_version" text;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_setup_complete" CHECK (num_nulls("games"."home_team_id", "games"."away_team_id", "games"."starting_possession", "games"."starting_ball_side", "games"."ruleset_version", "games"."statistical_policy_version") IN (0, 6));
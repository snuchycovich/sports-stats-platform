-- Custom migration: the integrity rules of prepared games.
--
-- drizzle-kit qualifies the references it generates with "public" (see ADR-004), which would
-- point at the wrong tables in any other schema. The foreign keys below are unqualified, so they
-- resolve in the schema the migration runs in. Their names follow drizzle-kit's pattern.
ALTER TABLE "games" ADD CONSTRAINT "games_home_team_id_teams_team_id_fk" FOREIGN KEY ("home_team_id") REFERENCES "teams"("team_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_away_team_id_teams_team_id_fk" FOREIGN KEY ("away_team_id") REFERENCES "teams"("team_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster_entries" ADD CONSTRAINT "roster_entries_game_id_games_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "games"("game_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster_entries" ADD CONSTRAINT "roster_entries_team_id_teams_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "teams"("team_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- A roster entry must name the home or away team of its game. A foreign key cannot say that, so
-- two triggers guard it, and this migration refuses to run over data that already breaks the
-- rule. The functions keep the search_path of the migration, so they find the tables whichever
-- schema the caller works in.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM "roster_entries" r
      JOIN "games" g ON g.game_id = r.game_id
     WHERE r.team_id IS DISTINCT FROM g.home_team_id
       AND r.team_id IS DISTINCT FROM g.away_team_id
  ) THEN
    RAISE EXCEPTION 'A roster entry names a team that is not the home or away team of its game'
      USING ERRCODE = '23503';
  END IF;
END
$$;--> statement-breakpoint
CREATE FUNCTION "roster_entry_team_in_game"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
  playing record;
BEGIN
  -- The share lock keeps the game's teams from changing before this entry is committed.
  -- A missing game is left to the foreign key.
  SELECT home_team_id, away_team_id INTO playing
    FROM "games" WHERE game_id = NEW.game_id FOR SHARE;
  IF FOUND
     AND NEW.team_id IS DISTINCT FROM playing.home_team_id
     AND NEW.team_id IS DISTINCT FROM playing.away_team_id THEN
    RAISE EXCEPTION 'Team % is not the home or away team of game %', NEW.team_id, NEW.game_id
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "roster_entries_team_in_game"
BEFORE INSERT OR UPDATE OF "game_id", "team_id" ON "roster_entries"
FOR EACH ROW EXECUTE FUNCTION "roster_entry_team_in_game"();--> statement-breakpoint
CREATE FUNCTION "game_teams_cover_roster"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM "roster_entries" r
     WHERE r.game_id = NEW.game_id
       AND r.team_id IS DISTINCT FROM NEW.home_team_id
       AND r.team_id IS DISTINCT FROM NEW.away_team_id
  ) THEN
    RAISE EXCEPTION 'The roster of game % names a team that would no longer play in it', NEW.game_id
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "games_teams_cover_roster"
BEFORE UPDATE OF "home_team_id", "away_team_id" ON "games"
FOR EACH ROW EXECUTE FUNCTION "game_teams_cover_roster"();

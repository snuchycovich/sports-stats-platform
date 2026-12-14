import { Body, Controller, Inject, Module, NotFoundException, Param, Post } from "@nestjs/common";
import { parsePlayRevision } from "@stats/contracts";
import type { ContractIssue, ContractResult, GamePackage } from "@stats/contracts";
import { calculateGame, findRuleset, yardsWithinField } from "@stats/domain";
import type { EngineOutput, PlayObservation, Ruleset } from "@stats/domain";
import { createInMemoryPlayLog } from "./play-log";
import type { PlayLog } from "./play-log";

/** Games the API can record plays for, until games are prepared on the server (ISSUE-027). */
const PREPARED_GAMES = "PREPARED_GAMES";
const PLAY_LOG = Symbol("PLAY_LOG");

const gameMismatch: ContractResult<never> = {
  ok: false,
  issues: [
    { path: ["gameId"], code: "target_mismatch", message: "The play is not in the targeted game." },
  ],
};

/** The browser's draft yardage rule, applied to every segment of a received observation. */
const yardageIssues = (observation: PlayObservation, ruleset: Ruleset): readonly ContractIssue[] =>
  observation.segments.flatMap((segment, index) =>
    "yards" in segment && !yardsWithinField(segment.yards, ruleset)
      ? [
          {
            path: ["observation", "segments", index, "yards"],
            code: "out_of_range",
            message: `Yards must be between -${ruleset.fieldLength - 1} and ${ruleset.fieldLength - 1}.`,
          },
        ]
      : [],
  );

/** See docs/adr/ADR-007-resource-oriented-play-api.md. */
@Controller("games/:gameId/plays")
class PlaysController {
  constructor(
    @Inject(PREPARED_GAMES) private readonly games: readonly GamePackage[],
    @Inject(PLAY_LOG) private readonly playLog: PlayLog,
  ) {}

  @Post()
  async create(
    @Param("gameId") gameId: string,
    @Body() body: unknown,
  ): Promise<EngineOutput | ContractResult<never>> {
    const parsed = parsePlayRevision(body);
    if (!parsed.ok) {
      return parsed;
    }
    if (parsed.value.gameId !== gameId) {
      return gameMismatch;
    }
    const setup = this.games.find((game) => game.setup.gameId === gameId)?.setup;
    if (setup === undefined) {
      throw new NotFoundException("The game does not exist.");
    }
    const ruleset = findRuleset(setup.versions.ruleset);
    if (ruleset === undefined) {
      throw new Error(`Game ${gameId} uses unknown ruleset ${setup.versions.ruleset}`);
    }
    const [firstIssue, ...otherIssues] = yardageIssues(parsed.value.observation, ruleset);
    if (firstIssue !== undefined) {
      return { ok: false, issues: [firstIssue, ...otherIssues] };
    }
    await this.playLog.append(parsed.value);
    return calculateGame({ setup, plays: await this.playLog.current(gameId) }, ruleset);
  }
}

@Module({
  controllers: [PlaysController],
  providers: [
    { provide: PREPARED_GAMES, useValue: [] },
    { provide: PLAY_LOG, useFactory: createInMemoryPlayLog },
  ],
})
export class PlaysModule {}

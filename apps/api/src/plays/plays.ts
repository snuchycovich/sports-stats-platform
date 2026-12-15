import {
  Body,
  Controller,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
} from "@nestjs/common";
import { parsePlayCorrection, parsePlayRevision } from "@stats/contracts";
import type { ContractIssue, ContractResult, GamePackage } from "@stats/contracts";
import { calculateGame, findRuleset, yardsWithinField } from "@stats/domain";
import type {
  EngineOutput,
  GameSetup,
  PlayObservation,
  PlayRevision,
  Ruleset,
} from "@stats/domain";
import { StaleRevisionException } from "../errors/error-format";
import { createInMemoryPlayLog } from "./play-log";
import type { PlayLog } from "./play-log";

/** Games the API can record plays for, until games are prepared on the server (ISSUE-027). */
const PREPARED_GAMES = "PREPARED_GAMES";
const PLAY_LOG = Symbol("PLAY_LOG");

type Path = readonly (string | number)[];

/** What the request addresses; the play must match it. */
type Target = {
  readonly gameId: string;
  readonly playId?: string;
  readonly revision?: number;
};

type ValidPlay = {
  readonly play: PlayRevision;
  readonly setup: GameSetup;
  readonly ruleset: Ruleset;
};

const issueAt = (path: Path, code: string, message: string): ContractIssue => ({
  path,
  code,
  message,
});

const failed = (prefix: Path, issues: readonly ContractIssue[]): ContractResult<never> => ({
  ok: false,
  issues: issues.map((issue) => ({ ...issue, path: [...prefix, ...issue.path] })),
});

const targetIssues = (play: PlayRevision, target: Target): readonly ContractIssue[] => [
  ...(play.gameId === target.gameId
    ? []
    : [issueAt(["gameId"], "target_mismatch", "The play is not in the targeted game.")]),
  ...(target.playId === undefined || play.playId === target.playId
    ? []
    : [issueAt(["playId"], "target_mismatch", "The play is not the targeted play.")]),
  ...(target.revision === undefined || play.revision === target.revision
    ? []
    : [
        issueAt(["revision"], "revision_mismatch", `The play revision must be ${target.revision}.`),
      ]),
];

/** The browser's draft yardage rule, applied to every segment of a received observation. */
const yardageIssues = (observation: PlayObservation, ruleset: Ruleset): readonly ContractIssue[] =>
  observation.segments.flatMap((segment, index) =>
    "yards" in segment && !yardsWithinField(segment.yards, ruleset)
      ? [
          issueAt(
            ["observation", "segments", index, "yards"],
            "out_of_range",
            `Yards must be between -${ruleset.fieldLength - 1} and ${ruleset.fieldLength - 1}.`,
          ),
        ]
      : [],
  );

/** The play revision the client last saw, sent as a strong entity tag such as `"1"`. */
const expectedRevisionOf = (ifMatch: string | undefined): number => {
  const match = /^"(\d+)"$/.exec(ifMatch ?? "");
  if (match?.[1] === undefined) {
    throw new HttpException(
      'If-Match must carry the expected play revision, such as "1".',
      HttpStatus.PRECONDITION_REQUIRED,
    );
  }
  return Number(match[1]);
};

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
    const valid = this.validate(parsed.value, { gameId }, []);
    if (!valid.ok) {
      return valid;
    }
    await this.playLog.append(valid.value.play);
    return this.projection(valid.value);
  }

  @Put(":playId")
  async correct(
    @Param("gameId") gameId: string,
    @Param("playId") playId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
  ): Promise<EngineOutput | ContractResult<never>> {
    const expectedRevision = expectedRevisionOf(ifMatch);
    const target = { gameId, playId, revision: expectedRevision + 1 };
    const correction = parsePlayCorrection(body);
    if (!correction.ok) {
      return correction;
    }
    const valid = this.validate(correction.value.play, target, ["play"]);
    if (!valid.ok) {
      return valid;
    }
    const result = await this.playLog.correct(valid.value.play, expectedRevision);
    if (result.kind === "conflict") {
      throw new StaleRevisionException(result.current);
    }
    if (result.kind === "not_found") {
      throw new NotFoundException("The play does not exist.");
    }
    return this.projection(valid.value);
  }

  /** Target and domain checks shared by every parsed write; issue paths start at `prefix`. */
  private validate(play: PlayRevision, target: Target, prefix: Path): ContractResult<ValidPlay> {
    const mismatches = targetIssues(play, target);
    if (mismatches.length > 0) {
      return failed(prefix, mismatches);
    }
    const { setup, ruleset } = this.game(target.gameId);
    const outOfRange = yardageIssues(play.observation, ruleset);
    if (outOfRange.length > 0) {
      return failed(prefix, outOfRange);
    }
    return { ok: true, value: { play, setup, ruleset } };
  }

  private game(gameId: string): { readonly setup: GameSetup; readonly ruleset: Ruleset } {
    const setup = this.games.find((game) => game.setup.gameId === gameId)?.setup;
    if (setup === undefined) {
      throw new NotFoundException("The game does not exist.");
    }
    const ruleset = findRuleset(setup.versions.ruleset);
    if (ruleset === undefined) {
      throw new Error(`Game ${gameId} uses unknown ruleset ${setup.versions.ruleset}`);
    }
    return { setup, ruleset };
  }

  private async projection({ setup, ruleset }: ValidPlay): Promise<EngineOutput> {
    return calculateGame({ setup, plays: await this.playLog.current(setup.gameId) }, ruleset);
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

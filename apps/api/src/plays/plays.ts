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
  Res,
  UnprocessableEntityException,
} from "@nestjs/common";
import { parsePlayCorrection, parsePlayRevision } from "@stats/contracts";
import type { ContractIssue, ContractResult } from "@stats/contracts";
import { calculateGame, findRuleset, yardsWithinField } from "@stats/domain";
import type {
  EngineOutput,
  GameSetup,
  PlayObservation,
  PlayRevision,
  Ruleset,
} from "@stats/domain";
import {
  ExpectedGameRevisionRequiredException,
  IdempotencyKeyRequiredException,
  StaleGameRevisionException,
  StaleRevisionException,
} from "../errors/error-format";
import { PLAY_STORE, PersistenceModule } from "../persistence/persistence";
import type { AppendPlayResult, CorrectPlayResult, PlayStore } from "../persistence/play-store";

/** The part of the HTTP response that the controller sets headers on. */
type HeaderTarget = { readonly setHeader: (name: string, value: string) => unknown };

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
  readonly gameRevision: number;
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

/** The game revision a new or repeated command was committed at. */
const acknowledgedRevision = (
  result: Extract<
    AppendPlayResult | CorrectPlayResult,
    { readonly kind: "accepted" | "duplicate" }
  >,
): number => (result.kind === "accepted" ? result.gameRevision : result.recorded.gameRevision);

/** See docs/adr/ADR-007-resource-oriented-play-api.md. */
@Controller("games/:gameId/plays")
class PlaysController {
  constructor(@Inject(PLAY_STORE) private readonly store: PlayStore) {}

  @Post()
  async create(
    @Param("gameId") gameId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Headers("x-expected-game-revision") expectedGameRevision: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: HeaderTarget,
  ): Promise<EngineOutput | ContractResult<never>> {
    if (idempotencyKey === undefined) {
      throw new IdempotencyKeyRequiredException();
    }
    if (expectedGameRevision === undefined) {
      throw new ExpectedGameRevisionRequiredException();
    }
    const parsed = parsePlayRevision(body);
    if (!parsed.ok) {
      return parsed;
    }
    const valid = await this.validate(parsed.value, { gameId }, []);
    if (!valid.ok) {
      return valid;
    }
    if (!/^\d+$/.test(expectedGameRevision)) {
      throw new StaleGameRevisionException(valid.value.gameRevision);
    }
    const result = await this.store.appendPlay({
      commandId: idempotencyKey,
      gameId,
      expectedGameRevision: Number(expectedGameRevision),
      play: valid.value.play,
    });
    if (result.kind === "conflict") {
      throw new StaleGameRevisionException(result.current.gameRevision);
    }
    if (result.kind === "rejected_reused_id") {
      throw new UnprocessableEntityException(
        "The Idempotency-Key was already used with different content.",
      );
    }
    return this.respond(valid.value, response, acknowledgedRevision(result));
  }

  @Put(":playId")
  async correct(
    @Param("gameId") gameId: string,
    @Param("playId") playId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: HeaderTarget,
  ): Promise<EngineOutput | ContractResult<never>> {
    if (idempotencyKey === undefined) {
      throw new IdempotencyKeyRequiredException();
    }
    const expectedRevision = expectedRevisionOf(ifMatch);
    const target = { gameId, playId, revision: expectedRevision + 1 };
    const correction = parsePlayCorrection(body);
    if (!correction.ok) {
      return correction;
    }
    const valid = await this.validate(correction.value.play, target, ["play"]);
    if (!valid.ok) {
      return valid;
    }
    const current = (await this.store.currentLog(gameId)).find((play) => play.playId === playId);
    if (current === undefined) {
      throw new NotFoundException("The play does not exist.");
    }
    const result = await this.store.correctPlay({
      commandId: idempotencyKey,
      gameId,
      expectedPlayRevision: expectedRevision,
      play: valid.value.play,
    });
    if (result.kind === "conflict") {
      throw new StaleRevisionException(result.current);
    }
    if (result.kind === "rejected_reused_id") {
      throw new UnprocessableEntityException(
        "The Idempotency-Key was already used with different content.",
      );
    }
    return this.respond(valid.value, response, acknowledgedRevision(result));
  }

  /** Target and domain checks shared by every parsed write; issue paths start at `prefix`. */
  private async validate(
    play: PlayRevision,
    target: Target,
    prefix: Path,
  ): Promise<ContractResult<ValidPlay>> {
    const mismatches = targetIssues(play, target);
    if (mismatches.length > 0) {
      return failed(prefix, mismatches);
    }
    const { setup, ruleset, gameRevision } = await this.game(target.gameId);
    const outOfRange = yardageIssues(play.observation, ruleset);
    if (outOfRange.length > 0) {
      return failed(prefix, outOfRange);
    }
    return { ok: true, value: { play, setup, ruleset, gameRevision } };
  }

  private async game(gameId: string): Promise<Omit<ValidPlay, "play">> {
    const prepared = await this.store.loadGamePackage(gameId);
    if (prepared === undefined) {
      throw new NotFoundException("The game does not exist.");
    }
    const { setup, gameRevision } = prepared;
    const ruleset = findRuleset(setup.versions.ruleset);
    if (ruleset === undefined) {
      throw new Error(`Game ${gameId} uses unknown ruleset ${setup.versions.ruleset}`);
    }
    return { setup, ruleset, gameRevision };
  }

  /**
   * The current projection. `X-Game-Revision` acknowledges the revision the command committed
   * at; `X-Projection-Game-Revision` is the revision the projection is calculated from.
   */
  private async respond(
    { setup, ruleset }: ValidPlay,
    response: HeaderTarget,
    acknowledgedGameRevision: number,
  ): Promise<EngineOutput> {
    const { gameRevision } = await this.game(setup.gameId);
    const plays = await this.store.currentLog(setup.gameId);
    response.setHeader("X-Game-Revision", String(acknowledgedGameRevision));
    response.setHeader("X-Projection-Game-Revision", String(gameRevision));
    return calculateGame({ setup, plays }, ruleset);
  }
}

@Module({
  imports: [PersistenceModule],
  controllers: [PlaysController],
})
export class PlaysModule {}

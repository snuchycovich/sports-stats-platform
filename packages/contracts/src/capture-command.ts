import type { PlayRevision } from "@stats/domain";
import { z } from "zod";
import { addContractIssue, toContractIssues, toContractResult } from "./contract-result";
import type { ContractIssue, ContractResult } from "./contract-result";
import { playRevisionV1Schema } from "./play-revision";

type CommandBase = {
  readonly commandId: string;
  readonly schemaVersion: 1;
  readonly target: { readonly gameId: string; readonly playId: string };
  readonly diagnostics: { readonly deviceId: string; readonly localSequence: number };
  readonly clientTimestamp: string;
  readonly expectedGameRevision: number;
};

/**
 * A client command for the outbox. Server identity and organization come from the session, so
 * they are not part of it. A correction also carries the expected play revision and its reason.
 * See docs/technical/synchronization.md, "Command contract".
 */
export type CaptureCommand =
  | (CommandBase & {
      readonly commandType: "save_play";
      readonly payload: { readonly play: PlayRevision };
    })
  | (CommandBase & {
      readonly commandType: "correct_play";
      readonly expectedPlayRevision: number;
      readonly payload: { readonly play: PlayRevision; readonly reason: string };
    });

/** Command schema versions that `parseCaptureCommand` accepts. */
export const SUPPORTED_COMMAND_SCHEMA_VERSIONS: readonly CaptureCommand["schemaVersion"][] = [1];

const headerSchema = z.looseObject({
  schemaVersion: z.unknown().optional(),
  commandType: z.unknown().optional(),
});

const nonEmpty = z.string().min(1);
const revisionNumber = z.number().int().min(1);

const commandBase = {
  commandId: nonEmpty,
  schemaVersion: z.literal(1),
  target: z.strictObject({ gameId: nonEmpty, playId: nonEmpty }),
  diagnostics: z.strictObject({ deviceId: nonEmpty, localSequence: revisionNumber }),
  clientTimestamp: z.iso.datetime(),
  expectedGameRevision: revisionNumber,
};

type Checked = CommandBase & { readonly payload: { readonly play: PlayRevision } };

const checkTargets = (command: Checked, expectedRevision: number, ctx: z.RefinementCtx): void => {
  const { play } = command.payload;
  if (command.commandId === command.target.playId) {
    addContractIssue(
      ctx,
      "command_id_matches_play_id",
      ["commandId"],
      "The command ID must differ from the play ID.",
    );
  }
  if (play.playId !== command.target.playId) {
    addContractIssue(
      ctx,
      "target_mismatch",
      ["payload", "play", "playId"],
      "The play is not the targeted play.",
    );
  }
  if (play.gameId !== command.target.gameId) {
    addContractIssue(
      ctx,
      "target_mismatch",
      ["payload", "play", "gameId"],
      "The play is not in the targeted game.",
    );
  }
  if (play.revision !== expectedRevision) {
    addContractIssue(
      ctx,
      "revision_mismatch",
      ["payload", "play", "revision"],
      `The play revision must be ${expectedRevision}.`,
    );
  }
};

const saveCommandSchema = z
  .strictObject({
    ...commandBase,
    commandType: z.literal("save_play"),
    payload: z.strictObject({ play: playRevisionV1Schema }),
  })
  .superRefine((command, ctx) => checkTargets(command, 1, ctx));

const correctionCommandSchema = z
  .strictObject({
    ...commandBase,
    commandType: z.literal("correct_play"),
    expectedPlayRevision: revisionNumber,
    payload: z.strictObject({
      play: playRevisionV1Schema,
      reason: z.string().refine((reason) => reason.trim() !== "", "The reason must not be blank."),
    }),
  })
  .superRefine((command, ctx) => checkTargets(command, command.expectedPlayRevision + 1, ctx));

const unsupported = (
  path: string,
  code: string,
  message: string,
): ContractResult<CaptureCommand> => {
  const issue: ContractIssue = { path: [path], code, message };
  return { ok: false, issues: [issue] };
};

/**
 * Parses a client command. The schema version and then the command type are read first and
 * select the parser, so an unsupported one is reported without parsing the rest.
 * See docs/technical/synchronization.md, "Command contract".
 */
export const parseCaptureCommand = (input: unknown): ContractResult<CaptureCommand> => {
  const header = headerSchema.safeParse(input);
  if (!header.success) {
    return { ok: false, issues: toContractIssues(header.error) };
  }
  if (header.data.schemaVersion !== 1) {
    return unsupported(
      "schemaVersion",
      "unsupported_schema_version",
      "The command schema version is not supported.",
    );
  }
  switch (header.data.commandType) {
    case "save_play":
      return toContractResult(saveCommandSchema.safeParse(input));
    case "correct_play":
      return toContractResult(correctionCommandSchema.safeParse(input));
    default:
      return unsupported(
        "commandType",
        "unsupported_command_type",
        "The command type is not supported.",
      );
  }
};

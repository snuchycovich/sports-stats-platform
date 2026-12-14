import type { PlayObservation, PlayRevision } from "@stats/domain";
import { describe, expect, expectTypeOf, it } from "vitest";
import { SUPPORTED_COMMAND_SCHEMA_VERSIONS, parseCaptureCommand } from "./capture-command";
import type { CaptureCommand } from "./capture-command";
import type { ContractResult } from "./contract-result";

type Path = readonly (string | number)[];
type SaveCommand = Extract<CaptureCommand, { readonly commandType: "save_play" }>;
type CorrectionCommand = Extract<CaptureCommand, { readonly commandType: "correct_play" }>;

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const parse = (input: unknown) => parseCaptureCommand(deepFreeze(input));

const issueAt = (path: Path, code: string | RegExp = /.+/) => ({
  path,
  code: typeof code === "string" ? code : expect.stringMatching(code),
  message: expect.stringMatching(/.+/),
});

const pathsOf = (result: ContractResult<CaptureCommand>): readonly string[] =>
  result.ok ? [] : result.issues.map((issue) => JSON.stringify(issue.path));

const runningBack = { kind: "identified", playerId: "home-22" } as const;

const rush = (yards: number): PlayObservation => ({
  family: "rush",
  outcome: "rush",
  period: 1,
  segments: [{ kind: "rush", ballCarrier: runningBack, yards }],
});

const playRevision = (revision: number, yards: number): PlayRevision => ({
  playId: "ref-play-1",
  gameId: "ref-game",
  orderKey: "0100",
  revision,
  payloadVersion: 1,
  captureCompleteness: "minimal",
  reviewStatus: "draft",
  observation: rush(yards),
});

const saveCommand: SaveCommand = {
  commandId: "cmd-7f3a",
  commandType: "save_play",
  schemaVersion: 1,
  target: { gameId: "ref-game", playId: "ref-play-1" },
  diagnostics: { deviceId: "tablet-01", localSequence: 7 },
  clientTimestamp: "2026-12-03T18:30:00.000Z",
  expectedGameRevision: 1,
  payload: { play: playRevision(1, 4) },
};

const correctionCommand: CorrectionCommand = {
  commandId: "cmd-9b2e",
  commandType: "correct_play",
  schemaVersion: 1,
  target: { gameId: "ref-game", playId: "ref-play-1" },
  diagnostics: { deviceId: "tablet-01", localSequence: 8 },
  clientTimestamp: "2026-12-03T18:31:15.250Z",
  expectedGameRevision: 1,
  expectedPlayRevision: 1,
  payload: { play: playRevision(2, 9), reason: "Wrong yardage" },
};

const without = (value: unknown, path: readonly string[]): unknown => {
  const [key, ...rest] = path;
  if (key === undefined || typeof value !== "object" || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([entryKey, child]) => {
      if (entryKey !== key) {
        return [[entryKey, child]];
      }
      return rest.length === 0 ? [] : [[entryKey, without(child, rest)]];
    }),
  );
};

describe("parseCaptureCommand", () => {
  it("returns the CaptureCommand union keyed by command type", () => {
    expectTypeOf(parseCaptureCommand).parameters.toEqualTypeOf<[input: unknown]>();
    expectTypeOf(parseCaptureCommand).returns.toEqualTypeOf<ContractResult<CaptureCommand>>();
    expectTypeOf<CaptureCommand["commandType"]>().toEqualTypeOf<"save_play" | "correct_play">();
    expectTypeOf<CaptureCommand["schemaVersion"]>().toEqualTypeOf<1>();
    expectTypeOf<SaveCommand["payload"]>().toEqualTypeOf<{ readonly play: PlayRevision }>();
    expectTypeOf<CorrectionCommand["payload"]>().toEqualTypeOf<{
      readonly play: PlayRevision;
      readonly reason: string;
    }>();
    expectTypeOf<CorrectionCommand["expectedPlayRevision"]>().toEqualTypeOf<number>();
    expectTypeOf<SaveCommand>().not.toHaveProperty("expectedPlayRevision");
  });

  it("is readonly", () => {
    const command: CaptureCommand = copyOf(saveCommand);
    // @ts-expect-error commands are readonly
    command.commandId = "other";
    // @ts-expect-error targets are readonly
    command.target.playId = "other";
  });

  it("lists the supported schema versions", () => {
    expect(SUPPORTED_COMMAND_SCHEMA_VERSIONS).toStrictEqual([1]);
  });

  describe("valid commands", () => {
    it.each<{ name: string; command: CaptureCommand }>([
      { name: "a save command", command: saveCommand },
      { name: "a correction command", command: correctionCommand },
    ])("accepts $name unchanged", ({ command }) => {
      expect(parse(command)).toStrictEqual({ ok: true, value: command });
    });

    it("keeps the command ID distinct from the play ID", () => {
      for (const command of [saveCommand, correctionCommand]) {
        expect(command.commandId).not.toBe(command.target.playId);
        expect(command.payload.play.playId).toBe(command.target.playId);
      }
    });

    it("gives the same JSON-safe result for the same input, without changing it", () => {
      for (const command of [saveCommand, correctionCommand]) {
        const snapshot = copyOf(command);
        const first = parse(command);
        const second = parse(copyOf(command));

        expect(second).toStrictEqual(first);
        expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
        expect(command).toStrictEqual(snapshot);
      }
    });
  });

  describe("command identity", () => {
    it("rejects a command ID equal to the play ID", () => {
      const input = { ...saveCommand, commandId: saveCommand.target.playId };

      expect(parse(input)).toStrictEqual({
        ok: false,
        issues: [issueAt(["commandId"], "command_id_matches_play_id")],
      });
    });

    it.each(["", 7, null])("rejects the command ID %j", (commandId) => {
      expect(pathsOf(parse({ ...saveCommand, commandId }))).toStrictEqual(['["commandId"]']);
    });
  });

  describe("schema version", () => {
    it.each([0, 2, "1", null, 1.5])(
      "rejects the unsupported schema version %j without parsing the rest",
      (schemaVersion) => {
        expect(
          parse({ commandType: "save_play", schemaVersion, payload: "not parsed" }),
        ).toStrictEqual({
          ok: false,
          issues: [issueAt(["schemaVersion"], "unsupported_schema_version")],
        });
      },
    );

    it("rejects a missing schema version", () => {
      expect(pathsOf(parse(without(saveCommand, ["schemaVersion"])))).toStrictEqual([
        '["schemaVersion"]',
      ]);
    });
  });

  describe("command type", () => {
    it.each(["delete_play", "SAVE_PLAY", "", 3, null])(
      "rejects the unsupported command type %j without parsing the rest",
      (commandType) => {
        expect(parse({ schemaVersion: 1, commandType, payload: "not parsed" })).toStrictEqual({
          ok: false,
          issues: [issueAt(["commandType"], "unsupported_command_type")],
        });
      },
    );

    it("rejects a missing command type", () => {
      expect(pathsOf(parse(without(saveCommand, ["commandType"])))).toStrictEqual([
        '["commandType"]',
      ]);
    });
  });

  describe("required fields", () => {
    it.each<{ name: string; command: CaptureCommand; path: readonly string[] }>([
      { name: "save", command: saveCommand, path: ["commandId"] },
      { name: "save", command: saveCommand, path: ["target"] },
      { name: "save", command: saveCommand, path: ["target", "gameId"] },
      { name: "save", command: saveCommand, path: ["target", "playId"] },
      { name: "save", command: saveCommand, path: ["diagnostics"] },
      { name: "save", command: saveCommand, path: ["diagnostics", "deviceId"] },
      { name: "save", command: saveCommand, path: ["diagnostics", "localSequence"] },
      { name: "save", command: saveCommand, path: ["clientTimestamp"] },
      { name: "save", command: saveCommand, path: ["expectedGameRevision"] },
      { name: "save", command: saveCommand, path: ["payload"] },
      { name: "save", command: saveCommand, path: ["payload", "play"] },
      { name: "correction", command: correctionCommand, path: ["commandId"] },
      { name: "correction", command: correctionCommand, path: ["target", "playId"] },
      { name: "correction", command: correctionCommand, path: ["diagnostics", "deviceId"] },
      { name: "correction", command: correctionCommand, path: ["clientTimestamp"] },
      { name: "correction", command: correctionCommand, path: ["expectedGameRevision"] },
      { name: "correction", command: correctionCommand, path: ["expectedPlayRevision"] },
      { name: "correction", command: correctionCommand, path: ["payload", "play"] },
      { name: "correction", command: correctionCommand, path: ["payload", "reason"] },
    ])("rejects a $name command without $path", ({ command, path }) => {
      expect(pathsOf(parse(without(command, path)))).toStrictEqual([JSON.stringify(path)]);
    });

    it.each<{ name: string; input: unknown }>([
      { name: "null", input: null },
      { name: "a string", input: "save_play" },
      { name: "an array", input: [saveCommand] },
      { name: "an empty object", input: {} },
    ])("rejects $name without throwing", ({ input }) => {
      expect(parse(input).ok).toBe(false);
    });
  });

  describe("invalid values", () => {
    it.each<{ name: string; patch: Record<string, unknown>; path: Path }>([
      {
        name: "a zero local sequence",
        patch: { diagnostics: { deviceId: "d", localSequence: 0 } },
        path: ["diagnostics", "localSequence"],
      },
      {
        name: "a fractional local sequence",
        patch: { diagnostics: { deviceId: "d", localSequence: 1.5 } },
        path: ["diagnostics", "localSequence"],
      },
      {
        name: "an empty device ID",
        patch: { diagnostics: { deviceId: "", localSequence: 1 } },
        path: ["diagnostics", "deviceId"],
      },
      {
        name: "a non-ISO timestamp",
        patch: { clientTimestamp: "yesterday" },
        path: ["clientTimestamp"],
      },
      {
        name: "a numeric timestamp",
        patch: { clientTimestamp: 1_764_786_600_000 },
        path: ["clientTimestamp"],
      },
      {
        name: "a zero expected game revision",
        patch: { expectedGameRevision: 0 },
        path: ["expectedGameRevision"],
      },
      {
        name: "an empty game target",
        patch: { target: { gameId: "", playId: "ref-play-1" } },
        path: ["target", "gameId"],
      },
    ])("rejects $name", ({ patch, path }) => {
      expect(pathsOf(parse({ ...saveCommand, ...patch }))).toContain(JSON.stringify(path));
    });

    it.each<{ name: string; patch: Record<string, unknown>; path: Path }>([
      {
        name: "a zero expected play revision",
        patch: { expectedPlayRevision: 0 },
        path: ["expectedPlayRevision"],
      },
      {
        name: "a fractional expected play revision",
        patch: { expectedPlayRevision: 1.5 },
        path: ["expectedPlayRevision"],
      },
    ])("rejects $name", ({ patch, path }) => {
      expect(pathsOf(parse({ ...correctionCommand, ...patch }))).toContain(JSON.stringify(path));
    });

    it.each(["", "   ", "\t\n", 7, null])("rejects the correction reason %j", (reason) => {
      const input = { ...correctionCommand, payload: { ...correctionCommand.payload, reason } };

      expect(pathsOf(parse(input))).toStrictEqual(['["payload","reason"]']);
    });

    it("validates the carried play with the play revision contract", () => {
      const input = { ...saveCommand, payload: { play: { ...playRevision(1, 4), revision: 0 } } };

      expect(pathsOf(parse(input))).toContain('["payload","play","revision"]');
    });

    it("rejects server-owned identity fields in the payload", () => {
      for (const extra of ["organizationId", "userId", "serverTimestamp"]) {
        expect(parse({ ...saveCommand, [extra]: "client-claimed" })).toStrictEqual({
          ok: false,
          issues: [issueAt([extra], "unrecognized_keys")],
        });
      }
    });
  });

  describe("payloads that do not match the command type", () => {
    it("rejects a reason in a save payload", () => {
      const input = { ...saveCommand, payload: { play: playRevision(1, 4), reason: "Fix" } };

      expect(parse(input)).toStrictEqual({
        ok: false,
        issues: [issueAt(["payload", "reason"], "unrecognized_keys")],
      });
    });

    it("rejects an expected play revision on a save command", () => {
      expect(parse({ ...saveCommand, expectedPlayRevision: 1 })).toStrictEqual({
        ok: false,
        issues: [issueAt(["expectedPlayRevision"], "unrecognized_keys")],
      });
    });

    it("rejects a correction payload without a reason", () => {
      const input = { ...correctionCommand, payload: { play: playRevision(2, 9) } };

      expect(pathsOf(parse(input))).toStrictEqual(['["payload","reason"]']);
    });

    it("rejects a correction command that carries a save payload", () => {
      const input = { ...correctionCommand, payload: saveCommand.payload };

      expect(pathsOf(parse(input))).toContain('["payload","reason"]');
    });

    it.each<{
      name: string;
      command: CaptureCommand;
      play: PlayRevision;
      path: Path;
      code: string;
    }>([
      {
        name: "another play",
        command: saveCommand,
        play: { ...playRevision(1, 4), playId: "ref-play-2" },
        path: ["payload", "play", "playId"],
        code: "target_mismatch",
      },
      {
        name: "another game",
        command: saveCommand,
        play: { ...playRevision(1, 4), gameId: "other-game" },
        path: ["payload", "play", "gameId"],
        code: "target_mismatch",
      },
      {
        name: "a first revision above 1",
        command: saveCommand,
        play: playRevision(2, 4),
        path: ["payload", "play", "revision"],
        code: "revision_mismatch",
      },
      {
        name: "a revision that does not follow the expected one",
        command: correctionCommand,
        play: playRevision(3, 9),
        path: ["payload", "play", "revision"],
        code: "revision_mismatch",
      },
    ])("rejects a payload play for $name", ({ command, play, path, code }) => {
      const input = { ...command, payload: { ...command.payload, play } };

      expect(parse(input)).toStrictEqual({ ok: false, issues: [issueAt(path, code)] });
    });
  });
});

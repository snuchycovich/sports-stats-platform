import type { CaptureCommand } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { describe, expect, it } from "vitest";
import { playRequestOf } from "./play-request";

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const { gameId } = referenceGameSetup;

const playAt = (plays: readonly PlayRevision[], index: number): PlayRevision => {
  const play = plays[index];
  if (play === undefined) {
    throw new Error(`The fixture has no play at index ${index}`);
  }
  return play;
};

const play1 = playAt(referenceGameBeforeCorrection, 0);
const play6Revision2 = playAt(referenceGameAfterCorrection, 5);

const saveCommand: CaptureCommand = deepFreeze({
  commandId: "cmd-0001",
  schemaVersion: 1,
  commandType: "save_play",
  target: { gameId, playId: play1.playId },
  diagnostics: { deviceId: "tablet-01", localSequence: 1 },
  clientTimestamp: "2026-12-03T18:30:00.000Z",
  expectedGameRevision: 1,
  payload: { play: play1 },
});

const correctionCommand: CaptureCommand = deepFreeze({
  commandId: "cmd-0002",
  schemaVersion: 1,
  commandType: "correct_play",
  target: { gameId, playId: play6Revision2.playId },
  diagnostics: { deviceId: "tablet-01", localSequence: 2 },
  clientTimestamp: "2026-12-03T18:30:15.000Z",
  expectedGameRevision: 1,
  expectedPlayRevision: 1,
  payload: { play: play6Revision2, reason: "Wrong yardage" },
});

describe("playRequestOf", () => {
  it("maps a save command to a POST of the play, with the command ID as key and the given game revision", () => {
    expect(playRequestOf(saveCommand, 4)).toStrictEqual({
      method: "POST",
      path: `/games/${gameId}/plays`,
      headers: {
        "content-type": "application/json",
        "idempotency-key": "cmd-0001",
        "x-expected-game-revision": "4",
      },
      body: JSON.stringify(play1),
    });
  });

  it("maps a correction to a PUT of the play and its reason, preconditioned on the play revision", () => {
    expect(playRequestOf(correctionCommand, 4)).toStrictEqual({
      method: "PUT",
      path: `/games/${gameId}/plays/${play6Revision2.playId}`,
      headers: {
        "content-type": "application/json",
        "idempotency-key": "cmd-0002",
        "if-match": '"1"',
      },
      body: JSON.stringify({ play: play6Revision2, reason: "Wrong yardage" }),
    });
  });

  it("is deterministic, JSON-safe, and leaves the frozen command unchanged", () => {
    const copy = JSON.parse(JSON.stringify(saveCommand));

    const first = playRequestOf(saveCommand, 4);
    const second = playRequestOf(saveCommand, 4);

    expect(second).toStrictEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
    expect(saveCommand).toStrictEqual(copy);
  });
});

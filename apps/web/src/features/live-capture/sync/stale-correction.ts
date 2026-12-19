import type { CaptureCommand } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import type { CaptureStore } from "../dexie-capture-service";

type Conflict = Parameters<CaptureStore["recordConflict"]>[1];

/**
 * The conflict of a correction that was never sent when the server holds a later revision of its
 * play than the one it builds on. The server's play is the explanation.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const staleCorrectionOf = (
  command: CaptureCommand,
  serverPlays: ReadonlyMap<string, PlayRevision>,
): Conflict | undefined => {
  if (command.commandType !== "correct_play") {
    return undefined;
  }
  const serverPlay = serverPlays.get(command.target.playId);
  if (serverPlay === undefined || serverPlay.revision <= command.expectedPlayRevision) {
    return undefined;
  }
  return {
    kind: "conflict",
    error: {
      code: "stale_revision",
      message: "The play has a newer revision on the server than the one this change builds on.",
      current: serverPlay,
    },
  };
};

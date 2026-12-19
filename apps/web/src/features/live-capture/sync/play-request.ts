import type { CaptureCommand } from "@stats/contracts";

/**
 * The call a command makes on the play API, as plain data: it can be stored with the command
 * and sent again unchanged. `body` is the exact text that is sent.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, decision 4.
 */
export type PlayRequest = {
  readonly method: "POST" | "PUT";
  /** Relative to the API base URL. */
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/**
 * Maps an outbox command to its resource call: the command ID becomes the `Idempotency-Key`; a
 * new play states the game revision the client expects, and a correction states the play
 * revision in `If-Match`.
 * See docs/technical/synchronization.md, "Command contract".
 */
export const playRequestOf = (
  command: CaptureCommand,
  expectedGameRevision: number,
): PlayRequest => {
  const playsPath = `/games/${encodeURIComponent(command.target.gameId)}/plays`;
  const headers = { "content-type": "application/json", "idempotency-key": command.commandId };
  switch (command.commandType) {
    case "save_play":
      return {
        method: "POST",
        path: playsPath,
        headers: { ...headers, "x-expected-game-revision": String(expectedGameRevision) },
        body: JSON.stringify(command.payload.play),
      };
    case "correct_play":
      return {
        method: "PUT",
        path: `${playsPath}/${encodeURIComponent(command.target.playId)}`,
        headers: { ...headers, "if-match": `"${command.expectedPlayRevision}"` },
        body: JSON.stringify(command.payload),
      };
  }
};

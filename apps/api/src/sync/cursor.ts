/**
 * A cursor says "the client has applied this game's changes up to this game revision". It is
 * opaque to clients, which store it and send it back unchanged, and it is scoped to one game.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const encodeCursor = (gameId: string, gameRevision: number): string =>
  Buffer.from(JSON.stringify({ gameId, gameRevision }), "utf8").toString("base64url");

/**
 * The game revision of a cursor read by `gameId`, or `undefined` when the value is not a cursor
 * of this server or belongs to another game.
 */
export const decodeCursor = (cursor: string, gameId: string): number | undefined => {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  if (
    typeof value !== "object" ||
    value === null ||
    !("gameId" in value) ||
    !("gameRevision" in value) ||
    value.gameId !== gameId ||
    typeof value.gameRevision !== "number" ||
    !Number.isInteger(value.gameRevision) ||
    value.gameRevision < 0
  ) {
    return undefined;
  }
  return encodeCursor(gameId, value.gameRevision) === cursor ? value.gameRevision : undefined;
};

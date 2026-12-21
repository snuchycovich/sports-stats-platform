import type { GamePackage } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { describe, expect, it } from "vitest";
import { serveWithPreparedGame } from "../persistence/test-api";
import { describeWithDatabase } from "../persistence/test-database";
import { encodeCursor } from "./cursor";

const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const { gameId } = referenceGameSetup;
const gamePath = `/games/${gameId}`;

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const play6Revision2 = referenceGameAfterCorrection[5];
if (play6Revision2 === undefined) {
  throw new Error("The fixture has no corrected sixth play");
}

const projectionOf = (plays: readonly PlayRevision[]) =>
  copyOf(calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET));

let commandCount = 0;

/** A write with a new Idempotency-Key, as a client sending distinct commands. */
const sendIn =
  (baseUrl: () => string) =>
  (method: string, path: string, headers: Record<string, string>, body: unknown) => {
    commandCount += 1;
    return fetch(`${baseUrl()}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "idempotency-key": `command-${commandCount}`,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  };

describeWithDatabase("GET /games/:gameId/snapshot", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);
  const send = sendIn(baseUrl);

  /** The reference game, with its sixth play corrected: one game revision per command. */
  const recordCorrectedGame = async (): Promise<number> => {
    let gameRevision = preparedGame.gameRevision;
    for (const play of referenceGameBeforeCorrection) {
      const response = await send(
        "POST",
        `${gamePath}/plays`,
        { "x-expected-game-revision": String(gameRevision) },
        play,
      );
      expect(response.status).toBe(201);
      gameRevision += 1;
    }
    const correction = await send(
      "PUT",
      `${gamePath}/plays/ref-play-6`,
      { "if-match": '"1"' },
      { play: play6Revision2, reason: "Wrong yardage" },
    );
    expect(correction.status).toBe(200);
    return gameRevision + 1;
  };

  it("returns the current plays, the game revision, the projection, and a cursor", async () => {
    const gameRevision = await recordCorrectedGame();

    const response = await fetch(`${baseUrl()}${gamePath}/snapshot`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      gameId,
      gameRevision,
      cursor: expect.stringMatching(/.+/),
      plays: copyOf(referenceGameAfterCorrection),
      projection: projectionOf(referenceGameAfterCorrection),
    });
  });
});

type Change = {
  readonly cursor: string;
  readonly gameRevision: number;
  readonly play: PlayRevision;
};

type Snapshot = {
  readonly gameRevision: number;
  readonly cursor: string;
  readonly plays: readonly PlayRevision[];
};

type Changes = {
  readonly changes: readonly Change[];
  readonly nextCursor: string;
  readonly gameRevision: number;
  readonly projection: unknown;
};

/** What a client does with changes: keep the highest revision of each play, in play order. */
const applyChanges = (plays: readonly PlayRevision[], changes: readonly Change[]) => {
  const byId = new Map(plays.map((play) => [play.playId, play]));
  for (const { play } of changes) {
    const known = byId.get(play.playId);
    if (known === undefined || play.revision > known.revision) {
      byId.set(play.playId, play);
    }
  }
  return [...byId.values()].sort(
    (a, b) => a.orderKey.localeCompare(b.orderKey) || a.playId.localeCompare(b.playId),
  );
};

describeWithDatabase("GET /games/:gameId/changes", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);
  const send = sendIn(baseUrl);
  const [firstFive, play6] = [
    referenceGameBeforeCorrection.slice(0, 5),
    referenceGameBeforeCorrection[5],
  ];
  if (play6 === undefined) {
    throw new Error("The fixture has no sixth play");
  }

  const readSnapshot = async (): Promise<Snapshot> =>
    (await fetch(`${baseUrl()}${gamePath}/snapshot`)).json() as Promise<Snapshot>;

  const readChanges = (after: string) =>
    fetch(`${baseUrl()}${gamePath}/changes?after=${encodeURIComponent(after)}`);

  /** Five plays, then a snapshot, then a new play and the correction of that play. */
  const recordMissedChanges = async (): Promise<Snapshot> => {
    for (const play of firstFive) {
      const { gameRevision } = await readSnapshot();
      await send(
        "POST",
        `${gamePath}/plays`,
        { "x-expected-game-revision": String(gameRevision) },
        play,
      );
    }
    const earlier = await readSnapshot();
    await send(
      "POST",
      `${gamePath}/plays`,
      { "x-expected-game-revision": String(earlier.gameRevision) },
      play6,
    );
    await send(
      "PUT",
      `${gamePath}/plays/ref-play-6`,
      { "if-match": '"1"' },
      { play: play6Revision2, reason: "Wrong yardage" },
    );
    return earlier;
  };

  it("returns the changes after the cursor in game revision order, so that applying them reaches the current state", async () => {
    const earlier = await recordMissedChanges();
    const current = await readSnapshot();

    const response = await readChanges(earlier.cursor);
    const body = (await response.json()) as Changes;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(body).toStrictEqual({
      changes: [
        { cursor: expect.stringMatching(/.+/), gameRevision: 7, play: copyOf(play6) },
        {
          cursor: expect.stringMatching(/.+/),
          gameRevision: 8,
          play: copyOf(play6Revision2),
        },
      ],
      nextCursor: current.cursor,
      gameRevision: 8,
      projection: { versions: projectionOf(referenceGameAfterCorrection).versions },
    });
    expect(applyChanges(earlier.plays, body.changes)).toStrictEqual(current.plays);
  });

  it("returns no changes, and the same cursor, when the client is up to date", async () => {
    await recordMissedChanges();
    const current = await readSnapshot();

    const response = await readChanges(current.cursor);

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      changes: [],
      nextCursor: current.cursor,
      gameRevision: 8,
      projection: { versions: projectionOf(referenceGameAfterCorrection).versions },
    });
  });

  describe.each([
    { name: "no cursor", query: "" },
    { name: "an empty cursor", query: "?after=" },
    { name: "a cursor that is not one of ours", query: "?after=not-a-cursor" },
    {
      name: "the cursor of another game",
      query: `?after=${encodeURIComponent(encodeCursor("other-game", 3))}`,
    },
  ])("with $name", ({ query }) => {
    it("answers 400 invalid_cursor", async () => {
      const response = await fetch(`${baseUrl()}${gamePath}/changes${query}`);

      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: { code: "invalid_cursor", message: expect.stringMatching(/.+/) },
      });
    });
  });

  it("answers 404 for a game that is not prepared", async () => {
    const response = await fetch(
      `${baseUrl()}/games/unknown-game/changes?after=${encodeURIComponent(encodeCursor("unknown-game", 0))}`,
    );

    expect(response.status).toBe(404);
  });
});

describeWithDatabase(
  "GET /games/:gameId/changes with a cursor the server cannot serve",
  (databaseUrl) => {
    /** Prepared at revision 5: changes can be read from cursor 5 onward, and no earlier. */
    const firstSupportedRevision = 5;
    const baseUrl = serveWithPreparedGame(databaseUrl, {
      setup: referenceGameSetup,
      gameRevision: firstSupportedRevision,
    });
    const send = sendIn(baseUrl);
    const [play1, play2, play3] = referenceGameBeforeCorrection;
    if (play1 === undefined || play2 === undefined || play3 === undefined) {
      throw new Error("The fixture has fewer than three plays");
    }

    const record = (play: PlayRevision, expectedGameRevision: number) =>
      send(
        "POST",
        `${gamePath}/plays`,
        { "x-expected-game-revision": String(expectedGameRevision) },
        play,
      );

    const readChanges = (cursor: string) =>
      fetch(`${baseUrl()}${gamePath}/changes?after=${encodeURIComponent(cursor)}`);

    /** Two plays recorded: the game is at revision 7. */
    const recordTwoPlays = async (): Promise<void> => {
      await record(play1, firstSupportedRevision);
      await record(play2, firstSupportedRevision + 1);
    };

    it.each([
      { name: "below the first supported cursor", gameRevision: firstSupportedRevision - 1 },
      { name: "ahead of the server", gameRevision: firstSupportedRevision + 3 },
    ])(
      "answers 410 cursor_expired with a snapshot instruction for a cursor $name",
      async (cursor) => {
        await recordTwoPlays();

        const response = await readChanges(encodeCursor(gameId, cursor.gameRevision));

        expect(response.status).toBe(410);
        expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
        expect(await response.json()).toStrictEqual({
          error: {
            code: "cursor_expired",
            message: expect.stringMatching(/.+/),
            snapshot: `${gamePath}/snapshot`,
            current: { gameRevision: firstSupportedRevision + 2 },
          },
        });
      },
    );

    it("serves the first supported cursor, from the first change after it", async () => {
      await recordTwoPlays();

      const response = await readChanges(encodeCursor(gameId, firstSupportedRevision));
      const body = (await response.json()) as Changes;

      expect(response.status).toBe(200);
      expect(body.changes.map((change) => change.gameRevision)).toStrictEqual([6, 7]);
    });

    it("lets the client resume from the cursor of a fresh snapshot after an expired cursor", async () => {
      await recordTwoPlays();
      const expired = await readChanges(encodeCursor(gameId, firstSupportedRevision - 1));
      const instruction = (await expired.json()) as {
        readonly error: { readonly snapshot: string };
      };

      const snapshot = (await (
        await fetch(`${baseUrl()}${instruction.error.snapshot}`)
      ).json()) as Snapshot;
      const upToDate = await readChanges(snapshot.cursor);
      await record(play3, snapshot.gameRevision);
      const afterWrite = await readChanges(snapshot.cursor);

      expect(expired.status).toBe(410);
      expect(snapshot.gameRevision).toBe(firstSupportedRevision + 2);
      expect(upToDate.status).toBe(200);
      expect(((await upToDate.json()) as Changes).changes).toStrictEqual([]);
      expect(((await afterWrite.json()) as Changes).changes).toStrictEqual([
        { cursor: expect.stringMatching(/.+/), gameRevision: 8, play: copyOf(play3) },
      ]);
    });
  },
);

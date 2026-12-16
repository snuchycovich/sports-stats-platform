import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { parsePlayRevision } from "@stats/contracts";
import type { ContractIssue, GamePackage } from "@stats/contracts";
import {
  PROTOTYPE_RULESET,
  calculateGame,
  createPlayObservation,
  validatePlayDraft,
} from "@stats/domain";
import type {
  EngineOutput,
  PlayDraft,
  PlayObservation,
  PlayRevision,
  PlayerAttribution,
} from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app";
import { createDrizzlePlayStore } from "../persistence/drizzle-play-store";
import type { OpenedPlayStore, PlayStore } from "../persistence/play-store";
import { serveWithPreparedGame } from "../persistence/test-api";
import { describeWithDatabase, useTestDatabase } from "../persistence/test-database";

const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const { gameId } = referenceGameSetup;
const playsPath = `/games/${gameId}/plays`;

const playAt = (index: number): PlayRevision => {
  const play = referenceGameBeforeCorrection[index];
  if (play === undefined) {
    throw new Error(`The fixture has no play at index ${index}`);
  }
  return play;
};

const play1 = playAt(0);
const play2 = playAt(1);

const projectionOf = (plays: readonly PlayRevision[]) =>
  calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET);

const contractIssuesOf = (body: unknown): readonly ContractIssue[] => {
  const parsed = parsePlayRevision(body);
  if (parsed.ok) {
    throw new Error("The body must be invalid under the shared contract");
  }
  return parsed.issues;
};

const withoutPlayId = Object.fromEntries(Object.entries(play2).filter(([key]) => key !== "playId"));

const issue = (path: readonly (string | number)[], code: string) => ({
  path,
  code,
  message: expect.stringMatching(/.+/),
});

const invalidPlays: readonly {
  readonly name: string;
  readonly body: unknown;
  readonly details: readonly unknown[];
}[] = [
  {
    name: "a body that is not an object",
    body: ["ref-play-2"],
    details: contractIssuesOf(["ref-play-2"]),
  },
  { name: "a missing play ID", body: withoutPlayId, details: contractIssuesOf(withoutPlayId) },
  {
    name: "an unsupported play payload version",
    body: { ...play2, payloadVersion: 2 },
    details: [issue(["payloadVersion"], "unsupported_payload_version")],
  },
  {
    name: "a play for another game",
    body: { ...play2, gameId: "other-game" },
    details: [issue(["gameId"], "target_mismatch")],
  },
];

const quarterback: PlayerAttribution = { kind: "identified", playerId: "home-7" };
const runningBack: PlayerAttribution = { kind: "identified", playerId: "home-22" };
const receiver: PlayerAttribution = { kind: "identified", playerId: "home-81" };

/** A play as the browser captures it: a draft and the observation built from the same values. */
type YardageCase = {
  readonly name: string;
  readonly draft: PlayDraft;
  readonly observation: PlayObservation;
};

const rushCase = (yards: number): YardageCase => ({
  name: `a rush of ${yards} yards`,
  draft: { family: "rush", period: 1, ballCarrier: runningBack, yards },
  observation: {
    family: "rush",
    outcome: "rush",
    period: 1,
    segments: [{ kind: "rush", ballCarrier: runningBack, yards }],
  },
});

const completePassCase = (yards: number): YardageCase => ({
  name: `a completed pass of ${yards} yards`,
  draft: { family: "pass", outcome: "complete", period: 1, passer: quarterback, receiver, yards },
  observation: {
    family: "pass",
    outcome: "complete",
    period: 1,
    segments: [{ kind: "reception", passer: quarterback, receiver, yards }],
  },
});

const yardageLimit = PROTOTYPE_RULESET.fieldLength - 1;
const draftOptions = { fieldLength: PROTOTYPE_RULESET.fieldLength };

const atTheLimit: readonly YardageCase[] = [
  rushCase(yardageLimit),
  rushCase(-yardageLimit),
  completePassCase(yardageLimit),
];

const beyondTheLimit: readonly YardageCase[] = [
  rushCase(yardageLimit + 1),
  rushCase(-(yardageLimit + 1)),
  completePassCase(yardageLimit + 1),
];

const playWith = (observation: PlayObservation): PlayRevision => ({ ...play1, observation });

const play6Revision1 = playAt(5);
const play6Revision2 = referenceGameAfterCorrection[5];
if (play6Revision2 === undefined) {
  throw new Error("The fixture has no corrected sixth play");
}
const firstFivePlays = referenceGameBeforeCorrection.slice(0, 5);

/** A revision of a rush play with other yards; every other field is kept. */
const rushWithYards = (play: PlayRevision, revision: number, yards: number): PlayRevision => {
  const { observation } = play;
  if (observation.family !== "rush") {
    throw new Error(`${play.playId} is not a rush`);
  }
  const [first, ...rest] = observation.segments;
  return {
    ...play,
    revision,
    observation: { ...observation, segments: [{ ...first, yards }, ...rest] },
  };
};

const invalidCorrections: readonly {
  readonly name: string;
  readonly play: unknown;
  readonly details: readonly unknown[];
}[] = [
  {
    name: "yards beyond the field",
    play: rushWithYards(play6Revision1, 2, yardageLimit + 1),
    details: [issue(["play", "observation", "segments", 0, "yards"], "out_of_range")],
  },
  {
    name: "an unsupported play payload version",
    play: { ...play6Revision2, payloadVersion: 2 },
    details: [issue(["play", "payloadVersion"], "unsupported_payload_version")],
  },
  {
    name: "a play that is not the targeted play",
    play: { ...play6Revision2, playId: "ref-play-5" },
    details: [issue(["play", "playId"], "target_mismatch")],
  },
  {
    name: "a revision that does not follow the expected one",
    play: { ...play6Revision2, revision: 3 },
    details: [issue(["play", "revision"], "revision_mismatch")],
  },
];

let keyCount = 0;

const createWithoutKeyIn =
  (baseUrl: () => string) =>
  (body: unknown): Promise<Response> =>
    fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

/** The game revision a client has last seen, as a device reads it from the game package. */
const currentGameRevision = async (baseUrl: () => string): Promise<string> => {
  const response = await fetch(`${baseUrl()}/games/${gameId}/package`);
  return String(((await response.json()) as GamePackage).gameRevision);
};

/** Creates with a new Idempotency-Key per call, as a client sending distinct commands. */
const createIn =
  (baseUrl: () => string) =>
  async (body: unknown): Promise<Response> => {
    keyCount += 1;
    return fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": `key-${keyCount}`,
        "x-expected-game-revision": await currentGameRevision(baseUrl),
      },
      body: JSON.stringify(body),
    });
  };

/** One create with explicit headers, as a client resending a stored command would send it. */
const postPlayIn =
  (baseUrl: () => string) =>
  (key: string, expectedGameRevision: number, play: PlayRevision): Promise<Response> =>
    fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": key,
        "x-expected-game-revision": String(expectedGameRevision),
      },
      body: JSON.stringify(play),
    });

describeWithDatabase("POST /games/:gameId/plays", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);
  const create = createIn(baseUrl);
  const createWithoutKey = createWithoutKeyIn(baseUrl);

  it("creates a play and returns the provisional projection of the game", async () => {
    const response = await create(play1);

    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual(projectionOf([play1]));
  });

  it("rejects a create without an Idempotency-Key with a structured 400 error", async () => {
    const response = await createWithoutKey(play1);

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      error: { code: "idempotency_key_required", message: expect.stringMatching(/.+/) },
    });
  });

  it("rejects a create without an X-Expected-Game-Revision with a structured 400 error", async () => {
    const response = await fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "key-without-revision" },
      body: JSON.stringify(play1),
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      error: { code: "expected_game_revision_required", message: expect.stringMatching(/.+/) },
    });
  });

  it("answers 409 stale_game_revision with the current game revision for a stale create", async () => {
    const response = await fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "key-stale-revision",
        "x-expected-game-revision": String(preparedGame.gameRevision - 1),
      },
      body: JSON.stringify(play1),
    });

    expect(response.status).toBe(409);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      error: {
        code: "stale_game_revision",
        message: expect.stringMatching(/.+/),
        current: { gameRevision: preparedGame.gameRevision },
      },
    });
  });

  it("includes both plays in the projection after a second create", async () => {
    await create(play1);

    const response = await create(play2);

    expect(response.status).toBe(201);
    expect(await response.json()).toStrictEqual(projectionOf([play1, play2]));
  });

  describe.each(invalidPlays)("rejects $name", ({ body, details }) => {
    it("with a structured 400 invalid_payload error", async () => {
      const response = await create(body);

      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: { code: "invalid_payload", message: expect.stringMatching(/.+/), details },
      });
    });

    it("and leaves the play log unchanged", async () => {
      await create(play1);
      await create(body);

      const response = await create(play2);

      expect(response.status).toBe(201);
      expect(await response.json()).toStrictEqual(projectionOf([play1, play2]));
    });
  });

  describe.each(atTheLimit)("accepts $name, like the browser", ({ draft, observation }) => {
    it("returns the projection that includes it", async () => {
      expect(validatePlayDraft(draft, draftOptions)).toStrictEqual([]);
      expect(createPlayObservation(draft, draftOptions)).toStrictEqual({ ok: true, observation });

      const response = await create(playWith(observation));

      expect(response.status).toBe(201);
      expect(await response.json()).toStrictEqual(projectionOf([playWith(observation)]));
    });
  });

  describe.each(beyondTheLimit)("rejects $name, like the browser", ({ draft, observation }) => {
    it("with a structured 400 invalid_payload error at the yards", async () => {
      expect(validatePlayDraft(draft, draftOptions)).toStrictEqual([
        { code: "out_of_range", field: "yards" },
      ]);
      expect(parsePlayRevision(playWith(observation)).ok).toBe(true);

      const response = await create(playWith(observation));

      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: {
          code: "invalid_payload",
          message: expect.stringMatching(/.+/),
          details: [issue(["observation", "segments", 0, "yards"], "out_of_range")],
        },
      });
    });

    it("and leaves it out of the next successful projection", async () => {
      await create(playWith(observation));

      const response = await create(play1);

      expect(response.status).toBe(201);
      expect(await response.json()).toStrictEqual(projectionOf([play1]));
    });
  });
});

describeWithDatabase("POST /games/:gameId/plays retried after a lost response", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);

  /** A retry resends the revision of the first attempt, as a client replaying its outbox does. */
  const revisionOfKey = new Map<string, string>();

  const createWithKey = async (key: string, body: unknown): Promise<Response> => {
    const expectedGameRevision = revisionOfKey.get(key) ?? (await currentGameRevision(baseUrl));
    revisionOfKey.set(key, expectedGameRevision);
    return fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": key,
        "x-expected-game-revision": expectedGameRevision,
      },
      body: JSON.stringify(body),
    });
  };

  const packageRevision = async (): Promise<number> => {
    const response = await fetch(`${baseUrl()}/games/${gameId}/package`);
    return ((await response.json()) as GamePackage).gameRevision;
  };

  it("is deterministic across repeated retries", async () => {
    await createWithKey("key-play-1", play1);

    const retries = await Promise.all(
      [1, 2].map(async () => (await createWithKey("key-play-1", play1)).json()),
    );

    expect(retries[0]).toStrictEqual(retries[1]);
    expect(retries[0]).toStrictEqual(projectionOf([play1]));
  });

  it("adds no play: the next create shows each play once", async () => {
    await createWithKey("key-play-1", play1);
    await createWithKey("key-play-1", play1);

    const response = await createWithKey("key-play-2", play2);
    const { plays } = (await response.json()) as EngineOutput;

    expect(plays.map((play) => play.playId)).toStrictEqual([play1.playId, play2.playId]);
    expect(plays).toHaveLength(2);
    expect(plays).toStrictEqual(projectionOf([play1, play2]).plays);
  });

  it("does not advance the game revision again", async () => {
    await createWithKey("key-play-1", play1);
    const revisionAfterFirst = await packageRevision();

    await createWithKey("key-play-1", play1);

    expect(revisionAfterFirst).toBe(preparedGame.gameRevision + 1);
    expect(await packageRevision()).toBe(revisionAfterFirst);
  });

  it("leaves the frozen request body unchanged", async () => {
    const body = structuredClone(play1);
    const copy = structuredClone(play1);
    const freeze = (value: unknown): void => {
      if (typeof value === "object" && value !== null) {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
      }
    };
    freeze(body);

    await createWithKey("key-play-1", body);
    await createWithKey("key-play-1", body);

    expect(body).toStrictEqual(copy);
  });
});

describeWithDatabase("POST /games/:gameId/plays retried after a later write", (databaseUrl) => {
  const committedRevision = 8;
  const baseUrl = serveWithPreparedGame(databaseUrl, {
    setup: referenceGameSetup,
    gameRevision: committedRevision - 1,
  });
  const post = postPlayIn(baseUrl);

  it("acknowledges the committed revision, returns the current projection, and writes nothing", async () => {
    const first = await post("key-play-1", committedRevision - 1, play1);
    const later = await post("key-play-2", committedRevision, play2);

    const retry = await post("key-play-1", committedRevision - 1, play1);

    expect(first.status).toBe(201);
    expect(first.headers.get("x-game-revision")).toBe(String(committedRevision));
    expect(later.headers.get("x-game-revision")).toBe(String(committedRevision + 1));
    expect(retry.status).toBe(201);
    expect(retry.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(retry.headers.get("x-game-revision")).toBe(String(committedRevision));
    expect(retry.headers.get("x-projection-game-revision")).toBe(String(committedRevision + 1));
    expect(await retry.json()).toStrictEqual(projectionOf([play1, play2]));
    const packageResponse = await fetch(`${baseUrl()}/games/${gameId}/package`);
    expect(((await packageResponse.json()) as GamePackage).gameRevision).toBe(
      committedRevision + 1,
    );
  });
});

describeWithDatabase("POST /games/:gameId/plays reusing an Idempotency-Key", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);

  const post = (expectedGameRevision: number, play: PlayRevision) =>
    fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "key-reused",
        "x-expected-game-revision": String(expectedGameRevision),
      },
      body: JSON.stringify(play),
    });

  describe.each([
    {
      name: "another play",
      expectedGameRevision: preparedGame.gameRevision,
      play: play2,
    },
    {
      name: "another expected game revision",
      expectedGameRevision: preparedGame.gameRevision + 1,
      play: play1,
    },
  ])("with $name", ({ expectedGameRevision, play }) => {
    it("answers 422 idempotency_key_reused and writes nothing", async () => {
      const first = await post(preparedGame.gameRevision, play1);

      const response = await post(expectedGameRevision, play);

      expect(first.status).toBe(201);
      expect(response.status).toBe(422);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: { code: "idempotency_key_reused", message: expect.stringMatching(/.+/) },
      });
      const packageResponse = await fetch(`${baseUrl()}/games/${gameId}/package`);
      expect(((await packageResponse.json()) as GamePackage).gameRevision).toBe(
        preparedGame.gameRevision + 1,
      );
    });
  });
});

describeWithDatabase("POST /games/:gameId/plays when the response is lost", (databaseUrl) => {
  let realStore: PlayStore | undefined;

  /** The real store, except that the first append fails after it has committed. */
  const loseFirstAppendResponse = (store: PlayStore): PlayStore => {
    let lost = false;
    realStore = store;
    return {
      ...store,
      appendPlay: async (command) => {
        const result = await store.appendPlay(command);
        if (!lost) {
          lost = true;
          throw new Error("The response was lost after the commit");
        }
        return result;
      },
    };
  };

  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame, loseFirstAppendResponse);
  const post = postPlayIn(baseUrl);

  it("returns the committed result on retry, with one stored play and one game revision", async () => {
    const lost = await post("key-play-1", preparedGame.gameRevision, play1);
    const committedBeforeRetry = await realStore?.currentLog(gameId);

    const retry = await post("key-play-1", preparedGame.gameRevision, play1);

    expect(lost.status).toBe(500);
    expect(committedBeforeRetry).toStrictEqual([play1]);
    expect(retry.status).toBe(201);
    expect(retry.headers.get("x-game-revision")).toBe(String(preparedGame.gameRevision + 1));
    expect(await retry.json()).toStrictEqual(projectionOf([play1]));
    expect(await realStore?.currentLog(gameId)).toStrictEqual([play1]);
    expect(await realStore?.history(gameId)).toStrictEqual([play1]);
    expect(await currentGameRevision(baseUrl)).toBe(String(preparedGame.gameRevision + 1));
  });
});

describeWithDatabase("PUT /games/:gameId/plays/:playId", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);
  const create = createIn(baseUrl);

  const correct = (
    playId: string,
    expectedRevision: number,
    play: unknown,
    reason = "Wrong yardage",
  ): Promise<Response> => {
    keyCount += 1;
    return fetch(`${baseUrl()}${playsPath}/${playId}`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        "if-match": `"${expectedRevision}"`,
        "idempotency-key": `key-${keyCount}`,
      },
      body: JSON.stringify({ play, reason }),
    });
  };

  const createAll = async (plays: readonly PlayRevision[]): Promise<void> => {
    for (const play of plays) {
      const response = await create(play);
      if (response.status !== 201) {
        throw new Error(`Creating ${play.playId} answered ${response.status}`);
      }
    }
  };

  beforeEach(async () => {
    await createAll(referenceGameBeforeCorrection);
  });

  it("rejects a correction without an Idempotency-Key with a structured 400 error", async () => {
    const response = await fetch(`${baseUrl()}${playsPath}/ref-play-6`, {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": '"1"' },
      body: JSON.stringify({ play: play6Revision2, reason: "Wrong yardage" }),
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      error: { code: "idempotency_key_required", message: expect.stringMatching(/.+/) },
    });
  });

  describe.each([
    {
      name: "another play content",
      ifMatch: 1,
      play: rushWithYards(play6Revision1, 2, 9),
    },
    {
      name: "another expected play revision",
      ifMatch: 2,
      play: rushWithYards(play6Revision2, 3, 9),
    },
  ])("reusing an Idempotency-Key with $name", ({ ifMatch, play }) => {
    const putWithKey = (expectedRevision: number, body: unknown) =>
      fetch(`${baseUrl()}${playsPath}/ref-play-6`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "if-match": `"${expectedRevision}"`,
          "idempotency-key": "key-reused",
        },
        body: JSON.stringify({ play: body, reason: "Wrong yardage" }),
      });

    it("answers 422 idempotency_key_reused and writes nothing", async () => {
      const first = await putWithKey(1, play6Revision2);
      const revisionAfterFirst = await currentGameRevision(baseUrl);

      const response = await putWithKey(ifMatch, play);

      expect(first.status).toBe(200);
      expect(response.status).toBe(422);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: { code: "idempotency_key_reused", message: expect.stringMatching(/.+/) },
      });
      expect(await currentGameRevision(baseUrl)).toBe(revisionAfterFirst);
    });
  });

  it("answers 422 idempotency_key_reused when the key is reused with another reason", async () => {
    const putWithReason = (reason: string) =>
      fetch(`${baseUrl()}${playsPath}/ref-play-6`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "if-match": '"1"',
          "idempotency-key": "key-reason",
        },
        body: JSON.stringify({ play: play6Revision2, reason }),
      });
    const first = await putWithReason("Wrong yardage");
    const revisionAfterFirst = await currentGameRevision(baseUrl);

    const response = await putWithReason("Wrong player");

    expect(first.status).toBe(200);
    expect(response.status).toBe(422);
    expect(await response.json()).toStrictEqual({
      error: { code: "idempotency_key_reused", message: expect.stringMatching(/.+/) },
    });
    expect(await currentGameRevision(baseUrl)).toBe(revisionAfterFirst);
  });

  it("replaces the current revision and returns the corrected projection", async () => {
    const response = await correct("ref-play-6", 1, play6Revision2);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual(projectionOf(referenceGameAfterCorrection));
  });

  it("keeps the play ID and counts the corrected play once", async () => {
    const response = await correct("ref-play-6", 1, play6Revision2);
    const { plays } = (await response.json()) as EngineOutput;

    expect(plays.map((play) => play.playId)).toStrictEqual(
      referenceGameAfterCorrection.map((play) => play.playId),
    );
  });

  describe("with a stale expected revision", () => {
    const staleCorrection = rushWithYards(play6Revision1, 2, 9);

    beforeEach(async () => {
      await correct("ref-play-6", 1, play6Revision2);
    });

    it("answers 409 with the current revision of the play", async () => {
      const response = await correct("ref-play-6", 1, staleCorrection);

      expect(response.status).toBe(409);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: {
          code: "stale_revision",
          message: expect.stringMatching(/.+/),
          current: play6Revision2,
        },
      });
    });

    it("leaves the stored play unchanged", async () => {
      await correct("ref-play-6", 1, staleCorrection);
      const repeated = await correct("ref-play-6", 1, staleCorrection);
      const play6Revision3 = rushWithYards(play6Revision2, 3, 9);

      const response = await correct("ref-play-6", 2, play6Revision3);

      expect(await repeated.json()).toMatchObject({ error: { current: play6Revision2 } });
      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual(
        projectionOf([...firstFivePlays, play6Revision3]),
      );
    });
  });

  describe.each(invalidCorrections)("rejects $name, like a create", ({ play, details }) => {
    it("with a structured 400 invalid_payload error", async () => {
      const response = await correct("ref-play-6", 1, play);

      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(await response.json()).toStrictEqual({
        error: { code: "invalid_payload", message: expect.stringMatching(/.+/), details },
      });
    });

    it("and leaves the current revision unchanged", async () => {
      await correct("ref-play-6", 1, play);

      const response = await correct("ref-play-6", 1, play6Revision2);

      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual(projectionOf(referenceGameAfterCorrection));
    });
  });

  const correctWithBody = (body: unknown): Promise<Response> => {
    keyCount += 1;
    return fetch(`${baseUrl()}${playsPath}/ref-play-6`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        "if-match": '"1"',
        "idempotency-key": `key-${keyCount}`,
      },
      body: JSON.stringify(body),
    });
  };

  describe.each([
    { name: "a missing reason", body: { play: play6Revision2 }, code: "invalid_type" },
    { name: "a blank reason", body: { play: play6Revision2, reason: "   " }, code: "required" },
    {
      name: "a reason that is a number",
      body: { play: play6Revision2, reason: 7 },
      code: "invalid_type",
    },
  ])("rejects $name, like the browser", ({ body, code }) => {
    it("with a structured 400 invalid_payload error at the reason", async () => {
      const response = await correctWithBody(body);

      expect(response.status).toBe(400);
      expect(await response.json()).toStrictEqual({
        error: {
          code: "invalid_payload",
          message: expect.stringMatching(/.+/),
          details: [issue(["reason"], code)],
        },
      });
    });

    it("and leaves the current revision unchanged", async () => {
      await correctWithBody(body);

      const response = await correct("ref-play-6", 1, play6Revision2);

      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual(projectionOf(referenceGameAfterCorrection));
    });
  });
});

/** The PlayStore the API reads games and writes plays through. */
const PLAY_STORE = "PLAY_STORE";

describeWithDatabase("POST /games/:gameId/plays on PostgreSQL", (databaseUrl) => {
  const admin = useTestDatabase(databaseUrl);
  let testCount = 0;
  let schema = "";
  let stores: OpenedPlayStore[] = [];
  let apps: INestApplication[] = [];

  beforeEach(async () => {
    testCount += 1;
    schema = `${admin.schema}_${testCount}`;
    await admin.pool().query(`CREATE SCHEMA "${schema}"`);
    const { store } = openStore();
    await store.migrate();
    await store.prepareGame(preparedGame);
  });

  afterEach(async () => {
    await Promise.all(apps.map((app) => app.close()));
    await Promise.all(stores.map((opened) => opened.close()));
    apps = [];
    stores = [];
    await admin.pool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  });

  const openStore = (): OpenedPlayStore => {
    const opened = createDrizzlePlayStore({ url: databaseUrl, schema });
    stores.push(opened);
    return opened;
  };

  /** Starts an API instance over a new connection to the test schema; returns its base URL. */
  const startApi = async (): Promise<string> => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PLAY_STORE)
      .useValue(openStore().store)
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    apps.push(app);
    await app.listen(0, "127.0.0.1");
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  };

  const post = (baseUrl: string, key: string, expectedGameRevision: number, play: PlayRevision) =>
    fetch(`${baseUrl}${playsPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": key,
        "x-expected-game-revision": String(expectedGameRevision),
      },
      body: JSON.stringify(play),
    });

  it("keeps a created play and the game revision when the API restarts", async () => {
    const first = await startApi();
    const created = await post(first, "key-play-1", 1, play1);
    await apps[0]?.close();

    const second = await startApi();
    const packageResponse = await fetch(`${second}/games/${gameId}/package`);
    const response = await post(second, "key-play-2", 2, play2);

    expect(created.status).toBe(201);
    expect(((await packageResponse.json()) as GamePackage).gameRevision).toBe(2);
    expect(response.status).toBe(201);
    expect(await response.json()).toStrictEqual(projectionOf([play1, play2]));
  });
});

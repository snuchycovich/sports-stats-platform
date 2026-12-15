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

/** Games the in-memory repository starts with, as a device would download them. */
const PREPARED_GAMES = "PREPARED_GAMES";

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

/** Starts `AppModule` with the prepared game for each test and returns its base URL. */
const serveWithPreparedGame = (): (() => string) => {
  let app: INestApplication | undefined;
  let baseUrl = "";

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PREPARED_GAMES)
      .useValue([preparedGame])
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, "127.0.0.1");
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await app?.close();
  });

  return () => baseUrl;
};

const createIn =
  (baseUrl: () => string) =>
  (body: unknown): Promise<Response> =>
    fetch(`${baseUrl()}${playsPath}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

describe("POST /games/:gameId/plays", () => {
  const create = createIn(serveWithPreparedGame());

  it("creates a play and returns the provisional projection of the game", async () => {
    const response = await create(play1);

    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual(projectionOf([play1]));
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

describe("PUT /games/:gameId/plays/:playId", () => {
  const baseUrl = serveWithPreparedGame();
  const create = createIn(baseUrl);

  const correct = (
    playId: string,
    expectedRevision: number,
    play: unknown,
    reason = "Wrong yardage",
  ): Promise<Response> =>
    fetch(`${baseUrl()}${playsPath}/${playId}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": `"${expectedRevision}"` },
      body: JSON.stringify({ play, reason }),
    });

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

  const correctWithBody = (body: unknown): Promise<Response> =>
    fetch(`${baseUrl()}${playsPath}/ref-play-6`, {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": '"1"' },
      body: JSON.stringify(body),
    });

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

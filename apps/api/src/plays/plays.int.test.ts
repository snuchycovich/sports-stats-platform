import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { parsePlayRevision } from "@stats/contracts";
import type { ContractIssue, GamePackage } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { PlayRevision } from "@stats/domain";
import { referenceGameBeforeCorrection, referenceGameSetup } from "@stats/test-fixtures";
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

describe("POST /games/:gameId/plays", () => {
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

  const create = (body: unknown): Promise<Response> =>
    fetch(`${baseUrl}${playsPath}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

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
});

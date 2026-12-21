import { parseGamePackage } from "@stats/contracts";
import type { GamePackage } from "@stats/contracts";
import { referenceGameSetup } from "@stats/test-fixtures";
import { expect, it } from "vitest";
import { serveWithPreparedGame } from "../persistence/test-api";
import { describeWithDatabase } from "../persistence/test-database";

const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const { gameId } = referenceGameSetup;

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describeWithDatabase("GET /games/:gameId/package", (databaseUrl) => {
  const serverUrl = serveWithPreparedGame(databaseUrl, preparedGame);

  const download = (id: string): Promise<Response> =>
    fetch(`${serverUrl()}/games/${encodeURIComponent(id)}/package`);

  it("answers 200 with JSON", async () => {
    const response = await download(gameId);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
  });

  it("returns a package that the shared contract accepts", async () => {
    const body: unknown = await (await download(gameId)).json();

    expect(parseGamePackage(body)).toStrictEqual({ ok: true, value: copyOf(preparedGame) });
  });

  it("carries the teams, rosters, starting context, versions, and current game revision", async () => {
    const result = parseGamePackage(await (await download(gameId)).json());
    if (!result.ok) {
      throw new Error(`The package is invalid: ${JSON.stringify(result.issues)}`);
    }
    const { setup, gameRevision } = result.value;

    expect(setup.gameId).toBe(gameId);
    expect({ home: setup.home, away: setup.away }).toStrictEqual({
      home: referenceGameSetup.home,
      away: referenceGameSetup.away,
    });
    expect(setup.rosters).toStrictEqual(copyOf(referenceGameSetup.rosters));
    expect(setup.startingContext).toStrictEqual(referenceGameSetup.startingContext);
    expect(setup.versions).toStrictEqual(referenceGameSetup.versions);
    expect(gameRevision).toBe(1);
  });

  it("answers a structured 404 for a game that is not prepared", async () => {
    const response = await download("unknown-game");

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      error: { code: "not_found", message: expect.stringMatching(/.+/) },
    });
  });
});

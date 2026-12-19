import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import { ENGINE_VERSION, PROTOTYPE_VERSIONS } from "@stats/domain";
import type { PlayDraft, PlayRevision } from "@stats/domain";
import { referenceGameBeforeCorrection, referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { sendPendingCommands } from "./send-pending-commands";
import { syncServerState } from "./sync-server-state";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

/** A play that another device wrote. */
const otherDevicePlay = referenceGameBeforeCorrection[0];
if (otherDevicePlay === undefined) {
  throw new Error("The fixture has no plays");
}

let databaseCount = 0;
const openStores: CaptureStore[] = [];
const databaseNames: string[] = [];

afterEach(async () => {
  for (const store of openStores.splice(0)) {
    store.close();
  }
  for (const name of databaseNames.splice(0)) {
    await Dexie.delete(name);
  }
});

type SentRequest = { readonly url: string; readonly headers: Readonly<Record<string, string>> };

/** The API: creates are acknowledged at the scripted revisions, and the changes route answers. */
const createApi = (acknowledged: readonly number[], changes?: unknown) => {
  let creates = 0;
  const requests: SentRequest[] = [];
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (init?.method === "POST" || init?.method === "PUT") {
      requests.push({
        url: String(input),
        headers: Object.fromEntries(new Headers(init.headers).entries()),
      });
      return new Response("{}", {
        status: 201,
        headers: {
          "content-type": "application/json",
          "x-game-revision": String(acknowledged[creates++]),
        },
      });
    }
    return new Response(JSON.stringify(changes), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetch: fetchFake, requests };
};

const changesResponse = (
  changes: readonly { readonly gameRevision: number; readonly play: PlayRevision }[],
  gameRevision: number,
) =>
  copyOf({
    changes: changes.map((change) => ({
      cursor: `opaque-cursor-${change.gameRevision}`,
      ...change,
    })),
    nextCursor: `opaque-cursor-${gameRevision}`,
    gameRevision,
    projection: { versions: { ...PROTOTYPE_VERSIONS, engine: ENGINE_VERSION } },
  });

/**
 * Local plays captured at revision 1, with server state stored at revision 1. The first command
 * is acknowledged at revision 3: revision 2 was written by another device, so the acknowledgment
 * crosses a gap, and the commands after it are held back.
 */
const openStoreWithAcknowledgmentAcrossGap = async (
  capture: (
    service: NonNullable<Awaited<ReturnType<CaptureStore["openCaptureService"]>>>,
  ) => Promise<void>,
): Promise<CaptureStore> => {
  const databaseName = `gap-test-${++databaseCount}`;
  databaseNames.push(databaseName);
  let commands = 0;
  const store = await openCaptureStore({
    databaseName,
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${String(++commands).padStart(4, "0")}`,
    now: () => "2026-12-03T18:30:00.000Z",
  });
  openStores.push(store);
  await store.prepareGame(gamePackage);
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  await capture(service);
  await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
  await sendPendingCommands({
    store,
    gameId,
    apiBaseUrl: "/api",
    fetch: createApi([3]).fetch,
  });
  return store;
};

const captureThreePlays = async (
  service: NonNullable<Awaited<ReturnType<CaptureStore["openCaptureService"]>>>,
): Promise<void> => {
  await service.savePlay(rushDraft(4));
  await service.savePlay(rushDraft(7));
  await service.savePlay(rushDraft(2));
};

const playOfCommand = async (store: CaptureStore, commandId: string): Promise<PlayRevision> => {
  const row = (await store.database.outbox.get(commandId)) as
    | { readonly command: { readonly payload: { readonly play: PlayRevision } } }
    | undefined;
  if (row === undefined) {
    throw new Error(`Expected the command ${commandId}`);
  }
  return row.command.payload.play;
};

const requestOfRow = async (store: CaptureStore, commandId: string): Promise<unknown> =>
  ((await store.database.outbox.get(commandId)) as { readonly request?: unknown }).request;

const acknowledgmentOf = async (store: CaptureStore, commandId: string): Promise<unknown> =>
  ((await store.database.outbox.get(commandId)) as { readonly acknowledgment?: unknown })
    .acknowledgment;

const pendingIds = async (store: CaptureStore): Promise<readonly string[]> =>
  (await store.listPendingCommands(gameId)).map(({ commandId }) => commandId);

describe("resolving an acknowledgment across a revision gap", () => {
  describe("when the applied server state reaches the acknowledged revision", () => {
    it("clears the gap and resumes the dependents in causal order, without resending the acknowledged command", async () => {
      const store = await openStoreWithAcknowledgmentAcrossGap(captureThreePlays);
      const requestBefore = await requestOfRow(store, "cmd-0001");
      const ownPlay = await playOfCommand(store, "cmd-0001");
      const changes = changesResponse(
        [
          { gameRevision: 2, play: otherDevicePlay },
          { gameRevision: 3, play: ownPlay },
        ],
        3,
      );
      expect(await store.hasOpenGap(gameId)).toBe(true);

      await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: createApi([], changes).fetch,
      });
      const resumed = createApi([4, 5]);
      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: resumed.fetch });

      expect(await store.hasOpenGap(gameId)).toBe(false);
      expect(
        resumed.requests.map(({ headers }) => ({
          key: headers["idempotency-key"],
          expectedGameRevision: headers["x-expected-game-revision"],
        })),
      ).toStrictEqual([
        { key: "cmd-0002", expectedGameRevision: "3" },
        { key: "cmd-0003", expectedGameRevision: "4" },
      ]);
      expect(await acknowledgmentOf(store, "cmd-0001")).toStrictEqual({
        status: 201,
        gameRevision: 3,
      });
      expect(await requestOfRow(store, "cmd-0001")).toStrictEqual(requestBefore);
      expect(await pendingIds(store)).toStrictEqual([]);
    });
  });

  describe("when the gap stays unresolved", () => {
    const expectHeldBack = async (store: CaptureStore): Promise<void> => {
      const attempt = createApi([4, 5]);

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: attempt.fetch });

      expect(await store.hasOpenGap(gameId)).toBe(true);
      expect(attempt.requests).toStrictEqual([]);
    };

    it("keeps the gap while the applied server state is still behind the acknowledged revision", async () => {
      const store = await openStoreWithAcknowledgmentAcrossGap(captureThreePlays);
      const changes = changesResponse([{ gameRevision: 2, play: otherDevicePlay }], 2);

      await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: createApi([], changes).fetch,
      });

      await expectHeldBack(store);
      expect(await pendingIds(store)).toStrictEqual(["cmd-0002", "cmd-0003"]);
    });

    it("keeps the gap when the response reached the revision but applying it failed", async () => {
      const store = await openStoreWithAcknowledgmentAcrossGap(captureThreePlays);
      const ownPlay = await playOfCommand(store, "cmd-0001");
      const changes = changesResponse(
        [
          { gameRevision: 2, play: otherDevicePlay },
          { gameRevision: 3, play: ownPlay },
        ],
        3,
      );
      store.database.serverState.hook("updating", () => {
        throw new Error("The disk is full");
      });

      await expect(
        syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: createApi([], changes).fetch }),
      ).rejects.toThrow("The disk is full");

      await expectHeldBack(store);
    });

    it("keeps the gap, and the proposal, when a recovered change conflicts with a pending command", async () => {
      const store = await openStoreWithAcknowledgmentAcrossGap(async (service) => {
        await service.savePlay(rushDraft(4));
        await service.correctPlay(`${gameId}-play-1`, rushDraft(9), "Wrong yardage");
        await service.savePlay(rushDraft(2));
      });
      const ownPlay = await playOfCommand(store, "cmd-0001");
      const correctedElsewhere: PlayRevision = {
        ...ownPlay,
        revision: 2,
        observation: {
          family: "rush",
          outcome: "rush",
          period: 1,
          segments: [
            { kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards: 5 },
          ],
        },
      };
      const pendingBefore = await store.listPendingEntries(gameId);
      const changes = changesResponse(
        [
          { gameRevision: 2, play: otherDevicePlay },
          { gameRevision: 3, play: ownPlay },
          { gameRevision: 4, play: correctedElsewhere },
        ],
        4,
      );

      await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: createApi([], changes).fetch,
      });

      await expectHeldBack(store);
      expect(await store.listPendingEntries(gameId)).toStrictEqual(
        pendingBefore.filter(({ command }) => command.commandId === "cmd-0003"),
      );
      expect(await pendingIds(store)).toStrictEqual(["cmd-0003"]);
    });
  });
});

describe("a recovered change that conflicts with a pending correction", () => {
  const openStoreWithCorrection = (): Promise<CaptureStore> =>
    openStoreWithAcknowledgmentAcrossGap(async (service) => {
      await service.savePlay(rushDraft(4));
      await service.correctPlay(`${gameId}-play-1`, rushDraft(9), "Wrong yardage");
      await service.savePlay(rushDraft(2));
    });

  /** The server holds the first play at revision 2: another device corrected it. */
  const correctedElsewhere = async (store: CaptureStore): Promise<PlayRevision> => ({
    ...(await playOfCommand(store, "cmd-0001")),
    revision: 2,
    observation: {
      family: "rush",
      outcome: "rush",
      period: 1,
      segments: [
        { kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards: 5 },
      ],
    },
  });

  const recover = async (store: CaptureStore, serverPlay: PlayRevision): Promise<void> => {
    const ownPlay = await playOfCommand(store, "cmd-0001");
    const changes = changesResponse(
      [
        { gameRevision: 2, play: otherDevicePlay },
        { gameRevision: 3, play: ownPlay },
        { gameRevision: 4, play: serverPlay },
      ],
      4,
    );
    await syncServerState({
      store,
      gameId,
      apiBaseUrl: "/api",
      fetch: createApi([], changes).fetch,
    });
  };

  it("is recorded as a conflict with the proposal and the server's current play, and leaves the pending queue", async () => {
    const store = await openStoreWithCorrection();
    const serverPlay = await correctedElsewhere(store);
    const proposal = (await store.listPendingEntries(gameId)).find(
      ({ command }) => command.commandId === "cmd-0002",
    )?.command;

    await recover(store, serverPlay);

    expect(await store.listConflicts(gameId)).toStrictEqual([
      {
        command: proposal,
        conflict: {
          kind: "conflict",
          error: {
            code: "stale_revision",
            message: expect.stringMatching(/.+/),
            current: serverPlay,
          },
        },
      },
    ]);
    expect(await store.hasOpenConflict(gameId)).toBe(true);
    expect(await pendingIds(store)).toStrictEqual(["cmd-0003"]);
    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [`${gameId}-play-1`]: "conflict",
      [`${gameId}-play-3`]: "local",
    });
  });

  it("is recorded once, and neither it nor its dependents are sent by a later run or a repeated recovery", async () => {
    const store = await openStoreWithCorrection();
    await recover(store, await correctedElsewhere(store));
    const conflictsBefore = await store.listConflicts(gameId);
    const attempt = createApi([4, 5]);

    await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: attempt.fetch });
    await syncServerState({
      store,
      gameId,
      apiBaseUrl: "/api",
      fetch: createApi(
        [],
        changesResponse([{ gameRevision: 4, play: await correctedElsewhere(store) }], 4),
      ).fetch,
    });

    expect(attempt.requests).toStrictEqual([]);
    expect(await store.listConflicts(gameId)).toStrictEqual(conflictsBefore);
    expect(await pendingIds(store)).toStrictEqual(["cmd-0003"]);
  });
});

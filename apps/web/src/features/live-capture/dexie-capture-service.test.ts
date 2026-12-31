import "fake-indexeddb/auto";
import { parseCaptureCommand } from "@stats/contracts";
import type { CaptureCommand, GamePackage } from "@stats/contracts";
import type { PlayDraft, UncertaintySummary } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { CaptureService } from "./capture-service";
import { openCaptureStore } from "./dexie-capture-service";
import type { CaptureStore } from "./dexie-capture-service";
import { playRequestOf } from "./sync/play-request";

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = deepFreeze({ setup: referenceGameSetup, gameRevision: 1 });

const rushDraft = (yards: number): PlayDraft =>
  deepFreeze({
    family: "rush",
    period: 1,
    ballCarrier: { kind: "identified", playerId: "home-22" },
    yards,
  });

let databaseCount = 0;
const openStores: CaptureStore[] = [];

/** Deterministic command IDs and timestamps; share one value across reopenings of a database. */
const newDeps = () => {
  let commands = 0;
  let ticks = 0;
  return {
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${String(++commands).padStart(4, "0")}`,
    now: () => new Date(Date.UTC(2026, 11, 3, 18, 30, 15 * ticks++)).toISOString(),
  };
};

const open = async (databaseName: string, deps = newDeps()) => {
  const store = await openCaptureStore({ databaseName, ...deps });
  openStores.push(store);
  return store;
};

const newDatabaseName = () => `capture-test-${++databaseCount}`;

const serviceOf = async (store: CaptureStore): Promise<CaptureService> => {
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return service;
};

const stateOf = async (store: CaptureStore, service: CaptureService) => {
  const [plays] = await service.listPlays();
  return {
    package: await store.loadGamePackage(gameId),
    plays: await service.listPlays(),
    history: await service.listRevisions(plays?.playId ?? ""),
    projection: await service.getProjection(),
    commands: await store.listPendingCommands(gameId),
  };
};

afterEach(() => {
  for (const store of openStores.splice(0)) {
    store.close();
  }
});

describe("types", () => {
  it("opens a store that restores a game through the CaptureService port", () => {
    expectTypeOf(openCaptureStore).returns.resolves.toEqualTypeOf<CaptureStore>();
    expectTypeOf<CaptureStore["openCaptureService"]>().returns.resolves.toEqualTypeOf<
      CaptureService | undefined
    >();
    expectTypeOf<CaptureStore["listPendingCommands"]>().returns.resolves.toEqualTypeOf<
      readonly CaptureCommand[]
    >();
  });

  it("lets every write operation report a failed local write", () => {
    const failed = { ok: false, code: "write_failed" } as const;
    expectTypeOf(failed).toExtend<Awaited<ReturnType<CaptureService["savePlay"]>>>();
    expectTypeOf(failed).toExtend<Awaited<ReturnType<CaptureService["correctPlay"]>>>();
  });
});

describe("Dexie capture store", () => {
  it("restores the package, revisions, reason, and pending commands after reopening", async () => {
    const databaseName = newDatabaseName();
    const deps = newDeps();
    const store = await open(databaseName, deps);
    await store.prepareGame(gamePackage);
    const service = await serviceOf(store);

    expect(await service.savePlay(rushDraft(6))).toStrictEqual({ ok: true });
    const [saved] = await service.listPlays();
    const original = copyOf(saved);
    expect(original?.revision).toBe(1);
    expect(
      await service.correctPlay(original?.playId ?? "", rushDraft(9), "  Wrong yardage  "),
    ).toStrictEqual({ ok: true });
    store.close();

    const reopened = await open(databaseName, deps);
    const restored = await serviceOf(reopened);
    expect(await reopened.loadGamePackage(gameId)).toStrictEqual(gamePackage);

    const plays = await restored.listPlays();
    expect(plays).toMatchObject([
      {
        playId: original?.playId,
        orderKey: original?.orderKey,
        revision: 2,
        observation: { family: "rush", segments: [{ kind: "rush", yards: 9 }] },
      },
    ]);
    const history = await restored.listRevisions(original?.playId ?? "");
    expect(history).toHaveLength(2);
    expect(history[0]).toStrictEqual(original);
    expect(history[0]).not.toHaveProperty("reason");
    expect(history[1]).toMatchObject({
      playId: original?.playId,
      revision: 2,
      reason: "Wrong yardage",
      observation: { segments: [{ yards: 9 }] },
    });
    expect((await restored.getProjection()).teamStats.home.rushing).toStrictEqual({
      attempts: 1,
      yards: 9,
    });

    const commands = await reopened.listPendingCommands(gameId);
    expect(commands).toStrictEqual([
      {
        commandId: "cmd-0001",
        commandType: "save_play",
        schemaVersion: 1,
        target: { gameId, playId: original?.playId },
        diagnostics: { deviceId: "tablet-01", localSequence: 1 },
        clientTimestamp: "2026-12-03T18:30:00.000Z",
        expectedGameRevision: 1,
        payload: { play: original },
      },
      {
        commandId: "cmd-0002",
        commandType: "correct_play",
        schemaVersion: 1,
        target: { gameId, playId: original?.playId },
        diagnostics: { deviceId: "tablet-01", localSequence: 2 },
        clientTimestamp: "2026-12-03T18:30:15.000Z",
        expectedGameRevision: 1,
        expectedPlayRevision: 1,
        payload: { play: plays[0], reason: "Wrong yardage" },
      },
    ]);
    for (const command of commands) {
      expect(command.commandId).not.toBe(command.target.playId);
      expect(parseCaptureCommand(command)).toStrictEqual({ ok: true, value: command });
    }
    expect(JSON.parse(JSON.stringify(commands))).toStrictEqual(commands);
  });

  it("keeps an observed context through a correction, a reload, and the sync requests", async () => {
    const observedContext = {
      possession: "away",
      down: 1,
      distance: 10,
      ballPosition: { side: "own", yardLine: 25 },
    } as const;
    const databaseName = newDatabaseName();
    const deps = newDeps();
    const store = await open(databaseName, deps);
    await store.prepareGame(gamePackage);
    const service = await serviceOf(store);

    expect(await service.savePlay(deepFreeze({ ...rushDraft(6), observedContext }))).toStrictEqual({
      ok: true,
    });
    const [saved] = await service.listPlays();
    expect(
      await service.correctPlay(saved?.playId ?? "", rushDraft(9), "Wrong yardage"),
    ).toStrictEqual({ ok: true });
    store.close();

    const reopened = await open(databaseName, deps);
    const restored = await serviceOf(reopened);
    const [current] = await restored.listPlays();
    expect(current?.revision).toBe(2);
    expect(current?.observation.observedContext).toStrictEqual(observedContext);
    const history = await restored.listRevisions(saved?.playId ?? "");
    expect(history.map((revision) => revision.observation.observedContext)).toStrictEqual([
      observedContext,
      observedContext,
    ]);

    const commands = await reopened.listPendingCommands(gameId);
    expect(commands.map(({ commandType }) => commandType)).toStrictEqual([
      "save_play",
      "correct_play",
    ]);
    for (const command of commands) {
      expect(parseCaptureCommand(command)).toStrictEqual({ ok: true, value: command });
      expect(command.payload.play.observation.observedContext).toStrictEqual(observedContext);
      const body = JSON.parse(playRequestOf(command, 1).body);
      const sent = "play" in body ? body.play : body;
      expect(sent.observation.observedContext).toStrictEqual(observedContext);
    }
  });

  it("continues the play and command sequences after reopening", async () => {
    const databaseName = newDatabaseName();
    const deps = newDeps();
    const store = await open(databaseName, deps);
    await store.prepareGame(gamePackage);
    await (await serviceOf(store)).savePlay(rushDraft(6));
    store.close();

    const reopened = await open(databaseName, deps);
    const restored = await serviceOf(reopened);
    expect(await restored.savePlay(rushDraft(4))).toStrictEqual({ ok: true });

    const plays = await restored.listPlays();
    expect(plays.map(({ playId }) => playId)).toHaveLength(2);
    expect(new Set(plays.map(({ playId }) => playId)).size).toBe(2);
    const [firstPlay, secondPlay] = plays;
    expect((firstPlay?.orderKey ?? "") < (secondPlay?.orderKey ?? "")).toBe(true);
    const commands = await reopened.listPendingCommands(gameId);
    expect(commands.map(({ diagnostics }) => diagnostics.localSequence)).toStrictEqual([1, 2]);
    expect(new Set(commands.map(({ commandId }) => commandId)).size).toBe(2);
    expect((await restored.getProjection()).teamStats.home.rushing).toStrictEqual({
      attempts: 2,
      yards: 10,
    });
  });

  it("does not offer a game that was never prepared", async () => {
    const store = await open(newDatabaseName());

    expect(await store.loadGamePackage(gameId)).toBeUndefined();
    expect(await store.openCaptureService(gameId)).toBeUndefined();
    expect(await store.listPendingCommands(gameId)).toStrictEqual([]);
  });

  it("stores the same data for the same operations and leaves its inputs unchanged", async () => {
    const results: unknown[] = [];
    for (const _ of [1, 2]) {
      const store = await open(newDatabaseName());
      await store.prepareGame(gamePackage);
      const service = await serviceOf(store);
      await service.savePlay(rushDraft(6));
      const [play] = await service.listPlays();
      await service.correctPlay(play?.playId ?? "", rushDraft(9), "Wrong yardage");
      results.push(await stateOf(store, service));
    }

    expect(results[1]).toStrictEqual(results[0]);
    expect(JSON.parse(JSON.stringify(results[0]))).toStrictEqual(results[0]);
    expect(Object.isFrozen(gamePackage)).toBe(true);
    expect(gamePackage.setup).toStrictEqual(referenceGameSetup);
  });

  describe("when a transaction fails after its first write", () => {
    it.each([
      {
        name: "a save",
        attempt: (service: CaptureService, _playId: string) => service.savePlay(rushDraft(3)),
      },
      {
        name: "a correction",
        attempt: (service: CaptureService, playId: string) =>
          service.correctPlay(playId, rushDraft(9), "Wrong yardage"),
      },
    ])("reports $name as failed and persists neither the revision nor its command", async (op) => {
      const databaseName = newDatabaseName();
      const deps = newDeps();
      const store = await open(databaseName, deps);
      await store.prepareGame(gamePackage);
      const service = await serviceOf(store);
      await service.savePlay(rushDraft(6));
      const [first] = await service.listPlays();
      const playId = first?.playId ?? "";
      const before = copyOf(await stateOf(store, service));

      const revisionWritten = vi.fn<() => void>();
      store.database.revisions.hook("creating", revisionWritten);
      store.database.outbox.hook("creating", () => {
        throw new Error("quota exceeded");
      });
      const result = await op.attempt(service, playId);

      expect(result).toStrictEqual({ ok: false, code: "write_failed" });
      expect(revisionWritten).toHaveBeenCalledTimes(1);
      expect(copyOf(await stateOf(store, service))).toStrictEqual(before);
      store.close();

      const reopened = await open(databaseName, deps);
      const restored = await serviceOf(reopened);
      expect(copyOf(await stateOf(reopened, restored))).toStrictEqual(before);
      expect((await restored.getProjection()).teamStats.home.rushing).toStrictEqual({
        attempts: 1,
        yards: 6,
      });
      expect(await reopened.listPendingCommands(gameId)).toHaveLength(1);
    });

    it("accepts later writes once the cause of the failure is gone", async () => {
      const databaseName = newDatabaseName();
      const deps = newDeps();
      const store = await open(databaseName, deps);
      await store.prepareGame(gamePackage);
      const service = await serviceOf(store);
      store.database.outbox.hook("creating", () => {
        throw new Error("quota exceeded");
      });
      expect(await service.savePlay(rushDraft(6))).toStrictEqual({
        ok: false,
        code: "write_failed",
      });
      store.close();

      const reopened = await open(databaseName, deps);
      const restored = await serviceOf(reopened);
      expect(await restored.savePlay(rushDraft(6))).toStrictEqual({ ok: true });
      expect(
        (await reopened.listPendingCommands(gameId)).map((c) => c.diagnostics.localSequence),
      ).toStrictEqual([1]);
    });
  });
});

describe("Dexie capture closure and uncertainty summary", () => {
  const noReasons = {
    missing_details: 0,
    unresolved_identity: 0,
    inconsistent_consequence: 0,
    unsupported_consequence: 0,
    sync_conflict: 0,
    pending_delivery: 0,
  } as const;

  const unresolvedRush = (yards: number): PlayDraft =>
    deepFreeze({
      family: "rush",
      period: 1,
      ballCarrier: { kind: "unknown", observedJersey: 33 },
      yards,
    });

  const preparedStore = async (databaseName = newDatabaseName(), deps = newDeps()) => {
    const store = await open(databaseName, deps);
    await store.prepareGame(gamePackage);
    return { store, service: await serviceOf(store), databaseName, deps };
  };

  const playIdsOf = async (service: CaptureService): Promise<readonly string[]> =>
    (await service.listPlays()).map(({ playId }) => playId);

  /** Three plays: a clean rush, an unresolved rush that is then corrected, and another rush. */
  const captureSeveralPlays = async (service: CaptureService) => {
    await service.savePlay(rushDraft(6));
    await service.savePlay(unresolvedRush(4));
    const [, second] = await service.listPlays();
    await service.correctPlay(second?.playId ?? "", unresolvedRush(5), "Wrong yardage");
    await service.savePlay(rushDraft(3));
    return playIdsOf(service);
  };

  /** Every write to IndexedDB fails until the returned function restores them. */
  const failIndexedDbWrites = (): (() => void) => {
    const fail = (): never => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    };
    const spies = [
      vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(fail),
      vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(fail),
      vi.spyOn(IDBCursor.prototype, "update").mockImplementation(fail),
    ];
    return () => {
      for (const spy of spies) {
        spy.mockRestore();
      }
    };
  };

  it.each(["save_play", "correct_play"] as const)(
    "reports %s as saved when the write commits but a subsequent read fails",
    async (commandType) => {
      const { store, service } = await preparedStore();
      await service.savePlay(rushDraft(6));
      const [playId] = await playIdsOf(service);
      if (playId === undefined) {
        throw new Error("Expected the first play");
      }

      const get = IDBObjectStore.prototype.get;
      const reads = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
        this: IDBObjectStore,
        key,
      ) {
        if (this.name === "serverState" && this.transaction.mode === "readonly") {
          throw new DOMException("Could not read server state.", "UnknownError");
        }
        return get.call(this, key);
      });

      const [result] = await Promise.allSettled([
        commandType === "save_play"
          ? service.savePlay(rushDraft(9))
          : service.correctPlay(playId, rushDraft(9), "Wrong yardage"),
      ]).finally(() => reads.mockRestore());

      expect(await store.database.revisions.count()).toBe(2);
      expect(
        (await store.listPendingCommands(gameId)).map((command) => command.commandType),
      ).toStrictEqual(["save_play", commandType]);
      expect(result).toStrictEqual({ status: "fulfilled", value: { ok: true } });
    },
  );

  it("declares the summary, status, and close operations", () => {
    expectTypeOf<CaptureStore["getUncertaintySummary"]>().parameters.toEqualTypeOf<
      [gameId: string]
    >();
    expectTypeOf<
      CaptureStore["getUncertaintySummary"]
    >().returns.resolves.toEqualTypeOf<UncertaintySummary>();
    expectTypeOf<CaptureStore["getCaptureStatus"]>().returns.resolves.toEqualTypeOf<
      "open" | "closed" | undefined
    >();
    expectTypeOf<CaptureStore["closeCapture"]>().returns.resolves.toEqualTypeOf<
      | { readonly ok: true }
      | { readonly ok: false; readonly code: "write_failed" | "game_not_found" }
    >();
    expectTypeOf<Awaited<ReturnType<CaptureService["savePlay"]>>>().toExtend<{
      readonly ok: boolean;
    }>();
    expectTypeOf({ ok: false, code: "capture_closed" } as const).toExtend<
      Awaited<ReturnType<CaptureService["savePlay"]>>
    >();
  });

  describe("uncertainty summary", () => {
    it("is empty for a game without plays", async () => {
      const { store } = await preparedStore();

      expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
        playCount: 0,
        playIds: [],
        reasons: noReasons,
      });
      expect(await store.getCaptureStatus(gameId)).toBe("open");
    });

    it("counts one uncertain play whose command is still pending", async () => {
      const { store, service } = await preparedStore();
      await service.savePlay(rushDraft(6));
      const playIds = await playIdsOf(service);

      expect(playIds).toHaveLength(1);
      expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
        playCount: 1,
        playIds,
        reasons: { ...noReasons, pending_delivery: 1 },
      });
    });

    it("counts a play once even with an engine issue and several pending commands", async () => {
      const { store, service } = await preparedStore();
      const playIds = await captureSeveralPlays(service);
      const commands = await store.listPendingCommands(gameId);

      expect(playIds).toHaveLength(3);
      expect(commands).toHaveLength(4);
      const [first, second, third] = playIds;
      expect(commands.filter(({ target }) => target.playId === second)).toHaveLength(2);
      expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
        playCount: 3,
        playIds: [first, second, third],
        reasons: { ...noReasons, unresolved_identity: 1, pending_delivery: 3 },
      });
      expect((await service.getProjection()).issues).toStrictEqual([
        { code: "unresolved_identity", playId: second },
      ]);
    });

    it("gives the same JSON-safe summary after reopening and for the same operations", async () => {
      const summaries: UncertaintySummary[] = [];
      for (const _ of [1, 2]) {
        const { store, service, databaseName, deps } = await preparedStore();
        await captureSeveralPlays(service);
        const before = await store.getUncertaintySummary(gameId);
        store.close();
        const reopened = await open(databaseName, deps);

        expect(await reopened.getUncertaintySummary(gameId)).toStrictEqual(before);
        summaries.push(before);
      }

      expect(summaries[1]).toStrictEqual(summaries[0]);
      expect(JSON.parse(JSON.stringify(summaries[0]))).toStrictEqual(summaries[0]);
    });
  });

  describe("closing capture", () => {
    it("stays closed after reopening, with the history and the outbox unchanged", async () => {
      const { store, service, databaseName, deps } = await preparedStore();
      await captureSeveralPlays(service);
      const before = copyOf(await stateOf(store, service));
      const summaryBefore = await store.getUncertaintySummary(gameId);
      const allRevisions = copyOf(
        await Promise.all((await playIdsOf(service)).map((id) => service.listRevisions(id))),
      );

      expect(await store.closeCapture(gameId)).toStrictEqual({ ok: true });
      expect(await store.getCaptureStatus(gameId)).toBe("closed");
      store.close();

      const reopened = await open(databaseName, deps);
      const restored = await serviceOf(reopened);
      expect(await reopened.getCaptureStatus(gameId)).toBe("closed");
      expect(copyOf(await stateOf(reopened, restored))).toStrictEqual(before);
      expect(await reopened.listPendingCommands(gameId)).toStrictEqual(before.commands);
      expect(
        copyOf(
          await Promise.all((await playIdsOf(restored)).map((id) => restored.listRevisions(id))),
        ),
      ).toStrictEqual(allRevisions);
      expect(await reopened.getUncertaintySummary(gameId)).toStrictEqual(summaryBefore);
    });

    it("rejects new plays but keeps correcting available for review", async () => {
      const { store, service, databaseName, deps } = await preparedStore();
      await service.savePlay(rushDraft(6));
      const [play] = await service.listPlays();
      await store.closeCapture(gameId);
      store.close();

      const reopened = await open(databaseName, deps);
      const restored = await serviceOf(reopened);
      expect(await restored.savePlay(rushDraft(4))).toStrictEqual({
        ok: false,
        code: "capture_closed",
      });
      expect(await reopened.listPendingCommands(gameId)).toHaveLength(1);

      expect(
        await restored.correctPlay(play?.playId ?? "", rushDraft(9), "Wrong yardage"),
      ).toStrictEqual({
        ok: true,
      });
      expect(await reopened.getCaptureStatus(gameId)).toBe("closed");
      expect((await reopened.listPendingCommands(gameId)).map((c) => c.commandType)).toStrictEqual([
        "save_play",
        "correct_play",
      ]);
    });

    it("reports a game that was never prepared", async () => {
      const store = await open(newDatabaseName());

      expect(await store.closeCapture(gameId)).toStrictEqual({ ok: false, code: "game_not_found" });
      expect(await store.getCaptureStatus(gameId)).toBeUndefined();
    });

    it("leaves capture open when the close write fails", async () => {
      const { store, service, databaseName, deps } = await preparedStore();
      await service.savePlay(rushDraft(6));
      const before = copyOf(await stateOf(store, service));

      const restoreWrites = failIndexedDbWrites();
      const result = await store.closeCapture(gameId);
      restoreWrites();

      expect(result).toStrictEqual({ ok: false, code: "write_failed" });
      expect(await store.getCaptureStatus(gameId)).toBe("open");
      store.close();

      const reopened = await open(databaseName, deps);
      const restored = await serviceOf(reopened);
      expect(await reopened.getCaptureStatus(gameId)).toBe("open");
      expect(copyOf(await stateOf(reopened, restored))).toStrictEqual(before);
      expect(await restored.savePlay(rushDraft(4))).toStrictEqual({ ok: true });
      expect(await reopened.closeCapture(gameId)).toStrictEqual({ ok: true });
    });
  });
});

import "fake-indexeddb/auto";
import { parseCaptureCommand } from "@stats/contracts";
import type { CaptureCommand, GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { CaptureService } from "./capture-service";
import { openCaptureStore } from "./dexie-capture-service";
import type { CaptureStore } from "./dexie-capture-service";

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

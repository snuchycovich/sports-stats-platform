import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { playRequestOf } from "./play-request";
import type { PlayRequest } from "./play-request";
import { sendPendingCommands } from "./send-pending-commands";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

let databaseCount = 0;
const openStores: CaptureStore[] = [];

const openPreparedStore = async (): Promise<CaptureStore> => {
  let commands = 0;
  const store = await openCaptureStore({
    databaseName: `sync-test-${++databaseCount}`,
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${String(++commands).padStart(4, "0")}`,
    now: () => "2026-12-03T18:30:00.000Z",
  });
  openStores.push(store);
  await store.prepareGame(gamePackage);
  return store;
};

type SentRequest = {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/** A server that accepts every create and moves its game revision up by one each time. */
const createFakeServer = (
  initialRevision: number,
  /** Runs when a request arrives, before the server answers. */
  onRequest: (request: SentRequest) => Promise<void> = async () => {},
  /** The revision each answer acknowledges, in order; by default one more than the last. */
  acknowledged: readonly number[] = [],
) => {
  let revision = initialRevision;
  let answers = 0;
  let inFlight = 0;
  let mostInFlight = 0;
  const requests: SentRequest[] = [];
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    inFlight += 1;
    mostInFlight = Math.max(mostInFlight, inFlight);
    const request = {
      method: init?.method ?? "GET",
      url: String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: String(init?.body),
    };
    requests.push(request);
    await onRequest(request);
    await new Promise((resolve) => setTimeout(resolve, 0));
    revision = acknowledged[answers] ?? revision + 1;
    answers += 1;
    inFlight -= 1;
    return new Response("{}", {
      status: 201,
      headers: { "content-type": "application/json", "x-game-revision": String(revision) },
    });
  };
  return { fetch: fetchFake, requests, mostInFlight: () => mostInFlight };
};

/**
 * A server with command receipts: a key seen before with the same request gets the recorded
 * revision and no new effect, and with another request it is refused. The response of the
 * keys in `lose` is lost after the write is committed.
 */
const createIdempotentServer = (initialRevision: number, losing: readonly string[]) => {
  const lose = new Set(losing);
  let revision = initialRevision;
  const receipts = new Map<string, { readonly fingerprint: string; readonly revision: number }>();
  const effects: string[] = [];
  const requests: SentRequest[] = [];
  let refused = 0;
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const request = {
      method: init?.method ?? "GET",
      url: String(input),
      headers,
      body: String(init?.body),
    };
    requests.push(request);
    const key = headers["idempotency-key"] ?? "";
    const fingerprint = JSON.stringify(request);
    const known = receipts.get(key);
    if (known !== undefined && known.fingerprint !== fingerprint) {
      refused += 1;
      return new Response("{}", { status: 422 });
    }
    const committed = known?.revision ?? (revision += 1);
    if (known === undefined) {
      receipts.set(key, { fingerprint, revision: committed });
      effects.push(String((JSON.parse(request.body) as { readonly playId: string }).playId));
      if (lose.has(key)) {
        lose.delete(key);
        return new Response("{}", { status: 504 });
      }
    }
    return new Response("{}", {
      status: 201,
      headers: { "content-type": "application/json", "x-game-revision": String(committed) },
    });
  };
  return { fetch: fetchFake, requests, effects, revision: () => revision, refused: () => refused };
};

afterEach(() => {
  for (const store of openStores.splice(0)) {
    store.close();
  }
});

/** The request kept on the outbox row of a command, as a reload would find it. */
const storedRequestOf = async (
  store: CaptureStore,
  commandId: string,
): Promise<PlayRequest | undefined> => {
  const row: unknown = await store.database.outbox.get(commandId);
  return (row as { readonly request?: PlayRequest }).request;
};

describe("sendPendingCommands", () => {
  it("sends two plays captured offline at the same revision one at a time, the second at the revision the first reached", async () => {
    const store = await openPreparedStore();
    const service = await store.openCaptureService(gameId);
    await service?.savePlay(rushDraft(4));
    await service?.savePlay(rushDraft(7));
    const server = createFakeServer(1);

    await sendPendingCommands({
      store,
      gameId,
      apiBaseUrl: "/api",
      fetch: server.fetch,
    });

    expect(
      server.requests.map(({ method, url, headers }) => ({
        method,
        url,
        key: headers["idempotency-key"],
        expectedGameRevision: headers["x-expected-game-revision"],
      })),
    ).toStrictEqual([
      {
        method: "POST",
        url: `/api/games/${gameId}/plays`,
        key: "cmd-0001",
        expectedGameRevision: "1",
      },
      {
        method: "POST",
        url: `/api/games/${gameId}/plays`,
        key: "cmd-0002",
        expectedGameRevision: "2",
      },
    ]);
    expect(server.mostInFlight()).toBe(1);
  });

  describe("the effective request", () => {
    it("is stored on the outbox row before the command is first sent", async () => {
      const store = await openPreparedStore();
      const service = await store.openCaptureService(gameId);
      await service?.savePlay(rushDraft(4));
      const storedWhenSent: (PlayRequest | undefined)[] = [];
      const server = createFakeServer(1, async () => {
        storedWhenSent.push(await storedRequestOf(store, "cmd-0001"));
      });

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: server.fetch });

      const [sent] = server.requests;
      expect(storedWhenSent).toStrictEqual([
        {
          method: sent?.method,
          path: `/games/${gameId}/plays`,
          headers: sent?.headers,
          body: sent?.body,
        },
      ]);
    });

    it("is sent unchanged when the command already has one, whatever its revision has become", async () => {
      const store = await openPreparedStore();
      const service = await store.openCaptureService(gameId);
      await service?.savePlay(rushDraft(4));
      const [command] = await store.listPendingCommands(gameId);
      if (command === undefined) {
        throw new Error("Expected a pending command");
      }
      const request = playRequestOf(command, 5);
      await store.database.outbox
        .where("commandId")
        .equals(command.commandId)
        .modify((row) => {
          Object.assign(row, { request });
        });
      const server = createFakeServer(5);

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: server.fetch });

      expect(server.requests).toStrictEqual([
        {
          method: request.method,
          url: `/api${request.path}`,
          headers: request.headers,
          body: request.body,
        },
      ]);
    });
  });

  describe("an acknowledgment that skips a revision the client has not seen", () => {
    it.each([
      {
        name: "of a new play",
        capture: async (service: CaptureService) => {
          await service.savePlay(rushDraft(4));
          await service.savePlay(rushDraft(7));
        },
        // Known revision 1, acknowledged at 3: revision 2 was written by someone else.
        acknowledged: [3],
        sent: ["cmd-0001"],
        unsent: "cmd-0002",
      },
      {
        name: "of a correction",
        capture: async (service: CaptureService) => {
          await service.savePlay(rushDraft(4));
          await service.correctPlay(`${gameId}-play-1`, rushDraft(9), "Wrong yardage");
          await service.savePlay(rushDraft(7));
        },
        // The correction is sent knowing revision 2 and acknowledged at 4.
        acknowledged: [2, 4],
        sent: ["cmd-0001", "cmd-0002"],
        unsent: "cmd-0003",
      },
    ])("stops the run, so the next command $name is not sent", async (scenario) => {
      const store = await openPreparedStore();
      const service = await store.openCaptureService(gameId);
      if (service === undefined) {
        throw new Error("Expected the prepared game to be available");
      }
      await scenario.capture(service);
      const server = createFakeServer(1, async () => {}, scenario.acknowledged);

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: server.fetch });

      expect(server.requests.map(({ headers }) => headers["idempotency-key"])).toStrictEqual(
        scenario.sent,
      );
      expect(await storedRequestOf(store, scenario.unsent)).toBeUndefined();
    });
  });

  describe("after a reload", () => {
    const databaseName = "sync-reload-test";

    /** Opens the same local database again, as a page reload does. */
    const reopen = async (store: CaptureStore): Promise<CaptureStore> => {
      store.close();
      const reopened = await openCaptureStore({
        databaseName,
        deviceId: "tablet-01",
        newCommandId: () => "unused",
        now: () => "2026-12-03T18:30:00.000Z",
      });
      openStores.push(reopened);
      return reopened;
    };

    const capturedAtReload = async (): Promise<CaptureStore> => {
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
      await service?.savePlay(rushDraft(4));
      await service?.savePlay(rushDraft(7));
      return store;
    };

    afterEach(async () => {
      await Dexie.delete(databaseName);
    });

    it("keeps acknowledged commands out of the pending queue", async () => {
      const store = await capturedAtReload();
      const server = createFakeServer(1);

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: server.fetch });
      const reopened = await reopen(store);

      expect(await reopened.listPendingCommands(gameId)).toStrictEqual([]);
      expect(await reopened.listPendingEntries(gameId)).toStrictEqual([]);
    });

    it("keeps only the command that was not accepted, with its persisted request", async () => {
      const store = await capturedAtReload();
      const server = createFakeServer(1);
      let calls = 0;
      const refusing = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        calls += 1;
        return calls === 2 ? new Response("{}", { status: 503 }) : server.fetch(input, init);
      };

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: refusing });
      const reopened = await reopen(store);

      expect(
        (await reopened.listPendingEntries(gameId)).map(({ command, request }) => ({
          commandId: command.commandId,
          expectedGameRevision: request?.headers["x-expected-game-revision"],
        })),
      ).toStrictEqual([{ commandId: "cmd-0002", expectedGameRevision: "2" }]);
    });

    it("keeps a write acknowledged across a revision gap acknowledged and blocking, through a new trigger and a reload", async () => {
      const store = await capturedAtReload();
      await (await store.openCaptureService(gameId))?.savePlay(rushDraft(2));
      // cmd-0001 is acknowledged at 2 as expected; cmd-0002 at 4, so revision 3 was not seen.
      const first = createFakeServer(1, async () => {}, [2, 4]);
      const acknowledgmentOf = async (commandId: string): Promise<unknown> =>
        ((await store.database.outbox.get(commandId)) as { readonly acknowledgment?: unknown })
          .acknowledgment;

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: first.fetch });

      expect(
        (await store.listPendingCommands(gameId)).map(({ commandId }) => commandId),
      ).toStrictEqual(["cmd-0003"]);
      expect(await acknowledgmentOf("cmd-0002")).toStrictEqual({
        status: 201,
        gameRevision: 4,
        gap: true,
      });
      expect(await store.getVerifiedRevision(gameId)).toBe(2);

      const retrigger = createFakeServer(4);
      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: retrigger.fetch });
      const reloaded = await reopen(store);
      const afterReload = createFakeServer(4);
      await sendPendingCommands({
        store: reloaded,
        gameId,
        apiBaseUrl: "/api",
        fetch: afterReload.fetch,
      });

      expect(retrigger.requests).toStrictEqual([]);
      expect(afterReload.requests).toStrictEqual([]);
      expect(
        (await reloaded.listPendingEntries(gameId)).map(({ command, request }) => ({
          commandId: command.commandId,
          stored: request !== undefined,
        })),
      ).toStrictEqual([{ commandId: "cmd-0003", stored: false }]);
      expect(await reloaded.getVerifiedRevision(gameId)).toBe(2);
    });

    it("retries a command whose response was lost with the identical request, producing one effect", async () => {
      const store = await capturedAtReload();
      const server = createIdempotentServer(1, ["cmd-0002"]);

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: server.fetch });
      const reloaded = await reopen(store);
      await sendPendingCommands({
        store: reloaded,
        gameId,
        apiBaseUrl: "/api",
        fetch: server.fetch,
      });
      const afterRetry = await reopen(reloaded);

      const sentOfSecond = server.requests.filter(
        ({ headers }) => headers["idempotency-key"] === "cmd-0002",
      );
      expect(sentOfSecond).toHaveLength(2);
      expect(sentOfSecond[1]).toStrictEqual(sentOfSecond[0]);
      expect(server.refused()).toBe(0);
      expect(server.effects).toStrictEqual([`${gameId}-play-1`, `${gameId}-play-2`]);
      expect(server.revision()).toBe(3);
      expect(await afterRetry.listPendingCommands(gameId)).toStrictEqual([]);
    });
  });

  describe("a network failure", () => {
    /** A fetch that never reaches the server, as the browser reports it. */
    const unreachable = () => {
      const attempts: SentRequest[] = [];
      const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        attempts.push({
          method: init?.method ?? "GET",
          url: String(input),
          headers: Object.fromEntries(new Headers(init?.headers).entries()),
          body: String(init?.body),
        });
        throw new TypeError("Failed to fetch");
      };
      return { fetch: fetchFake, attempts };
    };

    const captureTwoPlays = async (): Promise<CaptureStore> => {
      const store = await openPreparedStore();
      const service = await store.openCaptureService(gameId);
      await service?.savePlay(rushDraft(4));
      await service?.savePlay(rushDraft(7));
      return store;
    };

    it("leaves the command pending, stops the run cleanly, and keeps the next command unsent", async () => {
      const store = await captureTwoPlays();
      const network = unreachable();

      await expect(
        sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: network.fetch }),
      ).resolves.toBeUndefined();

      expect(network.attempts).toHaveLength(1);
      expect(
        (await store.listPendingEntries(gameId)).map(({ command, request }) => ({
          commandId: command.commandId,
          stored: request !== undefined,
        })),
      ).toStrictEqual([
        { commandId: "cmd-0001", stored: true },
        { commandId: "cmd-0002", stored: false },
      ]);
    });

    it("sends the persisted request unchanged on the next attempt", async () => {
      const store = await captureTwoPlays();
      const network = unreachable();
      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: network.fetch });
      const server = createFakeServer(1);

      await sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: server.fetch });

      expect(server.requests[0]).toStrictEqual(network.attempts[0]);
      expect(await store.listPendingCommands(gameId)).toStrictEqual([]);
    });

    it("does not hide a storage error or a programming error", async () => {
      const store = await captureTwoPlays();
      const server = createFakeServer(1);
      const failingStorage: CaptureStore = {
        ...store,
        setCommandRequest: async () => {
          throw new Error("The disk is full");
        },
      };
      const buggy = async (): Promise<Response> => {
        throw new RangeError("A bug in the caller");
      };

      await expect(
        sendPendingCommands({
          store: failingStorage,
          gameId,
          apiBaseUrl: "/api",
          fetch: server.fetch,
        }),
      ).rejects.toThrow("The disk is full");
      await expect(
        sendPendingCommands({ store, gameId, apiBaseUrl: "/api", fetch: buggy }),
      ).rejects.toThrow("A bug in the caller");
    });
  });
});

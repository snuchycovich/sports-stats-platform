import { PROTOTYPE_RULESET } from "@stats/domain";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { describe, expect, expectTypeOf, it } from "vitest";
import { createInMemoryCaptureService } from "./capture-service";
import type { CaptureService } from "./capture-service";

const createService = (): CaptureService =>
  createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const saveRush = async (service: CaptureService) => {
  expect(await service.savePlay(rushDraft(6))).toMatchObject({ ok: true });

  const [play] = await service.listPlays();
  if (play === undefined) {
    throw new Error("Expected the saved rush in the current plays");
  }
  return play;
};

describe("CaptureService", () => {
  it("adds one current play and projects six rushing yards", async () => {
    const service = createService();
    expect(await service.listPlays()).toStrictEqual([]);
    expect((await service.getProjection()).teamStats.home.rushing).toStrictEqual({
      attempts: 0,
      yards: 0,
    });

    await saveRush(service);

    expect(await service.listPlays()).toMatchObject([
      {
        playId: expect.stringMatching(/.+/),
        orderKey: expect.stringMatching(/.+/),
        revision: 1,
        observation: { family: "rush", segments: [{ kind: "rush", yards: 6 }] },
      },
    ]);
    expect((await service.getProjection()).teamStats.home.rushing).toStrictEqual({
      attempts: 1,
      yards: 6,
    });
  });

  it("advances the revision without changing play identity or counting both rushes", async () => {
    const service = createService();
    const { playId, orderKey } = await saveRush(service);

    expect(await service.correctPlay(playId, rushDraft(9), "Wrong yardage")).toMatchObject({
      ok: true,
    });

    expect(await service.listPlays()).toMatchObject([
      {
        playId,
        orderKey,
        revision: 2,
        observation: { family: "rush", segments: [{ kind: "rush", yards: 9 }] },
      },
    ]);
    expect((await service.getProjection()).teamStats.home.rushing).toStrictEqual({
      attempts: 1,
      yards: 9,
    });
  });

  it.each(["save", "correction"])(
    "rejects an invalid %s without changing state",
    async (action) => {
      const service = createService();
      const { playId } = await saveRush(service);
      const playsBefore = structuredClone(await service.listPlays());
      const projectionBefore = structuredClone(await service.getProjection());
      const invalidDraft = rushDraft(1.5);

      const result =
        action === "save"
          ? await service.savePlay(invalidDraft)
          : await service.correctPlay(playId, invalidDraft, "Fix the yardage");

      expect(result).toMatchObject({
        ok: false,
        issues: [{ field: "yards", code: "not_integer" }],
      });
      expect(await service.listPlays()).toStrictEqual(playsBefore);
      expect(await service.getProjection()).toStrictEqual(projectionBefore);
    },
  );
});

describe("CaptureService corrections and revision history", () => {
  const saveRushOf = async (service: CaptureService, yards: number) => {
    expect(await service.savePlay(deepFreeze(rushDraft(yards)))).toMatchObject({ ok: true });
    const plays = await service.listPlays();
    const play = plays[plays.length - 1];
    if (play === undefined) {
      throw new Error("Expected the saved rush in the current plays");
    }
    return play;
  };
  const revisionNumbers = async (service: CaptureService, playId: string) =>
    (await service.listRevisions(playId)).map(({ revision }) => revision);

  it("declares the reason and history operations", () => {
    expectTypeOf<CaptureService["correctPlay"]>().parameters.branded.toEqualTypeOf<
      [playId: string, draft: PlayDraft, reason: string, expectedRevision?: number]
    >();
    expectTypeOf<CaptureService["listRevisions"]>().parameters.toEqualTypeOf<[playId: string]>();
    expectTypeOf<CaptureService["listRevisions"]>().returns.resolves.toExtend<
      readonly { readonly playId: string; readonly revision: number }[]
    >();
  });

  it.each(["", "   ", "\t\n  "])(
    "rejects the blank reason %j and leaves plays, history, and projection unchanged",
    async (reason) => {
      const service = createService();
      const { playId } = await saveRushOf(service, 6);
      const playsBefore = structuredClone(await service.listPlays());
      const historyBefore = structuredClone(await service.listRevisions(playId));
      const projectionBefore = structuredClone(await service.getProjection());

      const result = await service.correctPlay(playId, deepFreeze(rushDraft(9)), reason);

      expect(result).toStrictEqual({ ok: false, code: "reason_required" });
      expect(await service.listPlays()).toStrictEqual(playsBefore);
      expect(await service.listRevisions(playId)).toStrictEqual(historyBefore);
      expect(await service.getProjection()).toStrictEqual(projectionBefore);
    },
  );

  it("appends the next revision with the trimmed reason and leaves the original intact", async () => {
    const service = createService();
    const original = await saveRushOf(service, 6);
    const originalBefore = structuredClone(original);

    const result = await service.correctPlay(
      original.playId,
      deepFreeze(rushDraft(9)),
      "  Wrong yardage  ",
    );

    expect(result).toStrictEqual({ ok: true });
    const history = await service.listRevisions(original.playId);
    expect(history).toHaveLength(2);
    expect(history[0]).toStrictEqual(originalBefore);
    expect(history[0]).not.toHaveProperty("reason");
    expect(history[1]).toMatchObject({
      playId: original.playId,
      orderKey: original.orderKey,
      revision: 2,
      reason: "Wrong yardage",
      observation: { family: "rush", segments: [{ kind: "rush", yards: 9 }] },
    });
  });

  it("orders history by revision, scoped to the requested play", async () => {
    const service = createService();
    const first = await saveRushOf(service, 6);
    const second = await saveRushOf(service, 4);
    await service.correctPlay(second.playId, rushDraft(7), "First fix");
    await service.correctPlay(second.playId, rushDraft(8), "Second fix");

    expect(await revisionNumbers(service, first.playId)).toStrictEqual([1]);
    expect(await revisionNumbers(service, second.playId)).toStrictEqual([1, 2, 3]);
    const history = await service.listRevisions(second.playId);
    expect(history.every(({ playId }) => playId === second.playId)).toBe(true);
    expect(
      history.slice(1).map((entry) => ("reason" in entry ? entry.reason : undefined)),
    ).toStrictEqual(["First fix", "Second fix"]);
  });

  it("uses only the latest revision for the current plays and the projection", async () => {
    const service = createService();
    const first = await saveRushOf(service, 6);
    const second = await saveRushOf(service, 4);
    await service.correctPlay(second.playId, rushDraft(7), "First fix");
    await service.correctPlay(second.playId, rushDraft(8), "Second fix");

    expect(await service.listPlays()).toMatchObject([
      { playId: first.playId, revision: 1 },
      { playId: second.playId, revision: 3, observation: { segments: [{ yards: 8 }] } },
    ]);
    expect((await service.getProjection()).teamStats.home.rushing).toStrictEqual({
      attempts: 2,
      yards: 14,
    });
  });

  it("returns no history for an unknown play and rejects correcting it", async () => {
    const service = createService();
    const { playId } = await saveRushOf(service, 6);

    expect(await service.listRevisions("unknown-play")).toStrictEqual([]);
    expect(await service.correctPlay("unknown-play", rushDraft(9), "Wrong yardage")).toStrictEqual({
      ok: false,
      code: "play_not_found",
    });
    expect(await revisionNumbers(service, playId)).toStrictEqual([1]);
  });

  it("gives the same JSON-safe history for the same operations", async () => {
    const histories: unknown[] = [];
    for (const _ of [1, 2]) {
      const service = createService();
      const { playId } = await saveRushOf(service, 6);
      await service.correctPlay(playId, rushDraft(9), " Wrong yardage ");
      histories.push(await service.listRevisions(playId));
    }

    expect(histories[1]).toStrictEqual(histories[0]);
    expect(JSON.parse(JSON.stringify(histories[0]))).toStrictEqual(histories[0]);
  });
});

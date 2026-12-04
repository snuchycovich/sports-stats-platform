import { PROTOTYPE_RULESET } from "@stats/domain";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { describe, expect, it } from "vitest";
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

    expect(await service.correctPlay(playId, rushDraft(9))).toMatchObject({ ok: true });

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
          : await service.correctPlay(playId, invalidDraft);

      expect(result).toMatchObject({
        ok: false,
        issues: [{ field: "yards", code: "not_integer" }],
      });
      expect(await service.listPlays()).toStrictEqual(playsBefore);
      expect(await service.getProjection()).toStrictEqual(projectionBefore);
    },
  );
});

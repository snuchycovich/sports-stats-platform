import type { EngineVersionReferences, PlayRevision } from "@stats/domain";
import { z } from "zod";
import { toContractIssues } from "./contract-result";
import type { ContractIssue, ContractResult } from "./contract-result";
import { projectionVersionsSchema } from "./game-projection";
import { parsePlayRevision } from "./play-revision";

/**
 * What a client applies after a cursor: one change per game revision, in that order, each the
 * play revision that a command wrote. `nextCursor` covers the last change returned, or is the
 * cursor the client sent when it is up to date. The projection metadata tells the client
 * whether its engine and rules still match the server's.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, "Update, 16 December 2026: recovering
 * server changes".
 */
export type GameChanges = {
  readonly changes: readonly {
    readonly cursor: string;
    readonly gameRevision: number;
    readonly play: PlayRevision;
  }[];
  readonly nextCursor: string;
  readonly gameRevision: number;
  readonly projection: { readonly versions: EngineVersionReferences };
};

/** The play of each change is parsed with the play revision contract, so its issues match it. */
const shapeSchema = z.strictObject({
  changes: z.array(
    z.strictObject({
      cursor: z.string().min(1),
      gameRevision: z.number().int().min(1),
      play: z.unknown(),
    }),
  ),
  nextCursor: z.string().min(1),
  gameRevision: z.number().int().min(1),
  projection: z.strictObject({ versions: projectionVersionsSchema }),
});

/** The parsed play of each change, or `undefined` where the change is not even an object. */
const playsOf = (input: unknown): readonly (ContractResult<PlayRevision> | undefined)[] => {
  const changes = typeof input === "object" && input !== null ? Reflect.get(input, "changes") : [];
  return Array.isArray(changes)
    ? changes.map((change: unknown) =>
        typeof change === "object" && change !== null
          ? parsePlayRevision(Reflect.get(change, "play"))
          : undefined,
      )
    : [];
};

/**
 * Parses the changes received from the API. The play of each change is checked as a play
 * revision, and an issue is reported at the change's index.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const parseGameChanges = (input: unknown): ContractResult<GameChanges> => {
  const shape = shapeSchema.safeParse(input);
  const plays = playsOf(input);
  const playIssues: readonly ContractIssue[] = plays.flatMap((result, index) =>
    result === undefined || result.ok
      ? []
      : result.issues.map((issue) => ({
          ...issue,
          path: ["changes", index, "play", ...issue.path],
        })),
  );
  if (!shape.success || playIssues.length > 0) {
    return {
      ok: false,
      issues: [...(shape.success ? [] : toContractIssues(shape.error)), ...playIssues],
    };
  }
  return {
    ok: true,
    value: {
      ...shape.data,
      changes: shape.data.changes.flatMap((change, index) => {
        const result = plays[index];
        return result?.ok === true
          ? [{ cursor: change.cursor, gameRevision: change.gameRevision, play: result.value }]
          : [];
      }),
    },
  };
};

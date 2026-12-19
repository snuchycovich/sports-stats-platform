import type { EngineOutput, PlayRevision } from "@stats/domain";
import { z } from "zod";
import { toContractIssues } from "./contract-result";
import type { ContractIssue, ContractResult } from "./contract-result";
import { gameProjectionSchema } from "./game-projection";
import { parsePlayRevision } from "./play-revision";

/**
 * The authoritative state of a game, read from one database state: its current plays, the game
 * revision they belong to, the projection calculated from exactly those plays, and the opaque
 * `cursor` from which a client resumes reading changes.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, "Update, 16 December 2026: recovering
 * server changes".
 */
export type GameSnapshot = {
  readonly gameId: string;
  readonly gameRevision: number;
  readonly cursor: string;
  readonly plays: readonly PlayRevision[];
  readonly projection: EngineOutput;
};

/** The plays are parsed one by one with the play revision contract, so their issues match it. */
const shapeSchema = z.strictObject({
  gameId: z.string(),
  gameRevision: z.number().int().min(1),
  cursor: z.string().min(1),
  plays: z.array(z.unknown()),
  projection: gameProjectionSchema,
});

const playsOf = (input: unknown): readonly unknown[] => {
  const plays = typeof input === "object" && input !== null ? Reflect.get(input, "plays") : [];
  return Array.isArray(plays) ? plays : [];
};

/**
 * Parses a game snapshot received from the API. Each play is checked as a play revision, and an
 * issue is reported at the play's index.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const parseGameSnapshot = (input: unknown): ContractResult<GameSnapshot> => {
  const shape = shapeSchema.safeParse(input);
  const plays = playsOf(input).map((play) => parsePlayRevision(play));
  const playIssues: readonly ContractIssue[] = plays.flatMap((result, index) =>
    result.ok
      ? []
      : result.issues.map((issue) => ({ ...issue, path: ["plays", index, ...issue.path] })),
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
      plays: plays.flatMap((result) => (result.ok ? [result.value] : [])),
    },
  };
};

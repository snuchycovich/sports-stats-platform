import { readFile } from "node:fs/promises";
import { parseGamePackage } from "@stats/contracts";
import type { ContractIssue, ContractResult, GamePackage } from "@stats/contracts";

const VARIABLE = "PREPARED_GAMES_FILE";

const failure = (code: string, message: string): ContractResult<never> => ({
  ok: false,
  issues: [{ path: [VARIABLE], code, message }],
});

const readJson = async (file: string): Promise<ContractResult<unknown>> => {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return failure("unreadable", `${VARIABLE} names a file that cannot be read: ${file}`);
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return failure("invalid_json", `${VARIABLE} names a file that is not JSON: ${file}`);
  }
};

/**
 * Reads the games to prepare when the prototype starts, from the JSON array of game packages
 * named by `PREPARED_GAMES_FILE`. Every package is checked with the shared contract; without
 * the variable there are none. Replaced by game management on the server.
 */
export const loadPreparedGames = async (
  env: Record<string, string | undefined>,
): Promise<ContractResult<readonly GamePackage[]>> => {
  const file = env[VARIABLE];
  if (file === undefined || file === "") {
    return { ok: true, value: [] };
  }
  const json = await readJson(file);
  if (!json.ok) {
    return json;
  }
  if (!Array.isArray(json.value)) {
    return failure("invalid_type", `${VARIABLE} must contain a JSON array of game packages.`);
  }
  const parsed = json.value.map((entry: unknown) => parseGamePackage(entry));
  const issues: readonly ContractIssue[] = parsed.flatMap((result, index) =>
    result.ok
      ? []
      : result.issues.map((issue) => ({ ...issue, path: [VARIABLE, index, ...issue.path] })),
  );
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: parsed.flatMap((result) => (result.ok ? [result.value] : [])) };
};

import type { CaptureStore } from "../dexie-capture-service";

/**
 * Where the latest command of a play stands: `local` before a send was attempted, `pending`
 * once one was and the server has not acknowledged it, `synced` once it did, and `conflict`
 * when the server refused it. It is separate from the review state of the play.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export type SyncState = "local" | "pending" | "synced" | "conflict";

/** What the screen shows about synchronization: a state per play, and why a play conflicts. */
export type SyncStatus = {
  readonly states: Readonly<Record<string, SyncState>>;
  readonly explanations: Readonly<Record<string, string>>;
};

export const readSyncStatus = async (store: CaptureStore, gameId: string): Promise<SyncStatus> => {
  const [states, conflicts] = await Promise.all([
    store.listSyncStates(gameId),
    store.listConflicts(gameId),
  ]);
  return {
    states,
    explanations: Object.fromEntries(
      conflicts.map(({ command, conflict }) => [command.target.playId, conflict.error.message]),
    ),
  };
};

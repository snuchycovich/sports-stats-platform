import { createHash } from "node:crypto";
import { parsePlayRevision } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import type { AcceptedResult } from "./play-store";

/** A row of `plays` or `play_revisions`, whatever the access library. */
type StoredPlayRow = {
  readonly gameId: string;
  readonly playId: string;
  readonly orderKey: string;
  readonly revision: number;
  readonly payloadVersion: number;
  readonly captureCompleteness: string;
  readonly reviewStatus: string;
  readonly observation: unknown;
};

/** Stored rows are external data: they are validated with the shared contracts when read. */
export const parseStoredPlay = (row: StoredPlayRow): PlayRevision => {
  const parsed = parsePlayRevision({
    playId: row.playId,
    gameId: row.gameId,
    orderKey: row.orderKey,
    revision: row.revision,
    payloadVersion: row.payloadVersion,
    captureCompleteness: row.captureCompleteness,
    reviewStatus: row.reviewStatus,
    observation: row.observation,
  });
  if (!parsed.ok) {
    throw new Error(
      `Stored play ${row.playId} revision ${row.revision} is invalid: ${JSON.stringify(parsed.issues)}`,
    );
  }
  return parsed.value;
};

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : Number(a > b)))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
};

/** Fingerprint of a command's kind and content; key order does not change it. */
export const commandHash = (kind: "append" | "correct", command: object): string =>
  createHash("sha256").update(canonicalJson({ kind, command })).digest("hex");

export type ReceiptCheck =
  | { readonly kind: "new" }
  | { readonly kind: "duplicate"; readonly recorded: AcceptedResult }
  | { readonly kind: "rejected_reused_id" };

/** Compares a recorded receipt, if any, with the fingerprint of the incoming command. */
export const receiptCheck = (
  receipt: { readonly contentHash: string; readonly gameRevision: number } | undefined,
  hash: string,
): ReceiptCheck => {
  if (receipt === undefined) {
    return { kind: "new" };
  }
  return receipt.contentHash === hash
    ? { kind: "duplicate", recorded: { kind: "accepted", gameRevision: receipt.gameRevision } }
    : { kind: "rejected_reused_id" };
};

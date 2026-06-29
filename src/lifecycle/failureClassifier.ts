import type { FailureClassification } from "../types.js";

const rules: Array<[FailureClassification, RegExp]> = [
  ["expired_blockhash", /blockhash not found|block height exceeded|TransactionExpiredBlockheightExceeded|expired/i],
  ["fee_too_low", /priority fee|fee too low|insufficient.*fee|tip.*too low|auction/i],
  ["compute_exceeded", /computational budget exceeded|compute units|Program failed to complete|exceeded CUs/i],
  ["bundle_failure", /bundle.*failed|bundle.*rejected|dropped bundle|not selected/i],
  ["leader_skipped", /leader.*skip|slot.*skipped|no blocks produced/i],
  ["simulation_failure", /simulation failed|Transaction simulation failed/i],
  ["stream_timeout", /timeout|no commitment observed/i]
];

export function classifyFailure(error: unknown): FailureClassification {
  const message = normalizeError(error);
  for (const [classification, pattern] of rules) {
    if (pattern.test(message)) return classification;
  }
  return "unknown";
}

export function normalizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return JSON.stringify(error);
}

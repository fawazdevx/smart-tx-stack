import type { Connection } from "@solana/web3.js";
import { nowIso } from "../util/time.js";
import type { BundleAttempt, FailureObservation } from "../types.js";

export async function injectExpiredBlockhashFailure(
  connection: Connection,
  attempt: BundleAttempt
): Promise<FailureObservation> {
  const blockHeight = await connection.getBlockHeight("processed").catch(() => attempt.lastValidBlockHeight + 1);
  return {
    classification: "expired_blockhash",
    rawError: `Fault injection: synthetic expired blockhash. currentBlockHeight=${blockHeight}, lastValidBlockHeight=${attempt.lastValidBlockHeight}`,
    slot: attempt.submissionSlot,
    timestamp: nowIso()
  };
}

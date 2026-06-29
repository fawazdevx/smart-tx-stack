import type { Connection, TransactionSignature } from "@solana/web3.js";
import { elapsedMsSince, monotonicMs, nowIso, sleep } from "../util/time.js";
import type { StageObservation } from "../types.js";
import { logger } from "../observability/logger.js";

export interface LifecycleTracker {
  waitForLifecycle(signature: string, submittedAtMs: number, timeoutMs?: number): Promise<StageObservation[]>;
}

export class RpcLifecycleTracker implements LifecycleTracker {
  constructor(private readonly connection: Connection) {}

  async waitForLifecycle(
    signature: TransactionSignature,
    submittedAtMs: number,
    timeoutMs = 90_000
  ): Promise<StageObservation[]> {
    const observations: StageObservation[] = [];
    const seen = new Set<string>();
    const started = monotonicMs();

    while (monotonicMs() - started < timeoutMs) {
      const statuses = await this.connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true
      });
      const status = statuses.value[0];
      if (status?.err) {
        observations.push({
          stage: "failed",
          signature,
          slot: status.slot,
          timestamp: nowIso(),
          latencyMsFromSubmitted: elapsedMsSince(submittedAtMs),
          error: JSON.stringify(status.err)
        });
        return observations;
      }

      if (status?.confirmationStatus) {
        const progression = status.confirmationStatus;
        if (progression === "processed" && !seen.has("processed")) {
          seen.add("processed");
          observations.push(stage("processed", signature, status.slot, submittedAtMs));
        }
        if ((progression === "confirmed" || progression === "finalized") && !seen.has("confirmed")) {
          seen.add("confirmed");
          observations.push(stage("confirmed", signature, status.slot, submittedAtMs));
        }
        if (progression === "finalized" && !seen.has("finalized")) {
          seen.add("finalized");
          observations.push(stage("finalized", signature, status.slot, submittedAtMs));
          return observations;
        }
      }

      await sleep(750);
    }

    logger.warn({ signature }, "lifecycle tracker timed out before finalized");
    return observations;
  }
}

function stage(
  stageName: "processed" | "confirmed" | "finalized",
  signature: string,
  slot: number,
  submittedAtMs: number
): StageObservation {
  return {
    stage: stageName,
    commitment: stageName,
    signature,
    slot,
    timestamp: nowIso(),
    latencyMsFromSubmitted: elapsedMsSince(submittedAtMs)
  };
}

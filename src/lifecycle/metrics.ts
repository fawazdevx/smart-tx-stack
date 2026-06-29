import type { RuntimeTelemetry, StageObservation } from "../types.js";

export function createTelemetry(): RuntimeTelemetry {
  return {
    recentProcessedToConfirmedMs: [],
    recentConfirmedToFinalizedMs: [],
    streamHealthy: false,
    skippedLeaderSlots: 0
  };
}

export function recordLifecycleDeltas(telemetry: RuntimeTelemetry, observations: StageObservation[]): void {
  const processed = observations.find((item) => item.stage === "processed");
  const confirmed = observations.find((item) => item.stage === "confirmed");
  const finalized = observations.find((item) => item.stage === "finalized");

  if (processed?.latencyMsFromSubmitted !== undefined && confirmed?.latencyMsFromSubmitted !== undefined) {
    pushBounded(telemetry.recentProcessedToConfirmedMs, confirmed.latencyMsFromSubmitted - processed.latencyMsFromSubmitted);
  }

  if (confirmed?.latencyMsFromSubmitted !== undefined && finalized?.latencyMsFromSubmitted !== undefined) {
    pushBounded(telemetry.recentConfirmedToFinalizedMs, finalized.latencyMsFromSubmitted - confirmed.latencyMsFromSubmitted);
  }
}

export function average(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((total, value) => total + value, 0) / values.length);
}

function pushBounded(values: number[], value: number, limit = 30): void {
  values.push(value);
  if (values.length > limit) values.shift();
}

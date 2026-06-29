import type { Commitment, PublicKey, TransactionSignature } from "@solana/web3.js";

export type RunMode = "dry-run" | "submit" | "fault-injection";

export type LifecycleStage = "submitted" | "processed" | "confirmed" | "finalized" | "failed";

export type FailureClassification =
  | "expired_blockhash"
  | "fee_too_low"
  | "compute_exceeded"
  | "bundle_failure"
  | "leader_skipped"
  | "simulation_failure"
  | "stream_timeout"
  | "unknown";

export interface LeaderWindow {
  currentSlot: number;
  leaderSlot: number;
  slotsUntilLeader: number;
  leaderIdentity?: string;
  source: "yellowstone" | "rpc" | "simulated";
  observedAt: string;
}

export interface TipQuote {
  lamports: number;
  source: "jito_tip_floor" | "fallback_simulated";
  percentile?: number;
  landedTips25th?: number;
  landedTips50th?: number;
  landedTips75th?: number;
  landedTips95th?: number;
  emaLandingLatencyMs?: number;
  congestionScore: number;
  observedAt: string;
  reasoning: string;
}

export interface StageObservation {
  stage: LifecycleStage;
  commitment?: Commitment;
  slot?: number;
  signature?: TransactionSignature;
  timestamp: string;
  latencyMsFromSubmitted?: number;
  error?: string;
}

export interface FailureObservation {
  classification: FailureClassification;
  rawError: string;
  slot?: number;
  timestamp: string;
}

export interface AgentDecision {
  action: "retry" | "abort" | "increase_tip" | "refresh_blockhash_and_retry" | "hold";
  tipLamports?: number;
  holdSlots?: number;
  reason: string;
  confidence: number;
  model: string;
  inputs: Record<string, unknown>;
}

export interface BundleAttempt {
  runId: string;
  attemptId: string;
  bundleId?: string;
  mode: RunMode;
  payer: string;
  tipAccount?: string;
  tipLamports: number;
  signatures: string[];
  blockhash: string;
  lastValidBlockHeight: number;
  submissionSlot?: number;
  leaderWindow?: LeaderWindow;
  submittedAt?: string;
  observations: StageObservation[];
  failure?: FailureObservation;
  agentDecision?: AgentDecision;
}

export interface RuntimeTelemetry {
  currentSlot?: number;
  recentProcessedToConfirmedMs: number[];
  recentConfirmedToFinalizedMs: number[];
  streamHealthy: boolean;
  skippedLeaderSlots: number;
}

export interface BuiltBundle {
  transactions: VersionedTransactionLike[];
  signatures: string[];
  tipAccount: PublicKey;
  tipLamports: number;
  blockhash: string;
  lastValidBlockHeight: number;
}

export interface VersionedTransactionLike {
  serialize(): Uint8Array;
  signatures?: Uint8Array[];
}

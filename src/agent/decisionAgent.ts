import OpenAI from "openai";
import type { AgentDecision, BundleAttempt, FailureClassification, RuntimeTelemetry, TipQuote } from "../types.js";
import { average } from "../lifecycle/metrics.js";

export interface DecisionAgentInput {
  failure: FailureClassification;
  rawError: string;
  lastAttempt: BundleAttempt;
  telemetry: RuntimeTelemetry;
  latestTipQuote: TipQuote;
}

export interface TipDecisionInput {
  telemetry: RuntimeTelemetry;
  quote: TipQuote;
  leaderSlotsUntilSubmission: number;
}

export class DecisionAgent {
  private readonly openai?: OpenAI;

  constructor(
    private readonly model: string,
    apiKey?: string
  ) {
    this.openai = apiKey ? new OpenAI({ apiKey }) : undefined;
  }

  async decideTip(input: TipDecisionInput): Promise<AgentDecision> {
    if (this.openai) {
      const decision = await this.callModel("tip_intelligence", input);
      if (decision) return decision;
    }

    const processedToConfirmedMs = average(input.telemetry.recentProcessedToConfirmedMs);
    const multiplier = input.leaderSlotsUntilSubmission <= 2 ? 1.2 : 1;
    const congestionMultiplier = processedToConfirmedMs > 1_500 ? 1.35 : processedToConfirmedMs > 700 ? 1.15 : 1;
    const tipLamports = Math.ceil(input.quote.lamports * multiplier * congestionMultiplier);

    return {
      action: "increase_tip",
      tipLamports,
      reason: `Local agent selected ${tipLamports} lamports from live quote ${input.quote.lamports}; processed->confirmed avg=${processedToConfirmedMs}ms and slotsUntilLeader=${input.leaderSlotsUntilSubmission}.`,
      confidence: 0.72,
      model: "local-heuristic-agent",
      inputs: summarizeTipInputs(input)
    };
  }

  async decideRetry(input: DecisionAgentInput): Promise<AgentDecision> {
    if (this.openai) {
      const decision = await this.callModel("failure_reasoning", input);
      if (decision) return decision;
    }

    switch (input.failure) {
      case "expired_blockhash":
        return {
          action: "refresh_blockhash_and_retry",
          tipLamports: Math.ceil(input.latestTipQuote.lamports * 1.1),
          reason: "The failure matches blockhash expiry, so the next attempt must rebuild with a processed blockhash and reprice the tip from current Jito data.",
          confidence: 0.9,
          model: "local-heuristic-agent",
          inputs: summarizeRetryInputs(input)
        };
      case "fee_too_low":
      case "bundle_failure":
        return {
          action: "retry",
          tipLamports: Math.ceil(input.latestTipQuote.lamports * 1.35),
          reason: `The failure classification is ${input.failure}; retrying with a higher live-derived tip improves auction priority without hardcoding a fixed value.`,
          confidence: 0.77,
          model: "local-heuristic-agent",
          inputs: summarizeRetryInputs(input)
        };
      case "compute_exceeded":
      case "simulation_failure":
        return {
          action: "abort",
          reason: `The failure classification is ${input.failure}; retrying the same message would waste slots until compute or instruction data changes.`,
          confidence: 0.84,
          model: "local-heuristic-agent",
          inputs: summarizeRetryInputs(input)
        };
      case "leader_skipped":
      case "stream_timeout":
        return {
          action: "hold",
          holdSlots: 2,
          tipLamports: input.latestTipQuote.lamports,
          reason: `The failure classification is ${input.failure}; holding briefly avoids resubmitting into an unhealthy leader window.`,
          confidence: 0.68,
          model: "local-heuristic-agent",
          inputs: summarizeRetryInputs(input)
        };
      default:
        return {
          action: "retry",
          tipLamports: Math.ceil(input.latestTipQuote.lamports * 1.2),
          reason: "The raw error is ambiguous, so the agent retries once with a modest live-derived tip increase and refreshed transaction state.",
          confidence: 0.55,
          model: "local-heuristic-agent",
          inputs: summarizeRetryInputs(input)
        };
    }
  }

  private async callModel(kind: "failure_reasoning" | "tip_intelligence", input: unknown): Promise<AgentDecision | undefined> {
    if (!this.openai) return undefined;

    const response = await this.openai.responses.create({
      model: this.model,
      input: [
        {
          role: "system",
          content: [
            {
              type: "input_text",
              text: "You are the operational AI inside a Solana transaction infrastructure stack. Return only compact JSON matching { action, tipLamports?, holdSlots?, reason, confidence }. Use live inputs; do not invent state."
            }
          ]
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: JSON.stringify({ kind, input })
            }
          ]
        }
      ]
    });

    const text = response.output_text.trim();
    const parsed = JSON.parse(text) as Partial<AgentDecision>;
    if (!parsed.action || !parsed.reason || typeof parsed.confidence !== "number") {
      throw new Error(`Agent returned invalid decision: ${text}`);
    }

    return {
      action: parsed.action,
      tipLamports: parsed.tipLamports,
      holdSlots: parsed.holdSlots,
      reason: parsed.reason,
      confidence: parsed.confidence,
      model: this.model,
      inputs: kind === "tip_intelligence"
        ? summarizeTipInputs(input as TipDecisionInput)
        : summarizeRetryInputs(input as DecisionAgentInput)
    };
  }
}

function summarizeTipInputs(input: TipDecisionInput): Record<string, unknown> {
  return {
    quote: input.quote,
    leaderSlotsUntilSubmission: input.leaderSlotsUntilSubmission,
    telemetry: {
      currentSlot: input.telemetry.currentSlot,
      streamHealthy: input.telemetry.streamHealthy,
      skippedLeaderSlots: input.telemetry.skippedLeaderSlots,
      recentProcessedToConfirmedMs: input.telemetry.recentProcessedToConfirmedMs.slice(-5),
      recentConfirmedToFinalizedMs: input.telemetry.recentConfirmedToFinalizedMs.slice(-5)
    }
  };
}

function summarizeRetryInputs(input: DecisionAgentInput): Record<string, unknown> {
  return {
    failure: input.failure,
    rawError: input.rawError,
    latestTipQuote: input.latestTipQuote,
    telemetry: {
      currentSlot: input.telemetry.currentSlot,
      streamHealthy: input.telemetry.streamHealthy,
      skippedLeaderSlots: input.telemetry.skippedLeaderSlots,
      recentProcessedToConfirmedMs: input.telemetry.recentProcessedToConfirmedMs.slice(-5),
      recentConfirmedToFinalizedMs: input.telemetry.recentConfirmedToFinalizedMs.slice(-5)
    },
    lastAttempt: {
      attemptId: input.lastAttempt.attemptId,
      bundleId: input.lastAttempt.bundleId,
      mode: input.lastAttempt.mode,
      tipLamports: input.lastAttempt.tipLamports,
      submissionSlot: input.lastAttempt.submissionSlot,
      blockhash: input.lastAttempt.blockhash,
      lastValidBlockHeight: input.lastAttempt.lastValidBlockHeight,
      failure: input.lastAttempt.failure,
      stages: input.lastAttempt.observations.map((item) => ({
        stage: item.stage,
        slot: item.slot,
        latencyMsFromSubmitted: item.latencyMsFromSubmitted,
        error: item.error
      }))
    }
  };
}

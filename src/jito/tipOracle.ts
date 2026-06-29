import type { RuntimeTelemetry, TipQuote } from "../types.js";
import { average } from "../lifecycle/metrics.js";
import { nowIso } from "../util/time.js";

interface JitoTipFloorRow {
  time?: string;
  landed_tips_25th_percentile?: number;
  landed_tips_50th_percentile?: number;
  landed_tips_75th_percentile?: number;
  landed_tips_95th_percentile?: number;
  ema_landed_tips_50th_percentile?: number;
}

export class TipOracle {
  constructor(private readonly tipFloorUrl: string) {}

  async quote(telemetry: RuntimeTelemetry, target: "economy" | "balanced" | "aggressive" = "balanced"): Promise<TipQuote> {
    try {
      const row = await this.fetchLatest();
      const congestionScore = calculateCongestionScore(telemetry);
      const percentile = choosePercentile(target, congestionScore);
      const solTip = percentile === 95
        ? row.landed_tips_95th_percentile
        : percentile === 75
          ? row.landed_tips_75th_percentile
          : row.landed_tips_50th_percentile;

      const lamports = Math.max(1_000, Math.ceil((solTip ?? row.ema_landed_tips_50th_percentile ?? 0.00001) * 1_000_000_000));

      return {
        lamports,
        source: "jito_tip_floor",
        percentile,
        landedTips25th: toLamports(row.landed_tips_25th_percentile),
        landedTips50th: toLamports(row.landed_tips_50th_percentile),
        landedTips75th: toLamports(row.landed_tips_75th_percentile),
        landedTips95th: toLamports(row.landed_tips_95th_percentile),
        emaLandingLatencyMs: average(telemetry.recentProcessedToConfirmedMs),
        congestionScore,
        observedAt: nowIso(),
        reasoning: `Selected p${percentile} from Jito recent landed tips with congestion=${congestionScore}.`
      };
    } catch (error) {
      const congestionScore = calculateCongestionScore(telemetry);
      const lamports = Math.max(1_000, 5_000 + congestionScore * 2_000);
      return {
        lamports,
        source: "fallback_simulated",
        congestionScore,
        observedAt: nowIso(),
        reasoning: `Tip endpoint unavailable (${error instanceof Error ? error.message : String(error)}); using conservative local telemetry fallback for dry/fault mode.`
      };
    }
  }

  private async fetchLatest(): Promise<JitoTipFloorRow> {
    const response = await fetch(this.tipFloorUrl, {
      headers: { accept: "application/json" }
    });
    if (!response.ok) throw new Error(`Jito tip endpoint returned ${response.status}`);
    const payload = await response.json() as JitoTipFloorRow[] | JitoTipFloorRow;
    const rows = Array.isArray(payload) ? payload : [payload];
    const latest = rows.at(-1);
    if (!latest) throw new Error("Jito tip endpoint returned no rows");
    return latest;
  }
}

function choosePercentile(target: "economy" | "balanced" | "aggressive", congestionScore: number): 50 | 75 | 95 {
  if (target === "aggressive" || congestionScore >= 7) return 95;
  if (target === "balanced" || congestionScore >= 4) return 75;
  return 50;
}

function calculateCongestionScore(telemetry: RuntimeTelemetry): number {
  const processedToConfirmed = average(telemetry.recentProcessedToConfirmedMs);
  const latencyScore = Math.min(6, Math.floor(processedToConfirmed / 400));
  const streamPenalty = telemetry.streamHealthy ? 0 : 1;
  const skippedPenalty = Math.min(3, telemetry.skippedLeaderSlots);
  return Math.min(10, latencyScore + streamPenalty + skippedPenalty);
}

function toLamports(sol?: number): number | undefined {
  return sol === undefined ? undefined : Math.ceil(sol * 1_000_000_000);
}

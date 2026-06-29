import type { Connection } from "@solana/web3.js";
import type { LeaderWindow, RuntimeTelemetry } from "../types.js";
import { nowIso } from "../util/time.js";

export async function detectLeaderWindow(
  connection: Connection,
  telemetry: RuntimeTelemetry,
  preferredLeaderIdentity?: string
): Promise<LeaderWindow> {
  const currentSlot = telemetry.currentSlot ?? await connection.getSlot("processed");
  const epochInfo = await connection.getEpochInfo("processed");
  const schedule = await connection.getLeaderSchedule();
  const leaderSlot = findNextLeaderSlot(schedule, currentSlot, preferredLeaderIdentity, epochInfo.absoluteSlot - epochInfo.slotIndex);

  if (leaderSlot) {
    return {
      currentSlot,
      leaderSlot: leaderSlot.slot,
      slotsUntilLeader: leaderSlot.slot - currentSlot,
      leaderIdentity: leaderSlot.identity,
      source: telemetry.currentSlot ? "yellowstone" : "rpc",
      observedAt: nowIso()
    };
  }

  return {
    currentSlot,
    leaderSlot: currentSlot,
    slotsUntilLeader: 0,
    source: telemetry.currentSlot ? "yellowstone" : "rpc",
    observedAt: nowIso()
  };
}

function findNextLeaderSlot(
  schedule: Record<string, number[]> | null,
  currentSlot: number,
  preferredLeaderIdentity?: string,
  firstSlotInEpoch?: number
): { identity: string; slot: number } | undefined {
  if (!schedule) return undefined;
  const candidates: Array<{ identity: string; slot: number }> = [];
  const epochBase = firstSlotInEpoch ?? currentSlot;

  for (const [identity, slots] of Object.entries(schedule)) {
    for (const relativeSlot of slots) {
      const slot = epochBase + relativeSlot;
      if (slot >= currentSlot) candidates.push({ identity, slot });
    }
  }

  const filtered = preferredLeaderIdentity
    ? candidates.filter((item) => item.identity === preferredLeaderIdentity)
    : candidates;

  return filtered.sort((a, b) => a.slot - b.slot)[0];
}

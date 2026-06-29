import { readFile } from "node:fs/promises";
import type { BundleAttempt } from "../src/types.js";

const path = process.argv[2] ?? "logs/lifecycle.jsonl";

const raw = await readFile(path, "utf8");
const attempts = raw
  .split("\n")
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => JSON.parse(line) as BundleAttempt);

const failures = attempts.filter((attempt) => attempt.failure);
const finalized = attempts.filter((attempt) => attempt.observations.some((item) => item.stage === "finalized"));
const deltas = attempts.map((attempt) => {
  const processed = attempt.observations.find((item) => item.stage === "processed")?.latencyMsFromSubmitted;
  const confirmed = attempt.observations.find((item) => item.stage === "confirmed")?.latencyMsFromSubmitted;
  return processed !== undefined && confirmed !== undefined ? confirmed - processed : undefined;
}).filter((value): value is number => value !== undefined);

console.log(JSON.stringify({
  attempts: attempts.length,
  finalized: finalized.length,
  failures: failures.length,
  failureClasses: failures.map((attempt) => attempt.failure?.classification),
  avgProcessedToConfirmedMs: deltas.length ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) : null,
  slots: attempts.map((attempt) => ({
    attemptId: attempt.attemptId,
    submissionSlot: attempt.submissionSlot,
    processedSlot: attempt.observations.find((item) => item.stage === "processed")?.slot,
    confirmedSlot: attempt.observations.find((item) => item.stage === "confirmed")?.slot,
    finalizedSlot: attempt.observations.find((item) => item.stage === "finalized")?.slot
  }))
}, null, 2));

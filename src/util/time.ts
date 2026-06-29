export function nowIso(): string {
  return new Date().toISOString();
}

export function monotonicMs(): number {
  return Number(process.hrtime.bigint() / 1_000_000n);
}

export function elapsedMsSince(startMs: number): number {
  return monotonicMs() - startMs;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

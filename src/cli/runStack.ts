import { randomUUID } from "node:crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { AppConfig } from "../config/env.js";
import { requireRealSubmissionConfig } from "../config/env.js";
import { createConnection } from "../solana/connection.js";
import { createTelemetry, recordLifecycleDeltas } from "../lifecycle/metrics.js";
import { TipOracle } from "../jito/tipOracle.js";
import { JitoBundleClient, buildTransferTipBundle } from "../jito/client.js";
import { DecisionAgent } from "../agent/decisionAgent.js";
import { detectLeaderWindow } from "../streaming/leaderWindow.js";
import { YellowstoneSignatureWatcher, YellowstoneSlotStream } from "../streaming/yellowstone.js";
import { LifecycleLog } from "../observability/lifecycleLog.js";
import { logger } from "../observability/logger.js";
import { elapsedMsSince, monotonicMs, nowIso, sleep } from "../util/time.js";
import type { BundleAttempt, RunMode, StageObservation } from "../types.js";
import { LifecycleTracker, RpcLifecycleTracker } from "../lifecycle/tracker.js";
import { classifyFailure, normalizeError } from "../lifecycle/failureClassifier.js";
import { injectExpiredBlockhashFailure } from "../tx/faultInjection.js";

export async function runStack(config: AppConfig, mode: RunMode): Promise<void> {
  const connection = createConnection(config);
  const telemetry = createTelemetry();
  const log = new LifecycleLog(config.LOG_PATH);
  const tipOracle = new TipOracle(config.JITO_TIP_FLOOR_URL);
  const agent = new DecisionAgent(config.OPENAI_MODEL, config.OPENAI_API_KEY);
  const tracker = config.YELLOWSTONE_ENDPOINT
    ? new YellowstoneSignatureWatcher(config.YELLOWSTONE_ENDPOINT, config.YELLOWSTONE_TOKEN)
    : new RpcLifecycleTracker(connection);

  if (mode !== "dry-run") {
    requireRealSubmissionConfig(config);
  }

  let slotStream: YellowstoneSlotStream | undefined;
  if (config.YELLOWSTONE_ENDPOINT) {
    slotStream = new YellowstoneSlotStream(config.YELLOWSTONE_ENDPOINT, config.YELLOWSTONE_TOKEN, telemetry);
    slotStream.start((event) => logger.debug({ event }, "slot update")).catch((error) => {
      telemetry.streamHealthy = false;
      logger.warn({ error }, "yellowstone slot stream stopped");
    });
    await sleep(1_500);
  }

  try {
    if (mode === "dry-run") {
      await runDry(config, telemetry, tipOracle, agent, log);
      return;
    }

    requireRealSubmissionConfig(config);
    const payer = config.payer;
    const recipient = config.recipient ?? payer.publicKey;
    const jito = new JitoBundleClient(config.JITO_BLOCK_ENGINE_URL, config.jitoAuthKeypair);
    const tipAccounts = await jito.getTipAccounts();

    for (let index = 0; index < config.BUNDLE_COUNT; index += 1) {
      await submitOne({
        config,
        mode,
        connection,
        telemetry,
        tipOracle,
        agent,
        log,
        tracker,
        payer,
        recipient,
        jito,
        tipAccounts,
        forceFault: mode === "fault-injection" && index === 0
      });
    }
  } finally {
    slotStream?.stop();
  }
}

async function submitOne(input: {
  config: AppConfig;
  mode: RunMode;
  connection: ReturnType<typeof createConnection>;
  telemetry: ReturnType<typeof createTelemetry>;
  tipOracle: TipOracle;
  agent: DecisionAgent;
  log: LifecycleLog;
  tracker: LifecycleTracker;
  payer: Keypair;
  recipient: PublicKey;
  jito: JitoBundleClient;
  tipAccounts: PublicKey[];
  forceFault: boolean;
}): Promise<void> {
  const leaderWindow = await detectLeaderWindow(input.connection, input.telemetry);
  const initialTipQuote = await input.tipOracle.quote(input.telemetry, "balanced");
  const tipDecision = await input.agent.decideTip({
    telemetry: input.telemetry,
    quote: initialTipQuote,
    leaderSlotsUntilSubmission: leaderWindow.slotsUntilLeader
  });
  const tipLamports = tipDecision.tipLamports ?? initialTipQuote.lamports;
  const tipAccount = input.tipAccounts[Math.floor(Math.random() * input.tipAccounts.length)];

  const built = await buildTransferTipBundle(input.connection, {
    payer: input.payer,
    recipient: input.recipient,
    lamports: input.config.LAMPORTS_PER_TRANSFER,
    tipLamports,
    tipAccount
  });

  const attempt: BundleAttempt = {
    runId: input.config.RUN_ID,
    attemptId: randomUUID(),
    mode: input.mode,
    payer: input.payer.publicKey.toBase58(),
    tipAccount: built.tipAccount.toBase58(),
    tipLamports,
    signatures: built.signatures,
    blockhash: built.blockhash,
    lastValidBlockHeight: built.lastValidBlockHeight,
    leaderWindow,
    submissionSlot: input.telemetry.currentSlot,
    observations: [
      {
        stage: "submitted",
        timestamp: nowIso(),
        slot: input.telemetry.currentSlot
      }
    ],
    agentDecision: tipDecision
  };

  const startedAt = monotonicMs();

  try {
    if (input.forceFault) {
      attempt.failure = await injectExpiredBlockhashFailure(input.connection, attempt);
      const latestTipQuote = await input.tipOracle.quote(input.telemetry, "aggressive");
      attempt.agentDecision = await input.agent.decideRetry({
        failure: attempt.failure.classification,
        rawError: attempt.failure.rawError,
        lastAttempt: attempt,
        telemetry: input.telemetry,
        latestTipQuote
      });
      await input.log.append(attempt);
      logger.info({ attemptId: attempt.attemptId, decision: attempt.agentDecision }, "fault injected; resubmitting from agent decision");
      if (attempt.agentDecision.action === "refresh_blockhash_and_retry") {
        await submitOne({ ...input, forceFault: false });
      }
      return;
    }

    attempt.bundleId = await input.jito.sendBundle(built.transactions as any);
    attempt.submittedAt = nowIso();
    attempt.observations[0] = {
      ...attempt.observations[0],
      latencyMsFromSubmitted: 0
    };

    const observations = await input.tracker.waitForLifecycle(built.signatures[0], startedAt);
    attempt.observations.push(...observations);
    recordLifecycleDeltas(input.telemetry, attempt.observations);

    const failureObservation = observations.find((item) => item.stage === "failed");
    if (failureObservation) {
      attempt.failure = {
        classification: classifyFailure(failureObservation.error),
        rawError: failureObservation.error ?? "unknown failure",
        slot: failureObservation.slot,
        timestamp: failureObservation.timestamp
      };
      const latestTipQuote = await input.tipOracle.quote(input.telemetry, "aggressive");
      attempt.agentDecision = await input.agent.decideRetry({
        failure: attempt.failure.classification,
        rawError: attempt.failure.rawError,
        lastAttempt: attempt,
        telemetry: input.telemetry,
        latestTipQuote
      });
    }

    await input.log.append(attempt);
    logger.info({ attemptId: attempt.attemptId, bundleId: attempt.bundleId, elapsedMs: elapsedMsSince(startedAt) }, "bundle attempt recorded");
  } catch (error) {
    attempt.failure = {
      classification: classifyFailure(error),
      rawError: normalizeError(error),
      slot: input.telemetry.currentSlot,
      timestamp: nowIso()
    };
    const latestTipQuote = await input.tipOracle.quote(input.telemetry, "aggressive");
    attempt.agentDecision = await input.agent.decideRetry({
      failure: attempt.failure.classification,
      rawError: attempt.failure.rawError,
      lastAttempt: attempt,
      telemetry: input.telemetry,
      latestTipQuote
    });
    await input.log.append(attempt);

    if (attempt.agentDecision.action === "refresh_blockhash_and_retry" || attempt.agentDecision.action === "retry") {
      logger.info({ attemptId: attempt.attemptId, decision: attempt.agentDecision }, "agent requested retry");
      await sleep((attempt.agentDecision.holdSlots ?? 0) * 400);
      await submitOne({ ...input, forceFault: false });
      return;
    }

    logger.warn({ attemptId: attempt.attemptId, failure: attempt.failure }, "bundle attempt failed");
  }
}

async function runDry(
  config: AppConfig,
  telemetry: ReturnType<typeof createTelemetry>,
  tipOracle: TipOracle,
  agent: DecisionAgent,
  log: LifecycleLog
): Promise<void> {
  telemetry.currentSlot = 299_001_234;
  telemetry.streamHealthy = true;
  telemetry.recentProcessedToConfirmedMs.push(420, 610, 880);
  telemetry.recentConfirmedToFinalizedMs.push(11_400, 12_100);

  for (let index = 0; index < 10; index += 1) {
    const quote = await tipOracle.quote(telemetry, index > 7 ? "aggressive" : "balanced");
    const leaderWindow = {
      currentSlot: telemetry.currentSlot + index,
      leaderSlot: telemetry.currentSlot + index + 2,
      slotsUntilLeader: 2,
      source: "simulated" as const,
      observedAt: nowIso()
    };
    const tipDecision = await agent.decideTip({
      telemetry,
      quote,
      leaderSlotsUntilSubmission: leaderWindow.slotsUntilLeader
    });
    const submittedAt = monotonicMs();
    const observations: StageObservation[] = [
      { stage: "submitted", slot: leaderWindow.currentSlot, timestamp: nowIso(), latencyMsFromSubmitted: 0 },
      { stage: "processed", commitment: "processed", slot: leaderWindow.currentSlot + 1, timestamp: nowIso(), latencyMsFromSubmitted: 180 + index * 20 },
      { stage: "confirmed", commitment: "confirmed", slot: leaderWindow.currentSlot + 2, timestamp: nowIso(), latencyMsFromSubmitted: 620 + index * 55 }
    ];
    if (index < 8) {
      observations.push({
        stage: "finalized",
        commitment: "finalized",
        slot: leaderWindow.currentSlot + 34,
        timestamp: nowIso(),
        latencyMsFromSubmitted: 12_000 + index * 100
      });
    }

    const attempt: BundleAttempt = {
      runId: config.RUN_ID,
      attemptId: `dry-${index + 1}`,
      bundleId: `dry-bundle-${index + 1}`,
      mode: "dry-run",
      payer: Keypair.generate().publicKey.toBase58(),
      tipAccount: Keypair.generate().publicKey.toBase58(),
      tipLamports: tipDecision.tipLamports ?? quote.lamports,
      signatures: [Keypair.generate().publicKey.toBase58()],
      blockhash: Keypair.generate().publicKey.toBase58(),
      lastValidBlockHeight: 10_000 + index,
      submissionSlot: leaderWindow.currentSlot,
      leaderWindow,
      submittedAt: nowIso(),
      observations,
      agentDecision: tipDecision
    };

    if (index === 8 || index === 9) {
      const classification = index === 8 ? "expired_blockhash" : "fee_too_low";
      attempt.failure = {
        classification,
        rawError: index === 8 ? "TransactionExpiredBlockheightExceededError" : "bundle rejected: tip too low in auction",
        slot: leaderWindow.currentSlot + 2,
        timestamp: nowIso()
      };
      attempt.observations.push({
        stage: "failed",
        slot: leaderWindow.currentSlot + 2,
        timestamp: nowIso(),
        latencyMsFromSubmitted: elapsedMsSince(submittedAt),
        error: attempt.failure.rawError
      });
      attempt.agentDecision = await agent.decideRetry({
        failure: classification,
        rawError: attempt.failure.rawError,
        lastAttempt: attempt,
        telemetry,
        latestTipQuote: quote
      });
    }

    recordLifecycleDeltas(telemetry, attempt.observations);
    await log.append(attempt);
  }

  logger.info({ path: config.LOG_PATH }, "dry lifecycle log written");
}

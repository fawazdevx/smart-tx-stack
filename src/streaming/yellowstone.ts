import { createRequire } from "node:module";
import type { SubscribeRequest } from "@triton-one/yellowstone-grpc";
import bs58 from "bs58";
import type { RuntimeTelemetry, StageObservation } from "../types.js";
import { elapsedMsSince, monotonicMs, nowIso } from "../util/time.js";
import { logger } from "../observability/logger.js";

type YellowstoneClient = {
  subscribe(): Promise<NodeJS.EventEmitter & {
    write(request: SubscribeRequest, callback: (error?: Error | null) => void): void;
  }>;
};

type YellowstoneClientConstructor = new (
  endpoint: string,
  token: string | undefined,
  channelOptions?: Record<string, unknown>
) => YellowstoneClient;

const require = createRequire(import.meta.url);
const yellowstoneModule = require("@triton-one/yellowstone-grpc") as {
  default?: YellowstoneClientConstructor;
  CommitmentLevel?: { PROCESSED: number; CONFIRMED: number; FINALIZED: number };
  txErrDecode?: { decode(buf: Uint8Array): unknown };
};
const YellowstoneGrpcClient = yellowstoneModule.default ?? yellowstoneModule as unknown as YellowstoneClientConstructor;
const processedCommitment = yellowstoneModule.CommitmentLevel?.PROCESSED ?? 0;
const confirmedCommitment = yellowstoneModule.CommitmentLevel?.CONFIRMED ?? 1;
const finalizedCommitment = yellowstoneModule.CommitmentLevel?.FINALIZED ?? 2;

export interface SlotEvent {
  slot: number;
  parent?: number;
  status?: string;
  timestamp: string;
}

export type SlotHandler = (event: SlotEvent) => void;

export class YellowstoneSlotStream {
  private client?: YellowstoneClient;
  private stopping = false;

  constructor(
    private readonly endpoint: string,
    private readonly token: string | undefined,
    private readonly telemetry: RuntimeTelemetry
  ) {}

  async start(onSlot: SlotHandler): Promise<void> {
    this.client = new YellowstoneGrpcClient(this.endpoint, this.token, {
      "grpc.max_receive_message_length": 64 * 1024 * 1024
    });

    while (!this.stopping) {
      try {
        await this.consume(onSlot);
      } catch (error) {
        this.telemetry.streamHealthy = false;
        logger.warn({ error }, "yellowstone stream disconnected, reconnecting");
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }

  stop(): void {
    this.stopping = true;
  }

  private async consume(onSlot: SlotHandler): Promise<void> {
    if (!this.client) throw new Error("Yellowstone client not initialized");
    const stream = await this.client.subscribe();

    const request: SubscribeRequest = {
      accounts: {},
      slots: {
        slot_updates: {
          filterByCommitment: false
        }
      },
      transactions: {},
      transactionsStatus: {},
      blocks: {},
      blocksMeta: {},
      entry: {},
      accountsDataSlice: [],
      commitment: processedCommitment,
      ping: undefined
    };

    await new Promise<void>((resolve, reject) => {
      stream.write(request, (error: Error | null | undefined) => {
        if (error) reject(error);
        else resolve();
      });
    });

    this.telemetry.streamHealthy = true;

    await new Promise<void>((resolve, reject) => {
      stream.on("data", (data: any) => {
        const slot = Number(data.slot?.slot ?? data.slots?.slot ?? data.slot);
        if (!Number.isFinite(slot) || slot <= 0) return;
        this.telemetry.currentSlot = slot;
        onSlot({
          slot,
          parent: data.slot?.parent ? Number(data.slot.parent) : undefined,
          status: data.slot?.status,
          timestamp: nowIso()
        });
      });
      stream.on("error", reject);
      stream.on("end", resolve);
      stream.on("close", resolve);
    });
  }
}

export class YellowstoneSignatureWatcher {
  private readonly client: YellowstoneClient;

  constructor(
    private readonly endpoint: string,
    private readonly token: string | undefined
  ) {
    this.client = new YellowstoneGrpcClient(endpoint, token, {
      "grpc.max_receive_message_length": 64 * 1024 * 1024
    });
  }

  async waitForLifecycle(signature: string, submittedAtMs: number, timeoutMs = 90_000): Promise<StageObservation[]> {
    const observations: StageObservation[] = [];
    const started = monotonicMs();

    const processed = await this.waitForCommitment(signature, "processed", processedCommitment, submittedAtMs, timeoutMs);
    observations.push(processed);
    if (processed.stage === "failed") return observations;

    const remainingAfterProcessed = Math.max(1_000, timeoutMs - (monotonicMs() - started));
    const confirmed = await this.waitForCommitment(signature, "confirmed", confirmedCommitment, submittedAtMs, remainingAfterProcessed);
    observations.push(confirmed);
    if (confirmed.stage === "failed") return observations;

    const remainingAfterConfirmed = Math.max(1_000, timeoutMs - (monotonicMs() - started));
    const finalized = await this.waitForCommitment(signature, "finalized", finalizedCommitment, submittedAtMs, remainingAfterConfirmed);
    observations.push(finalized);
    return observations;
  }

  private async waitForCommitment(
    signature: string,
    stage: "processed" | "confirmed" | "finalized",
    commitment: number,
    submittedAtMs: number,
    timeoutMs: number
  ): Promise<StageObservation> {
    const stream = await this.client.subscribe();
    const timeout = setTimeout(() => {
      stream.emit("error", new Error(`stream timeout waiting for ${stage}`));
    }, timeoutMs);

    const request: SubscribeRequest = {
      accounts: {},
      slots: {},
      transactions: {},
      transactionsStatus: {
        by_signature: {
          vote: false,
          failed: undefined,
          signature,
          accountInclude: [],
          accountExclude: [],
          accountRequired: []
        }
      },
      blocks: {},
      blocksMeta: {},
      entry: {},
      accountsDataSlice: [],
      commitment,
      ping: undefined
    };

    try {
      await new Promise<void>((resolve, reject) => {
        stream.write(request, (error: Error | null | undefined) => {
          if (error) reject(error);
          else resolve();
        });
      });

      return await new Promise<StageObservation>((resolve, reject) => {
        stream.on("data", (data: any) => {
          const status = data.transactionStatus;
          if (!status) return;
          const observedSignature = signatureFromBytes(status.signature);
          if (observedSignature !== signature) return;

          const slot = Number(status.slot);
          if (status.err) {
            resolve({
              stage: "failed",
              signature,
              slot,
              timestamp: nowIso(),
              latencyMsFromSubmitted: elapsedMsSince(submittedAtMs),
              error: decodeYellowstoneError(status.err)
            });
            return;
          }

          resolve({
            stage,
            commitment: stage,
            signature,
            slot,
            timestamp: nowIso(),
            latencyMsFromSubmitted: elapsedMsSince(submittedAtMs)
          });
        });
        stream.on("error", reject);
        stream.on("end", () => reject(new Error(`stream ended before ${stage}`)));
        stream.on("close", () => reject(new Error(`stream closed before ${stage}`)));
      });
    } finally {
      clearTimeout(timeout);
      stream.removeAllListeners();
    }
  }
}

function signatureFromBytes(signatureBytes: Uint8Array | Buffer): string {
  return bs58.encode(signatureBytes);
}

function decodeYellowstoneError(error: { err?: Uint8Array } | Uint8Array): string {
  const bytes = error instanceof Uint8Array ? error : error.err;
  if (!bytes) return "yellowstone transaction error";
  try {
    return JSON.stringify(yellowstoneModule.txErrDecode?.decode(bytes) ?? { raw: Buffer.from(bytes).toString("base64") });
  } catch {
    return Buffer.from(bytes).toString("base64");
  }
}

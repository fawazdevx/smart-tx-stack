import "dotenv/config";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { z } from "zod";

const envSchema = z.object({
  SOLANA_CLUSTER: z.enum(["devnet", "mainnet-beta"]).default("devnet"),
  SOLANA_RPC_URL: z.string().url().default("https://api.devnet.solana.com"),
  SOLANA_WS_URL: z.string().url().optional(),
  PAYER_KEYPAIR: z.string().optional(),
  YELLOWSTONE_ENDPOINT: z.string().url().optional(),
  YELLOWSTONE_TOKEN: z.string().optional(),
  JITO_BLOCK_ENGINE_URL: z.string().min(1).default("mainnet.block-engine.jito.wtf"),
  JITO_AUTH_KEYPAIR: z.string().optional(),
  JITO_TIP_FLOOR_URL: z.string().url().default("https://bundles.jito.wtf/api/v1/bundles/tip_floor"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-5-mini"),
  LOG_PATH: z.string().default("logs/lifecycle.jsonl"),
  RUN_ID: z.string().default("local-run"),
  BUNDLE_COUNT: z.coerce.number().int().positive().default(10),
  LAMPORTS_PER_TRANSFER: z.coerce.number().int().positive().default(1000),
  RECIPIENT_PUBKEY: z.string().optional()
});

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig() {
  const parsed = envSchema.parse(process.env);
  const payer = parsed.PAYER_KEYPAIR ? parseKeypair(parsed.PAYER_KEYPAIR) : undefined;
  const jitoAuthKeypair = parsed.JITO_AUTH_KEYPAIR ? parseKeypair(parsed.JITO_AUTH_KEYPAIR) : undefined;
  const recipient = parsed.RECIPIENT_PUBKEY ? new PublicKey(parsed.RECIPIENT_PUBKEY) : undefined;

  return {
    ...parsed,
    payer,
    jitoAuthKeypair,
    recipient
  };
}

export function requireRealSubmissionConfig(config: AppConfig): asserts config is AppConfig & {
  payer: Keypair;
  YELLOWSTONE_ENDPOINT: string;
} {
  const missing: string[] = [];
  if (!config.payer) missing.push("PAYER_KEYPAIR");
  if (!config.YELLOWSTONE_ENDPOINT) missing.push("YELLOWSTONE_ENDPOINT");
  if (missing.length > 0) {
    throw new Error(`Missing required config for real submissions: ${missing.join(", ")}`);
  }
}

function parseKeypair(raw: string): Keypair {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    const bytes = Uint8Array.from(JSON.parse(trimmed) as number[]);
    return Keypair.fromSecretKey(bytes);
  }

  return Keypair.fromSecretKey(bs58.decode(trimmed));
}

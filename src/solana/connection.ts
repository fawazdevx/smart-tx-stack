import { Connection } from "@solana/web3.js";
import type { AppConfig } from "../config/env.js";

export function createConnection(config: AppConfig): Connection {
  return new Connection(config.SOLANA_RPC_URL, {
    commitment: "processed",
    wsEndpoint: config.SOLANA_WS_URL
  });
}

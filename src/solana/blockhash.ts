import type { Connection } from "@solana/web3.js";

export async function getFreshBlockhash(connection: Connection) {
  return connection.getLatestBlockhash("processed");
}

export async function isExpiredBlockhash(connection: Connection, lastValidBlockHeight: number): Promise<boolean> {
  const currentHeight = await connection.getBlockHeight("processed");
  return currentHeight > lastValidBlockHeight;
}

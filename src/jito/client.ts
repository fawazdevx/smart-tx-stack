import { BlockhashWithExpiryBlockHeight, Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { searcherClient } from "jito-ts/dist/sdk/block-engine/searcher.js";
import { Bundle } from "jito-ts/dist/sdk/block-engine/types.js";
import type { SearcherClient } from "jito-ts/dist/sdk/block-engine/searcher.js";
import bs58 from "bs58";
import type { BuiltBundle } from "../types.js";
import { getFreshBlockhash } from "../solana/blockhash.js";

export interface BundleBuildInput {
  payer: Keypair;
  recipient: PublicKey;
  lamports: number;
  tipLamports: number;
  tipAccount: PublicKey;
  blockhash?: BlockhashWithExpiryBlockHeight;
}

export class JitoBundleClient {
  private readonly client: SearcherClient;

  constructor(
    blockEngineUrl: string,
    authKeypair?: Keypair
  ) {
    this.client = searcherClient(blockEngineUrl, authKeypair);
  }

  async getTipAccounts(): Promise<PublicKey[]> {
    const result = await this.client.getTipAccounts();
    if (!result.ok) throw result.error;
    return result.value.map((account) => new PublicKey(account));
  }

  async sendBundle(transactions: VersionedTransaction[]): Promise<string> {
    const bundle = new Bundle(transactions, transactions.length);
    const result = await this.client.sendBundle(bundle);
    if (!result.ok) throw result.error;
    return result.value;
  }
}

export async function buildTransferTipBundle(
  connection: Connection,
  input: BundleBuildInput
): Promise<BuiltBundle> {
  const blockhash = input.blockhash ?? await getFreshBlockhash(connection);
  const transferTx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: input.payer.publicKey,
      recentBlockhash: blockhash.blockhash,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: input.payer.publicKey,
          toPubkey: input.recipient,
          lamports: input.lamports
        })
      ]
    }).compileToV0Message()
  );
  transferTx.sign([input.payer]);

  const tipTx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: input.payer.publicKey,
      recentBlockhash: blockhash.blockhash,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: input.payer.publicKey,
          toPubkey: input.tipAccount,
          lamports: input.tipLamports
        })
      ]
    }).compileToV0Message()
  );
  tipTx.sign([input.payer]);

  return {
    transactions: [transferTx, tipTx],
    signatures: [
      bs58.encode(transferTx.signatures[0]),
      bs58.encode(tipTx.signatures[0])
    ],
    tipAccount: input.tipAccount,
    tipLamports: input.tipLamports,
    blockhash: blockhash.blockhash,
    lastValidBlockHeight: blockhash.lastValidBlockHeight
  };
}

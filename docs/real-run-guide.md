# Real Run Guide

Use this guide for the judged evidence run.

## 1. Get Infrastructure

Request SolInfra/Triton credentials from the bounty sponsor:

- high-performance RPC HTTPS URL
- RPC WebSocket URL if supplied
- Yellowstone gRPC endpoint
- Yellowstone token

Use mainnet for the strongest evidence unless the sponsor confirms devnet is acceptable for final judging.

## 2. Fund the Payer

Create a fresh payer wallet and fund it with enough SOL for:

- 10 transfer transactions
- 10 Jito tip transactions
- retry attempts and failure cases

Keep the key out of GitHub. Put it only in `.env`.

## 3. Configure `.env`

```bash
cp .env.example .env
```

Set:

```bash
SOLANA_CLUSTER=mainnet-beta
SOLANA_RPC_URL=
SOLANA_WS_URL=
PAYER_KEYPAIR=
YELLOWSTONE_ENDPOINT=
YELLOWSTONE_TOKEN=
JITO_BLOCK_ENGINE_URL=mainnet.block-engine.jito.wtf
BUNDLE_COUNT=10
LOG_PATH=logs/lifecycle-mainnet.jsonl
RUN_ID=mainnet-YYYY-MM-DD
```

## 4. Verify Yellowstone Transaction Confirmation

`src/lifecycle/tracker.ts` defines the tracker interface. `src/streaming/yellowstone.ts` implements `YellowstoneSignatureWatcher`, and `src/cli/runStack.ts` selects it automatically when `YELLOWSTONE_ENDPOINT` is configured.

The watcher must emit:

- processed
- confirmed
- finalized
- failed

Each observation includes slot and timestamp.

Before the judged run, confirm your provider accepts the implemented `transactionsStatus.by_signature.signature` filter. If your gateway uses a different filter key, adjust only `YellowstoneSignatureWatcher`; keep the `LifecycleTracker` output shape unchanged.

## 5. Run Fault Injection

```bash
npm run fault-injection
```

Confirm the log contains:

- `failure.classification = expired_blockhash`
- agent action `refresh_blockhash_and_retry`
- a later retry attempt with a new blockhash and repriced tip

## 6. Run 10 Real Bundles

```bash
npm run submit
```

If you need failure cases, reduce tip aggressiveness or use the fault-injection evidence, but clearly label synthetic failures in the submission packet. Real failures score better.

## 7. Summarize Evidence

```bash
npm run summarize-log -- logs/lifecycle-mainnet.jsonl
```

Cross-check:

- at least 10 attempts
- at least 2 failures or one real failure plus one fault-injected failure
- slots are visible on Solana explorers
- signatures are visible
- tips are live-derived from Jito data

## 8. Publish Architecture

Copy `docs/architecture.md` into Notion, Google Docs, or Figma and publish a public URL.

Keep the GitHub repo public and include the architecture URL in the bounty submission.

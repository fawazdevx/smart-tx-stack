# Smart Transaction Stack

Submission project for Superteam Nigeria's **Advanced Infrastructure Challenge - Build a Smart Transaction Stack**.

This repo implements a Solana transaction infrastructure stack with:

- Yellowstone/Geyser slot streaming
- Jito bundle construction and submission
- Dynamic tip calculation from recent Jito tip data
- Lifecycle tracking across submitted, processed, confirmed, and finalized
- Failure classification
- AI-owned tip and retry decisions
- Fault injection for autonomous expired-blockhash recovery
- JSONL lifecycle evidence logs

## Status

The code is structured for a real judged run, but you still need live credentials:

- funded `PAYER_KEYPAIR`
- high-performance `SOLANA_RPC_URL`
- `YELLOWSTONE_ENDPOINT` and token from SolInfra/Triton
- Jito block engine access

Do not submit the generated dry-run logs as bounty evidence. Judges will verify real slots on explorers.

Important: real runs use `YellowstoneSignatureWatcher` automatically when `YELLOWSTONE_ENDPOINT` is configured. `RpcLifecycleTracker` is only a development fallback when no stream endpoint is present, because RPC polling alone does not satisfy the listing.

## Quick Start

```bash
npm install
cp .env.example .env
npm run typecheck
npm run dry-run
npm run summarize-log
```

For a real run:

```bash
npm run submit
```

For the required autonomous retry demonstration:

```bash
npm run fault-injection
```

For the exact production evidence flow, follow `docs/real-run-guide.md`.

## Environment

Required for real submissions:

- `SOLANA_RPC_URL`
- `PAYER_KEYPAIR`
- `YELLOWSTONE_ENDPOINT`
- `YELLOWSTONE_TOKEN`
- `JITO_BLOCK_ENGINE_URL`

Optional:

- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `RECIPIENT_PUBKEY`
- `BUNDLE_COUNT`
- `LOG_PATH`

## Evidence Log

Lifecycle logs are written to `logs/lifecycle.jsonl`.

Each entry includes:

- attempt id
- bundle id
- signatures
- submitted, processed, confirmed, finalized timestamps
- slot numbers
- latency deltas from submission
- tip account
- tip lamports
- blockhash and last valid block height
- failure classification
- AI decision and reasoning

Generate the summary:

```bash
npm run summarize-log
```

## AI Agent Demonstration

The AI layer lives in `src/agent/decisionAgent.ts`.

It owns two operational decisions:

- Tip intelligence: chooses final bundle tip from live Jito tip data, stream health, recent processed-to-confirmed latency, and leader timing.
- Failure reasoning: classifies failed attempts and decides whether to refresh blockhash, increase tip, hold, retry, or abort.

`fault-injection` simulates an expired blockhash failure. The agent observes the failure, reasons that the blockhash must be refreshed, reprices the tip, and triggers autonomous resubmission.

## README Questions

### 1. What does the delta between `processed_at` and `confirmed_at` tell you about network health at the time of submission?

It measures how quickly a transaction moves from being observed in a processed fork to being voted into a confirmed fork. A small delta usually means the leader produced the block normally and validator votes converged quickly. A growing delta suggests congestion, delayed vote propagation, fork churn, skipped/weak leader performance, or RPC/Geyser lag. For this stack, the agent treats a high processed-to-confirmed delta as a signal to increase tip aggression or hold for a better leader window.

### 2. Why should you never use finalized commitment when fetching a blockhash for a time-sensitive transaction?

Finalized blockhashes are rooted much later than processed blockhashes. By the time a finalized blockhash is returned, a large part of its validity window has already been consumed. For a latency-sensitive Jito bundle, that increases the risk of `BlockhashNotFound` or block-height expiry before the bundle lands. Use `processed` for fresh blockhash construction, then track higher commitments after submission.

### 3. What happens to your bundle if the Jito leader skips their slot?

If the scheduled Jito leader skips the slot, the bundle has no block from that leader in which to be included. It can miss the auction window and fail to land even if the transaction itself is valid. The stack should classify this separately from transaction execution failures, refresh the blockhash if needed, reprice the tip from current conditions, and resubmit for a later viable leader window.

## Final Submission Checklist

- Publish `docs/architecture.md` as a public Notion, Google Doc, or Figma URL.
- Confirm your SolInfra/Triton endpoint accepts the implemented Yellowstone `transactionsStatus.signature` filter.
- Run at least 10 real bundle submissions.
- Ensure at least 2 real or fault-injected failure cases are in `logs/lifecycle.jsonl`.
- Keep raw JSONL evidence and a short summary in the README or submission packet.
- Cross-check slots and signatures on a Solana explorer before submitting.

## References

- Jito docs: https://docs.jito.wtf
- Jito TypeScript SDK: https://github.com/jito-labs/jito-ts
- Yellowstone gRPC: https://github.com/rpcpool/yellowstone-grpc
- Triton Yellowstone docs: https://docs.triton.one/project-yellowstone/dragons-mouth-grpc-subscriptions
- Solana RPC docs: https://solana.com/docs/rpc

# Smart Transaction Stack

Solana transaction infrastructure stack for the **Superteam Nigeria Advanced Infrastructure Challenge - Build a Smart Transaction Stack**.

This project is not a smart contract. It is an off-chain transaction stack that observes Solana in real time, builds Jito bundles, submits them into the block engine, tracks their lifecycle across commitment levels, classifies failures, and lets an AI agent make operational decisions about tips and retries.

## What This Stack Does

The stack runs a controlled bundle submission loop:

1. Streams live slot updates through Yellowstone/Geyser.
2. Detects the current leader window before submission.
3. Fetches live Jito tip accounts.
4. Reads recent Jito landed tip data from `bundles/tip_floor`.
5. Uses an AI decision layer to choose a live-derived tip.
6. Builds a Jito bundle containing a small SOL transfer and a Jito tip transaction.
7. Submits the bundle to the Jito block engine.
8. Confirms landing through Yellowstone transaction-status subscriptions when a Yellowstone endpoint is configured.
9. Records submitted, processed, confirmed, finalized, and failed lifecycle observations.
10. Classifies failures and lets the agent decide whether to refresh blockhash, increase tip, hold, retry, or abort.
11. Writes append-only JSONL evidence for judge verification.

## Bounty Requirement Matrix

| Requirement | Status | Where |
| --- | --- | --- |
| Architecture design document | Included as draft | `docs/architecture.md` |
| Public architecture URL | Builder must publish separately | Notion / Google Docs / Figma |
| Yellowstone/Geyser slot monitoring | Implemented | `src/streaming/yellowstone.ts` |
| Leader window detection | Implemented | `src/streaming/leaderWindow.ts` |
| Jito bundle construction | Implemented | `src/jito/client.ts` |
| Jito bundle submission | Implemented | `src/jito/client.ts` |
| Dynamic tip logic from live data | Implemented | `src/jito/tipOracle.ts`, `src/agent/decisionAgent.ts` |
| No hardcoded production tips | Implemented | tips come from Jito tip floor plus telemetry |
| Lifecycle tracking | Implemented | `src/lifecycle/tracker.ts`, `src/streaming/yellowstone.ts` |
| Timestamps, slots, latency deltas | Implemented | `src/observability/lifecycleLog.ts` |
| Failure classification | Implemented | `src/lifecycle/failureClassifier.ts` |
| Automatic retry handling | Implemented | `src/cli/runStack.ts`, `src/agent/decisionAgent.ts` |
| Blockhash refresh reasoning | Implemented through agent decision | `npm run fault-injection` |
| AI operational decision | Implemented | `src/agent/decisionAgent.ts` |
| Lifecycle log from 10 real bundles | Builder must run with real infra | `logs/lifecycle-mainnet.jsonl` |
| At least 2 failure cases | Builder must collect evidence | real failures or labeled fault injection |
| README questions | Answered below | README Questions |

## Architecture

Core components:

- **CLI Orchestrator**: coordinates run modes, bundle attempts, retries, and logging.
- **Yellowstone Stream Layer**: streams slots and transaction-status updates.
- **Leader Window Detector**: calculates submission timing from current slot and leader schedule.
- **Tip Oracle**: reads Jito recent landed tip percentiles and combines them with local telemetry.
- **AI Decision Agent**: owns tip intelligence and failure-retry decisions.
- **Jito Bundle Client**: fetches tip accounts, signs transactions, and sends bundles.
- **Lifecycle Tracker**: records submitted, processed, confirmed, finalized, and failed stages.
- **Failure Classifier**: maps raw errors to operational classes.
- **JSONL Evidence Logger**: writes judge-auditable lifecycle records.

For diagrams and deeper design notes, see `docs/architecture.md`. The bounty requires this document to be hosted outside GitHub, so publish it as a public Notion, Google Doc, or Figma URL before submitting.

## Project Structure

```text
src/
  agent/              AI tip and retry decision layer
  cli/                run modes and orchestration
  config/             environment loading and validation
  jito/               Jito tip oracle and bundle client
  lifecycle/          commitment tracking, metrics, failure classification
  observability/      JSONL lifecycle logging
  solana/             RPC connection and blockhash helpers
  streaming/          Yellowstone slot and signature watchers
  tx/                 fault injection
docs/
  architecture.md     public architecture document draft
  real-run-guide.md   production evidence runbook
  submission-packet.md bounty submission template
scripts/
  summarize-log.ts    lifecycle evidence summarizer
```

## Prerequisites

- Node.js 20+
- npm
- A funded Solana mainnet payer wallet for final evidence
- High-performance Solana RPC HTTPS endpoint
- RPC WebSocket endpoint if your provider supplies one
- Yellowstone/Geyser gRPC endpoint and token
- Jito block engine access

Dry-run mode does not require real SOL or private infrastructure. Final bounty evidence does.

## Setup

```bash
npm install
cp .env.example .env
npm run typecheck
npm run lint
```

## Environment Variables

Put secrets only in `.env`. Never commit `.env`.

```bash
SOLANA_CLUSTER=mainnet-beta
SOLANA_RPC_URL=YOUR_MAINNET_RPC_HTTPS_URL
SOLANA_WS_URL=YOUR_MAINNET_RPC_WSS_URL

PAYER_KEYPAIR=YOUR_KEYPAIR_JSON_ARRAY_OR_BASE58_SECRET

YELLOWSTONE_ENDPOINT=YOUR_YELLOWSTONE_GRPC_ENDPOINT
YELLOWSTONE_TOKEN=YOUR_YELLOWSTONE_TOKEN

JITO_BLOCK_ENGINE_URL=mainnet.block-engine.jito.wtf
JITO_AUTH_KEYPAIR=

JITO_TIP_FLOOR_URL=https://bundles.jito.wtf/api/v1/bundles/tip_floor

OPENAI_API_KEY=
OPENAI_MODEL=gpt-5-mini

LOG_PATH=logs/lifecycle-mainnet.jsonl
RUN_ID=mainnet-fawaz-001
BUNDLE_COUNT=10
LAMPORTS_PER_TRANSFER=1000
RECIPIENT_PUBKEY=
```

Notes:

- `PAYER_KEYPAIR` accepts a Solana keypair JSON array or a base58 secret key.
- `JITO_BLOCK_ENGINE_URL` is a gRPC target, so it should be `mainnet.block-engine.jito.wtf`, not an `https://` URL.
- `OPENAI_API_KEY` is optional. Without it, the local decision agent still emits explicit reasoning and decisions.
- `RECIPIENT_PUBKEY` is optional. If omitted, the stack sends the small transfer back to the payer.

## Run Modes

### Local Dry Run

Dry run creates a synthetic lifecycle log so you can inspect the evidence format without spending SOL.

```bash
LOG_PATH=logs/dry-run.jsonl npm run dry-run
npm run summarize-log -- logs/dry-run.jsonl
```

Do not submit dry-run logs as final bounty evidence.

### Fault Injection Demo

Fault injection simulates an expired blockhash failure. The agent must detect the failure, reason about the cause, refresh the blockhash path, reprice the tip, and resubmit.

```bash
LOG_PATH=logs/fault-injection-mainnet.jsonl npm run fault-injection
npm run summarize-log -- logs/fault-injection-mainnet.jsonl
```

Expected evidence:

- `failure.classification = expired_blockhash`
- `agentDecision.action = refresh_blockhash_and_retry`
- new attempt with fresh blockhash
- recalculated live-derived tip

### Real Bundle Run

Use this for final bounty evidence after `.env` has real credentials.

```bash
npm run submit
npm run summarize-log -- logs/lifecycle-mainnet.jsonl
```

Final evidence should include at least 10 real bundle attempts and at least 2 failure cases.

## Lifecycle Evidence Format

Each line in the JSONL log is one bundle attempt.

Fields include:

- `runId`
- `attemptId`
- `bundleId`
- `mode`
- `payer`
- `tipAccount`
- `tipLamports`
- `signatures`
- `blockhash`
- `lastValidBlockHeight`
- `submissionSlot`
- `leaderWindow`
- `observations`
- `failure`
- `agentDecision`

Lifecycle observations include:

- stage: `submitted`, `processed`, `confirmed`, `finalized`, or `failed`
- commitment level
- slot number
- timestamp
- latency from submission
- raw error if failed

Summarize evidence:

```bash
npm run summarize-log -- logs/lifecycle-mainnet.jsonl
```

Judges can cross-check slots and signatures on Solana explorers.

## AI Agent Responsibilities

The agent owns real operational decisions, not just sequential function calls.

Implemented decisions:

- **Tip Intelligence**: chooses final tip based on live Jito tip data, stream health, leader timing, and recent processed-to-confirmed latency.
- **Failure Reasoning**: examines classified failures and decides whether to retry, abort, increase tip, hold, or refresh blockhash and retry.

Decision output is written into each lifecycle log entry:

```json
{
  "action": "refresh_blockhash_and_retry",
  "tipLamports": 11000,
  "reason": "The failure matches blockhash expiry...",
  "confidence": 0.9,
  "model": "local-heuristic-agent"
}
```

## Failure Handling

The stack classifies:

- expired blockhash
- fee too low
- compute exceeded
- bundle failure
- leader skipped
- simulation failure
- stream timeout
- unknown

Retry behavior is driven by the agent:

- expired blockhash -> refresh blockhash and retry
- fee too low / bundle failure -> increase live-derived tip and retry
- compute exceeded / simulation failure -> abort
- leader skipped / stream timeout -> hold briefly and retry later
- unknown -> one conservative retry with repriced tip

## Important Judging Notes

- RPC polling alone is not enough for the bounty.
- When `YELLOWSTONE_ENDPOINT` is configured, real runs use `YellowstoneSignatureWatcher` for transaction-status stream confirmation.
- `RpcLifecycleTracker` exists only as a development fallback when no Yellowstone endpoint is configured.
- Production tips are not hardcoded. They come from Jito tip-floor data plus runtime telemetry.
- The architecture document must be public and hosted separately from GitHub.
- Do not publish `.env`, private keys, or payer secrets.

## README Questions

### 1. What does the delta between `processed_at` and `confirmed_at` tell you about network health at the time of submission?

The delta shows how quickly a transaction moves from being observed in a processed fork to being voted into a confirmed fork. A small delta usually means the leader produced the block normally and validator votes converged quickly. A growing delta can indicate congestion, delayed vote propagation, fork churn, skipped or weak leader performance, or stream/provider lag. In this stack, the agent treats a high processed-to-confirmed delta as a congestion signal and may increase tip aggression or hold for a better leader window.

### 2. Why should you never use finalized commitment when fetching a blockhash for a time-sensitive transaction?

Finalized blockhashes are rooted much later than processed blockhashes. By the time a finalized blockhash is returned, a large part of its validity window has already been consumed. For a latency-sensitive Jito bundle, that increases the chance of `BlockhashNotFound` or block-height expiry before the bundle lands. This stack fetches fresh blockhashes with `processed` commitment, then observes higher commitments after submission.

### 3. What happens to your bundle if the Jito leader skips their slot?

If the scheduled Jito leader skips the slot, the bundle has no block from that leader in which to be included. The bundle can miss its auction window even if the transaction is valid. The correct response is to classify it separately from execution failures, refresh the blockhash if needed, reprice the tip from current conditions, and resubmit for a later viable leader window.

## Final Submission Checklist

Before submitting to Superteam:

- Push this project to a public GitHub repository.
- Publish `docs/architecture.md` as a public Notion, Google Doc, or Figma URL.
- Configure real RPC, Yellowstone, Jito, and payer credentials in `.env`.
- Run `npm run fault-injection` and keep the evidence log.
- Run `npm run submit` for at least 10 real bundle submissions.
- Generate summary with `npm run summarize-log -- logs/lifecycle-mainnet.jsonl`.
- Verify real slots and signatures on a Solana explorer.
- Paste the final text from `docs/submission-packet.md`.
- Include GitHub URL, architecture URL, lifecycle evidence, and optional demo video.

## References

- Jito docs: https://docs.jito.wtf
- Jito TypeScript SDK: https://github.com/jito-labs/jito-ts
- Yellowstone gRPC: https://github.com/rpcpool/yellowstone-grpc
- Triton Yellowstone docs: https://docs.triton.one/project-yellowstone/dragons-mouth-grpc-subscriptions
- Solana RPC docs: https://solana.com/docs/rpc

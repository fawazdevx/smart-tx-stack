# Smart Transaction Stack Architecture

Public architecture document draft for Superteam Nigeria's Advanced Infrastructure Challenge.

Publish this content as a public Notion, Google Doc, or Figma board before submission.

## System Goal

The stack observes Solana slots in real time, detects favorable leader windows, constructs Jito bundles with live tip pricing, submits transactions, tracks their lifecycle across commitment levels, classifies failures, and lets an AI agent make retry/tip decisions.

## Components

1. CLI Orchestrator (`src/cli/runStack.ts`)
   - Runs `dry-run`, `submit`, or `fault-injection`.
   - Owns the attempt loop and persists JSONL evidence.

2. Yellowstone Streaming Layer (`src/streaming/yellowstone.ts`)
   - Maintains a Geyser slot stream.
   - Updates current slot telemetry and stream health.
   - Reconnects on disconnection.
   - Provider-specific signature filters should replace the RPC fallback tracker for final judging.

3. Leader Window Detector (`src/streaming/leaderWindow.ts`)
   - Combines live slot telemetry with `getLeaderSchedule`.
   - Produces `currentSlot`, `leaderSlot`, and `slotsUntilLeader`.

4. Tip Oracle (`src/jito/tipOracle.ts`)
   - Reads Jito's recent landed tip percentiles from `bundles/tip_floor`.
   - Combines tip percentiles with local processed-to-confirmed latency and stream health.
   - Produces a per-attempt tip quote, never a production hardcoded value.

5. Jito Bundle Layer (`src/jito/client.ts`)
   - Fetches live Jito tip accounts.
   - Builds signed versioned transactions.
   - Submits bundles through the Jito searcher client.

6. Lifecycle Tracker (`src/lifecycle/tracker.ts`)
   - Tracks submitted, processed, confirmed, finalized, and failed observations.
   - Stores timestamp, slot, signature, and latency from submission.
   - The final run should use Yellowstone subscriptions for confirmation evidence.

7. Failure Classifier (`src/lifecycle/failureClassifier.ts`)
   - Maps raw runtime errors into:
     - expired blockhash
     - fee too low
     - compute exceeded
     - bundle failure
     - leader skipped
     - simulation failure
     - stream timeout

8. AI Decision Agent (`src/agent/decisionAgent.ts`)
   - Owns the operational decision.
   - Modes implemented:
     - Tip intelligence before submission.
     - Failure reasoning for retry decisions.
     - Autonomous blockhash refresh decision in fault injection mode.
   - Uses OpenAI when `OPENAI_API_KEY` is present.
   - Falls back to a local reasoning agent that still emits decisions and rationale.

9. Lifecycle Log (`src/observability/lifecycleLog.ts`)
   - Writes append-only JSONL.
   - Each line is a full bundle attempt record for judge cross-checking.

## Data Flow

1. Yellowstone slot stream updates current slot telemetry.
2. Orchestrator asks leader detector for next submission window.
3. Tip oracle fetches recent landed Jito tip data.
4. Agent decides final tip from quote, slot conditions, and latency history.
5. Bundle builder fetches a processed blockhash and signs transfer plus tip transactions.
6. Jito client submits the bundle.
7. Lifecycle tracker observes commitment progression.
8. Failure classifier labels errors.
9. Agent reasons about retry or abort.
10. Lifecycle log stores evidence for each attempt.

## Failure Handling

- Expired blockhash:
  - Agent chooses `refresh_blockhash_and_retry`.
  - Stack rebuilds transactions with a new processed blockhash.
  - Tip is recalculated from current Jito tip data.

- Fee too low or Jito auction miss:
  - Agent increases the live-derived tip.
  - Stack retries only after rebuilding signatures.

- Compute exceeded:
  - Agent aborts because retrying the same message wastes slot opportunities.

- Leader skipped:
  - Agent holds for a short slot window and retries after stream telemetry improves.

- Stream disconnected:
  - Yellowstone layer marks telemetry unhealthy, reconnects, and the tip agent treats unhealthy stream state as congestion risk.

## Infrastructure Decisions

- Use `processed` blockhashes for time-sensitive bundle construction.
- Track `processed`, `confirmed`, and `finalized` for observability, but do not block submission on finalized.
- Use Jito's live tip floor endpoint and live tip accounts.
- Persist JSONL evidence so every attempt can be audited independently.
- Keep AI decisions outside the transaction builder so deterministic core logic remains testable.

## Diagrams

```mermaid
flowchart LR
  Y[Yellowstone/Geyser Stream] --> T[Runtime Telemetry]
  T --> L[Leader Window Detector]
  T --> O[Tip Oracle]
  J[Jito Tip Floor + Tip Accounts] --> O
  O --> A[AI Decision Agent]
  L --> A
  A --> B[Bundle Builder]
  B --> S[Jito Block Engine]
  S --> C[Lifecycle Tracker]
  Y --> C
  C --> F[Failure Classifier]
  F --> A
  C --> E[JSONL Evidence Log]
```

```mermaid
sequenceDiagram
  participant Stream as Yellowstone Stream
  participant Orch as Orchestrator
  participant Agent as AI Agent
  participant Jito as Jito Block Engine
  participant Log as Lifecycle Log

  Stream->>Orch: slot + leader telemetry
  Orch->>Agent: tip data + slot conditions
  Agent-->>Orch: tip decision and reasoning
  Orch->>Jito: signed bundle
  Jito-->>Orch: bundle id
  Stream->>Orch: processed/confirmed/finalized observations
  Orch->>Log: attempt evidence
  Orch->>Agent: failure context when failed
  Agent-->>Orch: retry/abort/hold decision
```

# Submission Packet

Use this as the bounty submission body.

## Project

Smart Transaction Stack: Solana/Jito bundle infrastructure with Yellowstone streaming, dynamic tip intelligence, transaction lifecycle tracking, failure classification, and AI-owned retry decisions.

## Public Links

- GitHub:
- Architecture document:
- Lifecycle evidence log:
- Demo video:

## What It Does

- Streams live slots through Yellowstone/Geyser.
- Detects leader timing before submission.
- Fetches live Jito tip accounts.
- Prices tips from recent Jito landed tip data and local network telemetry.
- Builds and submits Jito bundles.
- Tracks submitted, processed, confirmed, and finalized lifecycle stages.
- Captures timestamps, slots, and latency deltas.
- Classifies expired blockhash, fee, compute, bundle, skipped-leader, simulation, and stream-timeout failures.
- Uses an AI agent to decide tip changes and retry actions.
- Demonstrates autonomous blockhash-expiry recovery with fault injection.

## Evidence Summary

Paste the output from:

```bash
npm run summarize-log -- logs/lifecycle-mainnet.jsonl
```

## AI Decision Demo

The agent owns failure reasoning and tip intelligence. For the required fault injection:

1. The stack injects an expired blockhash failure.
2. The classifier labels it `expired_blockhash`.
3. The agent reasons that the bundle must be rebuilt with a fresh processed blockhash.
4. The agent recalculates the tip from current Jito tip data.
5. The stack resubmits without a hardcoded retry path.

## README Answers

See `README.md`.

## Notes

The lifecycle evidence is append-only JSONL. Each line contains the bundle id, signatures, commitment progression, slots, timestamps, tip lamports, failure classification, and AI decision rationale.

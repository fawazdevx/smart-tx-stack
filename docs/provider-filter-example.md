# Yellowstone Signature Filter Wiring

Yellowstone providers expose the same Geyser subscription family, but the exact transaction filter names can differ by SDK version and provider gateway.

The repo's `YellowstoneSignatureWatcher` in `src/streaming/yellowstone.ts` subscribes to `transactionsStatus.by_signature.signature` at processed, confirmed, and finalized commitments. If your provider gateway uses a different filter key, adapt that class while preserving the same lifecycle output.

The relevant filter fields are:

- `transactionsStatus`
- `vote: false`
- `failed: false` for landing confirmation and a second failed subscription when collecting failure evidence
- `signature` or account include filters for the submitted transaction signature
- `commitment`: `PROCESSED`, then repeat/advance to `CONFIRMED` and `FINALIZED`

The stack already records lifecycle observations through the `LifecycleTracker` interface, so provider adjustments should stay isolated to the watcher.

Judging note: RPC polling alone is not sufficient for the final submission. Use the RPC tracker only as a local fallback while developing.

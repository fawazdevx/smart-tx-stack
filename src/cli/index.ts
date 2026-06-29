#!/usr/bin/env node
import { loadConfig } from "../config/env.js";
import { runStack } from "./runStack.js";
import type { RunMode } from "../types.js";
import { logger } from "../observability/logger.js";

const mode = (process.argv[2] ?? "dry-run") as RunMode;

if (!["dry-run", "submit", "fault-injection"].includes(mode)) {
  throw new Error(`Unknown mode "${mode}". Use dry-run, submit, or fault-injection.`);
}

const config = loadConfig();

runStack(config, mode)
  .then(() => {
    logger.info({ mode }, "run complete");
  })
  .catch((error) => {
    logger.error({ error }, "run failed");
    process.exitCode = 1;
  });

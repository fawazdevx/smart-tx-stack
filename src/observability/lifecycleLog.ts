import { mkdir, appendFile, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { BundleAttempt } from "../types.js";

export class LifecycleLog {
  constructor(private readonly path: string) {}

  async append(attempt: BundleAttempt): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(attempt)}\n`, "utf8");
  }

  async readAll(): Promise<BundleAttempt[]> {
    const raw = await readFile(this.path, "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as BundleAttempt);
  }
}

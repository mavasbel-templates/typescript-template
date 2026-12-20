#!/usr/bin/env node
// Runs the Stryker mutation gate in a disposable copy of the project under the
// OS temp directory, so in-place mutation and mutants that write files leave
// nothing in the project. Usage: node scripts/mutation.mjs stryker.config.json
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set([".git", "node_modules", "dist", "coverage", "reports", ".stryker-tmp"]);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = process.argv[2];
if (config === undefined) {
  console.error("usage: node scripts/mutation.mjs stryker.config.json");
  process.exit(2);
}

const copy = mkdtempSync(join(tmpdir(), "ts-mutation-"));
let status = 1;
try {
  cpSync(root, copy, { recursive: true, filter: (path) => !SKIP.has(relative(root, path).split(sep)[0]) });
  symlinkSync(join(root, "node_modules"), join(copy, "node_modules"), "dir");
  const bin = (name) => join(copy, "node_modules", ".bin", name);
  // Build inside the copy first so type checking and any built output stay isolated.
  for (const [command, args] of [
    [bin("tsc"), ["-p", "tsconfig.json"]],
    [bin("stryker"), ["run", config]],
  ]) {
    status = spawnSync(command, args, { cwd: copy, stdio: "inherit" }).status ?? 1;
    if (status !== 0) {
      break;
    }
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}
process.exitCode = status;

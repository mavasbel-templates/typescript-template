/**
 * The process entry: bin.ts and start() in process, plus a subprocess smoke
 * of the built CLI (`npm run build` runs before this tier).
 */

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { start } from "../../src/composition.js";
import { useWorkspace } from "./helpers.js";

useWorkspace();

const BIN = fileURLToPath(new URL("../../dist/bin.js", import.meta.url));
const realArgv = process.argv;

afterEach(() => {
  process.argv = realArgv;
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

describe("UC-TS-01 process entry (e2e)", () => {
  it("bin.ts runs the CLI with process.argv and the console", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    process.argv = ["node", "bin", "--name", "Ada"];
    await import("../../src/bin.js");
    expect(log).toHaveBeenCalledWith("Hello, Ada!");
    expect(process.exitCode).toBe(0);
  });

  it("the built CLI greets in a subprocess, using LANG", () => {
    const result = spawnSync(process.execPath, [BIN, "--name", "Ada"], { encoding: "utf8", env: { PATH: process.env["PATH"], LANG: "es_ES.UTF-8" } });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("¡Hola, Ada!\n");
  });
});

describe("UC-TS-N1 process entry (e2e)", () => {
  it("start() writes errors to stderr and sets the exit code", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    process.argv = ["node", "bin", "--name", " "];
    await start();
    expect(error).toHaveBeenCalledWith("error: name must not be empty or blank");
    expect(process.exitCode).toBe(1);
  });

  it("start() drops the node and script arguments", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const saved = process.env["SQL_DATABASE"];
    delete process.env["SQL_DATABASE"];
    process.argv = ["node", "bin", "sql", "query", "select 1 as one"];
    try {
      await start();
    } finally {
      if (saved !== undefined) {
        process.env["SQL_DATABASE"] = saved;
      }
    }
    expect(log).toHaveBeenCalledWith('[{"one":1}]');
    expect(process.exitCode).toBe(0);
  });

  it("the built CLI exits 2 on a missing flag in a subprocess", () => {
    const result = spawnSync(process.execPath, [BIN], { encoding: "utf8", env: { PATH: process.env["PATH"] } });
    expect(result.status).toBe(2);
    // Node versions where node:sqlite is still experimental add a warning line on stderr.
    expect(result.stderr).toContain("error: missing required flag --name <value>\n");
  });
});

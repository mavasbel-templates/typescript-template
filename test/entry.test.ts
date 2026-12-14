import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("UC-TS-01 entry wiring", () => {
  const realArgv: string[] = process.argv;

  beforeEach(() => {
    vi.resetModules();
    process.exitCode = undefined;
  });

  afterEach(() => {
    process.argv = realArgv;
    process.exitCode = undefined;
  });

  it("leaves exitCode unset on success", async () => {
    process.argv = ["node", "typescript-template", "--name", "Ada"];
    const mod = await import("../src/index.js");
    expect(mod.entry(["--name", "Ada"])).toBe(0);
    expect(process.exitCode).toBeUndefined();
  });

  it("sets exitCode on a failing entry", async () => {
    process.argv = ["node", "typescript-template"];
    await import("../src/index.js");
    expect(process.exitCode).toBe(2);
  });
});

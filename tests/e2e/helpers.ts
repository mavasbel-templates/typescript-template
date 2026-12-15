/**
 * e2e helpers: a fresh working directory per test (the composition root
 * resolves its relative defaults against it), the real `main`, and HS256 token signing.
 */

import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { main, type Env } from "../../src/composition.js";

export interface Result {
  code: number;
  out: string[];
  err: string[];
}

export const TOKEN_KEY = "example-hmac-key-not-real";

let workspace = "";

/** Registers per-test setup: a temp directory used as the working directory of `main`, with an empty default store and object root. */
export function useWorkspace(): () => string {
  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), "ts-e2e-"));
    mkdirSync(join(workspace, "data/store"), { recursive: true });
    mkdirSync(join(workspace, "data/objects"), { recursive: true });
  });
  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });
  return () => workspace;
}

export function write(path: string, content: string): void {
  mkdirSync(dirname(join(workspace, path)), { recursive: true });
  writeFileSync(join(workspace, path), content);
}

export async function cli(argv: string[], env: Env = {}): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, env, { out: (line) => out.push(line), err: (line) => err.push(line) }, workspace);
  return { code, out, err };
}

const enc = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

export function sign(header: unknown, claims: unknown, key = TOKEN_KEY): string {
  const input = `${enc(header)}.${enc(claims)}`;
  return `${input}.${createHmac("sha256", key).update(input).digest("base64url")}`;
}

export const segment = enc;

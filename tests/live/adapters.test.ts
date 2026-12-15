/**
 * Live tier: each adapter against its real dependency (file system,
 * node:sqlite on disk, a local node:http server, the system clock).
 */

import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EnvFileSecrets } from "../../src/adapters/envFileSecrets.js";
import { FileObjectStore } from "../../src/adapters/fileObjectStore.js";
import { FileStore } from "../../src/adapters/fileStore.js";
import { FixtureCompletion } from "../../src/adapters/fixtureCompletion.js";
import { HmacJwtVerifier } from "../../src/adapters/hmacJwtVerifier.js";
import { HttpCompletion } from "../../src/adapters/httpCompletion.js";
import { JsonFileLocale } from "../../src/adapters/jsonFileLocale.js";
import { SqliteSql } from "../../src/adapters/sqliteSql.js";
import { SystemClock } from "../../src/adapters/systemClock.js";
import { VaultShapeSecrets } from "../../src/adapters/vaultShapeSecrets.js";
import { Secret } from "../../src/core/secret.js";

const LOCALES = fileURLToPath(new URL("../../locales", import.meta.url));
const FIXTURE = fileURLToPath(new URL("../../fixtures/completions.jsonl", import.meta.url));
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const request = (prompt: string) => ({ model: "example-model", messages: [{ role: "user", content: prompt }], maxTokens: 8 });

let dir: string;
let server: Server;
let base: string;
let lastBody: unknown;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ts-live-"));
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      lastBody = JSON.parse(body) as unknown;
      if (req.url === "/ok") {
        res.end(JSON.stringify({ text: "live", stop_reason: "end_turn", usage: { input_tokens: 2, output_tokens: 1 } }));
      } else if (req.url === "/bad-json") {
        res.end("{");
      } else if (req.url === "/slow") {
        setTimeout(() => res.end("{}"), 500);
      } else {
        res.statusCode = 503;
        res.end("unavailable");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  base = `http://localhost:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

describe("UC-TS-I18N-01 JsonFileLocale on the shipped bundles (live)", () => {
  it("translates in es and en and negotiates POSIX names", () => {
    const locale = new JsonFileLocale(LOCALES);
    expect(locale.translate("greeting", { name: "Ada" }, locale.negotiate(["es_MX.UTF-8"]))).toBe("¡Hola, Ada!");
    expect(locale.translate("greeting", { name: "Ada" }, locale.negotiate(["fr"]))).toBe("Hello, Ada!");
  });
});

describe("UC-TS-I18N-N1 JsonFileLocale (live)", () => {
  it("malformed bundle on disk → 2, missing key → 3", () => {
    const bad = mkdtempSync(join(dir, "locales-"));
    writeFileSync(join(bad, "en.json"), "[1]");
    expect(() => new JsonFileLocale(bad).translate("greeting", {}, "en")).toThrow(expect.objectContaining({ exitCode: 2 }));
    expect(() => new JsonFileLocale(LOCALES).translate("nope", {}, "es")).toThrow(expect.objectContaining({ exitCode: 3 }));
  });
});

describe("UC-TS-STORE-01 FileStore (live)", () => {
  it("round-trips through the real file system with atomic writes", () => {
    const root = mkdtempSync(join(dir, "store-"));
    const store = new FileStore(root);
    store.put("a/b", bytes("1"));
    store.put("a/b", bytes("2"));
    store.put("c", bytes("3"));
    expect(new TextDecoder().decode(store.get("a/b"))).toBe("2");
    expect(store.list("")).toEqual(["a/b", "c"]);
    expect(readdirSync(join(root, "a"))).toEqual(["b"]);
    expect(store.delete("c")).toBe(true);
    expect(store.list("")).toEqual(["a/b"]);
  });
});

describe("UC-TS-STORE-N1 FileStore (live)", () => {
  it("missing root → 3, traversal key → 2", () => {
    expect(() => new FileStore(join(dir, "missing")).list("")).toThrow(expect.objectContaining({ exitCode: 3 }));
    expect(() => new FileStore(dir).put("../escape", bytes("x"))).toThrow(expect.objectContaining({ exitCode: 2 }));
  });
});

describe("UC-TS-SECRETS-01 file-backed secrets (live)", () => {
  it("reads .env and KV-v2 shaped files", () => {
    const env = join(dir, ".env");
    writeFileSync(env, "# c\nexport API_TOKEN='example-token-not-real'\n");
    expect(String(new EnvFileSecrets(env).get("API_TOKEN"))).toBe("exam****");
    const vault = join(dir, "vault.json");
    writeFileSync(vault, JSON.stringify({ "app/db": { data: { data: { pw: "example-pass-not-real" } } } }));
    expect(new VaultShapeSecrets(vault, ["app/db"], () => {}).get("app/db#pw").reveal()).toBe("example-pass-not-real");
  });
});

describe("UC-TS-SECRETS-N1 file-backed secrets (live)", () => {
  it("missing file → 3, malformed line → 2, denied → 4 with audit", () => {
    expect(() => new EnvFileSecrets(join(dir, "none")).get("A")).toThrow(expect.objectContaining({ exitCode: 3 }));
    const env = join(dir, "bad.env");
    writeFileSync(env, "A=1\nbroken line\n");
    expect(() => new EnvFileSecrets(env).get("A")).toThrow(expect.objectContaining({ exitCode: 2, vars: { line: "2" } }));
    const audit = vi.fn();
    expect(() => new VaultShapeSecrets(join(dir, "none"), [], audit).get("app/db#pw")).toThrow(
      expect.objectContaining({ exitCode: 4 }),
    );
    expect(audit).toHaveBeenCalledWith("audit event=secret-denied path=app/db");
  });
});

describe("UC-TS-OBJ-01 FileObjectStore (live)", () => {
  it("writes the body and the sidecar and reads them back", () => {
    const root = mkdtempSync(join(dir, "obj-"));
    const objects = new FileObjectStore(root);
    const etag = objects.putObject("bucket", "k/v.json", bytes("{}"), "application/json");
    expect(readdirSync(join(root, "bucket", "k")).sort()).toEqual(["v.json", "v.json.meta.json"]);
    expect(objects.getObject("bucket", "k/v.json")).toMatchObject({ contentType: "application/json", etag });
  });
});

describe("UC-TS-OBJ-N1 FileObjectStore (live)", () => {
  it("missing object → 3, missing root → 3", () => {
    expect(() => new FileObjectStore(dir).getObject("bucket", "none")).toThrow(expect.objectContaining({ exitCode: 3 }));
    expect(() => new FileObjectStore(join(dir, "missing")).getObject("bucket", "k")).toThrow(
      expect.objectContaining({ exitCode: 3 }),
    );
  });
});

describe("UC-TS-SQL-01 SqliteSql on a database file (live)", () => {
  it("persists rows across connections", () => {
    const path = join(dir, "db.sqlite");
    new SqliteSql(path).execute("create table t (a text)", []);
    expect(new SqliteSql(path).execute("insert into t values (?)", ["x"])).toBe(1);
    expect(new SqliteSql(path).query("select a from t", [])).toEqual([{ a: "x" }]);
  });
});

describe("UC-TS-SQL-N1 SqliteSql (live)", () => {
  it("SQL error → 2, unreachable file → 3", () => {
    expect(() => new SqliteSql(join(dir, "db2.sqlite")).query("select * from none", [])).toThrow(
      expect.objectContaining({ exitCode: 2 }),
    );
    expect(() => new SqliteSql(join(dir, "missing", "db.sqlite")).query("select 1", [])).toThrow(
      expect.objectContaining({ exitCode: 3 }),
    );
  });
});

describe("UC-TS-TOKEN-01 HmacJwtVerifier with the system clock (live)", () => {
  it("accepts a token valid now", () => {
    const now = Math.floor(Date.now() / 1000);
    const enc = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
    const input = `${enc({ alg: "HS256" })}.${enc({ iss: "i", aud: "a", exp: now + 60, nbf: now - 1 })}`;
    const token = `${input}.${createHmac("sha256", "example-hmac-key").update(input).digest("base64url")}`;
    expect(new HmacJwtVerifier(new Secret("example-hmac-key"), "i", "a", new SystemClock()).verify(token)).toMatchObject({
      iss: "i",
    });
  });
});

describe("UC-TS-TOKEN-N1 HmacJwtVerifier with the system clock (live)", () => {
  it("rejects a token that expired a minute ago", () => {
    const now = Math.floor(Date.now() / 1000);
    const enc = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
    const input = `${enc({ alg: "HS256" })}.${enc({ iss: "i", aud: "a", exp: now - 60 })}`;
    const token = `${input}.${createHmac("sha256", "example-hmac-key").update(input).digest("base64url")}`;
    expect(() => new HmacJwtVerifier(new Secret("example-hmac-key"), "i", "a", new SystemClock()).verify(token)).toThrow(
      expect.objectContaining({ exitCode: 4, vars: { reason: "exp" } }),
    );
  });
});

describe("UC-TS-LLM-01 completions (live)", () => {
  it("FixtureCompletion reads the shipped transcript", async () => {
    await expect(new FixtureCompletion(FIXTURE).complete(request("hello"))).resolves.toMatchObject({ stopReason: "end_turn" });
  });

  it("HttpCompletion talks to a local HTTP server", async () => {
    await expect(new HttpCompletion(`${base}/ok`, 2000).complete(request("p"))).resolves.toEqual({
      text: "live",
      stopReason: "end_turn",
      usage: { inputTokens: 2, outputTokens: 1 },
    });
    expect(lastBody).toEqual({ model: "example-model", messages: [{ role: "user", content: "p" }], max_tokens: 8 });
  });
});

describe("UC-TS-LLM-N1 completions (live)", () => {
  it("non-2xx → 3, malformed → 2, timeout → 3, unreachable → 3, no fixture match → 3", async () => {
    await expect(new HttpCompletion(`${base}/down`, 2000).complete(request("p"))).rejects.toMatchObject({
      exitCode: 3,
      vars: { status: "503" },
    });
    await expect(new HttpCompletion(`${base}/bad-json`, 2000).complete(request("p"))).rejects.toMatchObject({ exitCode: 2 });
    await expect(new HttpCompletion(`${base}/slow`, 50).complete(request("p"))).rejects.toMatchObject({
      exitCode: 3,
      key: "error.completion_timeout",
    });
    await expect(new HttpCompletion("http://localhost:1/", 2000).complete(request("p"))).rejects.toMatchObject({
      exitCode: 3,
      key: "error.completion_unreachable",
    });
    await expect(new FixtureCompletion(FIXTURE).complete(request("unknown"))).rejects.toMatchObject({ exitCode: 3 });
  });
});

import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compose } from "@/composition.js";
import { cli, useWorkspace, write } from "@tests/e2e/helpers.js";

const workspace = useWorkspace();
const WIRE = { text: "from http", stop_reason: "end_turn", usage: { input_tokens: 3, output_tokens: 2 } };
const fixtureLine = (prompt: string, text: string): string =>
  JSON.stringify({ prompt, response: { ...WIRE, text, stop_reason: "max_tokens" } });

let server: Server;
let base = "";
let last: { method?: string; headers: IncomingHttpHeaders; body: unknown } = { headers: {}, body: undefined };

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      last = { method: req.method, headers: req.headers, body: JSON.parse(body) as unknown };
      if (req.url === "/ok") {
        res.end(JSON.stringify(WIRE));
      } else if (req.url === "/bad-json") {
        res.end("{");
      } else if (req.url === "/bad-shape") {
        res.end(JSON.stringify({ text: "x" }));
      } else if (req.url === "/slow") {
        setTimeout(() => res.end(JSON.stringify(WIRE)), 400);
      } else {
        res.statusCode = 500;
        res.end("down");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe("UC-TS-SQL-01 sql commands (e2e)", () => {
  it("exec and query with parameters on SQL_DATABASE", async () => {
    const env = { SQL_DATABASE: join(workspace(), "app.sqlite") };
    expect(await cli(["sql", "exec", "create table t (a text, b text)"], env)).toEqual({ code: 0, out: ["0"], err: [] });
    expect((await cli(["sql", "exec", "insert into t values (?, ?), (?, ?)", "x", "1", "y", "2"], env)).out).toEqual(["2"]);
    expect((await cli(["sql", "query", "select a, b from t where a = ?", "y"], env)).out).toEqual(['[{"a":"y","b":"2"}]']);
    expect((await cli(["sql", "query", "select a from t order by a"], env)).out).toEqual(['[{"a":"x"},{"a":"y"}]']);
  });

  it("the default database is in memory", async () => {
    expect((await cli(["sql", "query", "select 1 as one"])).out).toEqual(['[{"one":1}]']);
    expect((await cli(["sql", "exec", "create table t (a)"])).code).toBe(0);
    expect((await cli(["sql", "query", "select * from t"])).code).toBe(2);
  });
});

describe("UC-TS-SQL-N1 sql commands (e2e)", () => {
  it("SQL error → 2; unreachable database → 3; bad arity → 2", async () => {
    expect(await cli(["sql", "query", "select * from missing"])).toEqual({
      code: 2,
      out: [],
      err: ["error: SQL error: no such table: missing"],
    });
    expect((await cli(["sql", "exec", "nonsense"])).code).toBe(2);
    expect(await cli(["sql", "query", "select 1"], { SQL_DATABASE: "missing-dir/db.sqlite" })).toEqual({
      code: 3,
      out: [],
      err: ["error: database unreachable: missing-dir/db.sqlite"],
    });
    for (const argv of [["sql"], ["sql", "query"], ["sql", "exec"], ["sql", "drop", "x"]]) {
      expect((await cli(argv)).err).toEqual([expect.stringMatching(/^error: usage: /)]);
    }
  });
});

describe("UC-TS-LLM-01 complete (e2e)", () => {
  it("answers from the default fixture file and from COMPLETION_FIXTURE", async () => {
    write("fixtures/completions.jsonl", `${fixtureLine("hello", "default fixture")}\n\n  \n${fixtureLine("two", "second")}\n`);
    expect(await cli(["complete", "--prompt", "hello"])).toEqual({ code: 0, out: ["default fixture"], err: [] });
    expect((await cli(["complete", "--prompt", "two"], { COMPLETION_BACKEND: "fixture" })).out).toEqual(["second"]);
    write("f.jsonl", fixtureLine("hello", "custom"));
    expect((await cli(["complete", "--prompt", "hello"], { COMPLETION_FIXTURE: "f.jsonl" })).out).toEqual(["custom"]);
    const response = await compose({}, { out: () => {}, err: () => {} }, workspace()).completion.complete({
      model: "m",
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 1,
    });
    expect(response).toEqual({ text: "default fixture", stopReason: "max_tokens", usage: { inputTokens: 3, outputTokens: 2 } });
    const services = compose({}, { out: () => {}, err: () => {} }, workspace());
    const reply = await services.completion.complete({
      model: "m",
      messages: [{ role: "user", content: "two" }, { role: "assistant", content: "hello" }],
      maxTokens: 1,
    });
    expect(reply.text).toBe("second");
    await expect(
      services.completion.complete({ model: "m", messages: [{ role: "assistant", content: "hello" }], maxTokens: 1 }),
    ).rejects.toMatchObject({ exitCode: 3, key: "error.completion_no_match" });
  });

  it("POSTs JSON to COMPLETION_URL with the model and max tokens", async () => {
    const env = { COMPLETION_BACKEND: "http", COMPLETION_URL: `${base}/ok`, COMPLETION_TIMEOUT_MS: "5000" };
    expect(await cli(["complete", "--prompt", "hi"], env)).toEqual({ code: 0, out: ["from http"], err: [] });
    expect(last.method).toBe("POST");
    expect(last.headers["content-type"]).toBe("application/json");
    expect(last.body).toEqual({ model: "example-model", messages: [{ role: "user", content: "hi" }], max_tokens: 256 });
    await cli(["complete", "--prompt", "hi"], { ...env, COMPLETION_MODEL: "model-2", COMPLETION_TIMEOUT_MS: "50" });
    expect(last.body).toMatchObject({ model: "model-2" });
    const response = await compose(env, { out: () => {}, err: () => {} }, workspace()).completion.complete({
      model: "m",
      messages: [{ role: "user", content: "x" }],
      maxTokens: 1,
    });
    expect(response).toEqual({ text: "from http", stopReason: "end_turn", usage: { inputTokens: 3, outputTokens: 2 } });
  });
});

describe("UC-TS-LLM-N1 complete (e2e)", () => {
  it("fixture: missing file → 3, no match → 3, malformed line → 2", async () => {
    expect(await cli(["complete", "--prompt", "hello"])).toEqual({
      code: 3,
      out: [],
      err: [`error: file missing: ${join(workspace(), "fixtures/completions.jsonl")}`],
    });
    write("fixtures/completions.jsonl", fixtureLine("hello", "x"));
    expect(await cli(["complete", "--prompt", "other"])).toEqual({
      code: 3,
      out: [],
      err: ["error: no completion fixture matches the prompt"],
    });
    const malformed = [
      "{",
      "[]",
      JSON.stringify({ prompt: 1, response: WIRE }),
      JSON.stringify({ prompt: "a" }),
      JSON.stringify({ prompt: "a", response: [] }),
      JSON.stringify({ prompt: "a", response: { ...WIRE, text: 1 } }),
      JSON.stringify({ prompt: "a", response: { ...WIRE, stop_reason: null } }),
      JSON.stringify({ prompt: "a", response: { ...WIRE, usage: null } }),
      JSON.stringify({ prompt: "a", response: { ...WIRE, usage: { input_tokens: "1", output_tokens: 2 } } }),
      JSON.stringify({ prompt: "a", response: { ...WIRE, usage: { input_tokens: 1, output_tokens: "2" } } }),
    ];
    for (const line of malformed) {
      write("fixtures/completions.jsonl", `${fixtureLine("hello", "x")}\n${line}`);
      expect(await cli(["complete", "--prompt", "hello"])).toEqual({
        code: 2,
        out: [],
        err: ["error: malformed completion fixture at line 2"],
      });
    }
  });

  it("http: non-2xx → 3, malformed → 2, timeout → 3, unreachable → 3", async () => {
    const http = (path: string, extra: Record<string, string> = {}) =>
      cli(["complete", "--prompt", "p"], {
        COMPLETION_BACKEND: "http",
        COMPLETION_URL: `${base}${path}`,
        COMPLETION_TIMEOUT_MS: "1000",
        ...extra,
      });
    expect(await http("/down")).toEqual({ code: 3, out: [], err: ["error: completion endpoint returned HTTP 500"] });
    expect(await http("/bad-json")).toEqual({ code: 2, out: [], err: ["error: malformed completion response"] });
    expect(await http("/bad-shape")).toEqual({ code: 2, out: [], err: ["error: malformed completion response"] });
    expect(await http("/slow", { COMPLETION_TIMEOUT_MS: "50" })).toEqual({
      code: 3,
      out: [],
      err: [`error: completion endpoint timed out: ${base}/slow`],
    });
    expect(
      await cli(["complete", "--prompt", "p"], {
        COMPLETION_BACKEND: "http",
        COMPLETION_URL: "http://localhost:1/x",
        COMPLETION_TIMEOUT_MS: "1000",
      }),
    ).toEqual({
      code: 3,
      out: [],
      err: ["error: completion endpoint unreachable: http://localhost:1/x"],
    });
  });

  it("http: missing or empty COMPLETION_URL → 3 in en and es, while a set URL still answers", async () => {
    const timeout = { COMPLETION_TIMEOUT_MS: "1000" };
    const missing = { code: 3, out: [], err: ["error: missing configuration: COMPLETION_URL"] };
    expect(await cli(["complete", "--prompt", "p"], { COMPLETION_BACKEND: "http", ...timeout })).toEqual(missing);
    expect(await cli(["complete", "--prompt", "p"], { COMPLETION_BACKEND: "http", ...timeout, COMPLETION_URL: "" })).toEqual(
      missing,
    );
    const missingEs = { code: 3, out: [], err: ["error: falta la configuración: COMPLETION_URL"] };
    expect(await cli(["complete", "--prompt", "p", "--lang", "es"], { COMPLETION_BACKEND: "http", ...timeout })).toEqual(
      missingEs,
    );
    expect(
      await cli(["complete", "--prompt", "p", "--lang", "es"], {
        COMPLETION_BACKEND: "http",
        ...timeout,
        COMPLETION_URL: "",
      }),
    ).toEqual(missingEs);
    expect(
      await cli(["complete", "--prompt", "p"], { COMPLETION_BACKEND: "http", ...timeout, COMPLETION_URL: `${base}/ok` }),
    ).toEqual({
      code: 0,
      out: ["from http"],
      err: [],
    });
  });

  it("http: missing or empty COMPLETION_TIMEOUT_MS → 3 in en and es, while URL and timeout set still answer", async () => {
    const baseEnv = { COMPLETION_BACKEND: "http", COMPLETION_URL: `${base}/ok` };
    const missing = { code: 3, out: [], err: ["error: missing configuration: COMPLETION_TIMEOUT_MS"] };
    expect(await cli(["complete", "--prompt", "p"], baseEnv)).toEqual(missing);
    expect(await cli(["complete", "--prompt", "p"], { ...baseEnv, COMPLETION_TIMEOUT_MS: "" })).toEqual(missing);
    const missingEs = { code: 3, out: [], err: ["error: falta la configuración: COMPLETION_TIMEOUT_MS"] };
    expect(await cli(["complete", "--prompt", "p", "--lang", "es"], baseEnv)).toEqual(missingEs);
    expect(await cli(["complete", "--prompt", "p", "--lang", "es"], { ...baseEnv, COMPLETION_TIMEOUT_MS: "" })).toEqual(
      missingEs,
    );
    expect(await cli(["complete", "--prompt", "p"], { ...baseEnv, COMPLETION_TIMEOUT_MS: "5000" })).toEqual({
      code: 0,
      out: ["from http"],
      err: [],
    });
  });

  it("invalid timeout, unknown backend and missing --prompt → 2", async () => {
    for (const value of ["0", "01", "abc", "1x", "x1", "-5"]) {
      expect(
        await cli(["complete", "--prompt", "p"], {
          COMPLETION_BACKEND: "http",
          COMPLETION_URL: `${base}/ok`,
          COMPLETION_TIMEOUT_MS: value,
        }),
      ).toEqual({
        code: 2,
        out: [],
        err: [`error: invalid configuration COMPLETION_TIMEOUT_MS=${value}`],
      });
    }
    expect((await cli(["complete", "--prompt", "p"], { COMPLETION_BACKEND: "toString" })).code).toBe(2);
    expect((await cli(["complete"])).err).toEqual([expect.stringMatching(/^error: usage: /)]);
    expect((await cli(["complete", "hello"])).err).toEqual([expect.stringMatching(/^error: usage: /)]);
  });
});

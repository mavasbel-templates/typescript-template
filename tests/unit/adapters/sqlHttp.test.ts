import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpCompletion } from "../../../src/adapters/httpCompletion.js";
import { SqliteSql } from "../../../src/adapters/sqliteSql.js";

const wire = { text: "hi", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 2 } };
const request = { model: "m", messages: [{ role: "user", content: "a" }], maxTokens: 3 };
const URL_ = "http://example.invalid/complete";

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>): ReturnType<typeof vi.fn> {
  const mock = vi.fn(impl);
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("UC-TS-SQL-01 SqliteSql (in-memory database, no I/O)", () => {
  it("executes parameterised statements and returns plain row maps", () => {
    const sql = new SqliteSql(":memory:");
    expect(sql.execute("create table t (a text, b integer)", [])).toBe(0);
    expect(sql.execute("insert into t values (?, ?), (?, ?)", ["x", 1, "y", null])).toBe(2);
    const rows = sql.query("select a, b from t where a = ?", ["x"]);
    expect(rows).toEqual([{ a: "x", b: 1 }]);
    expect(Object.getPrototypeOf(rows[0])).toBe(Object.prototype);
    expect(sql.query("select a from t order by a", [])).toEqual([{ a: "x" }, { a: "y" }]);
  });
});

describe("UC-TS-SQL-N1 SqliteSql", () => {
  it("SQL error → 2 with the reason, unreachable database → 3", () => {
    const sql = new SqliteSql(":memory:");
    expect(() => sql.query("select * from missing", [])).toThrow(
      expect.objectContaining({ exitCode: 2, key: "error.sql_failed", vars: { reason: "no such table: missing" } }),
    );
    expect(() => sql.execute("nonsense", [])).toThrow(expect.objectContaining({ exitCode: 2 }));
    const path = "/nonexistent-dir-for-test/db.sqlite";
    expect(() => new SqliteSql(path).query("select 1", [])).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.database_unreachable", vars: { path } }),
    );
  });
});

describe("UC-TS-LLM-01 HttpCompletion (stubbed fetch)", () => {
  it("POSTs the wire request as JSON with a timeout signal and parses the reply", async () => {
    const mock = stubFetch(async () => new Response(JSON.stringify(wire), { status: 200 }));
    const response = await new HttpCompletion(URL_, 50).complete(request);
    expect(response).toEqual({ text: "hi", stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 2 } });
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(URL_);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({ model: "m", messages: request.messages, max_tokens: 3 });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(init.signal?.aborted).toBe(true);
    stubFetch(async () => new Response(JSON.stringify(wire), { status: 299 }));
    await expect(new HttpCompletion(URL_, 50).complete(request)).resolves.toMatchObject({ text: "hi" });
  });
});

describe("UC-TS-LLM-N1 HttpCompletion (stubbed fetch)", () => {
  const client = new HttpCompletion(URL_, 50);

  it("non-2xx → 3 with the status", async () => {
    for (const status of [300, 404, 500]) {
      stubFetch(async () => new Response("x", { status }));
      await expect(client.complete(request)).rejects.toMatchObject({
        exitCode: 3,
        key: "error.completion_status",
        vars: { status: String(status) },
      });
    }
  });

  it("network error → 3 unreachable, timeout → 3 timeout", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(client.complete(request)).rejects.toMatchObject({
      exitCode: 3,
      key: "error.completion_unreachable",
      vars: { url: URL_ },
    });
    stubFetch(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    await expect(client.complete(request)).rejects.toMatchObject({
      exitCode: 3,
      key: "error.completion_timeout",
      vars: { url: URL_ },
    });
  });

  it("malformed JSON or shape → 2", async () => {
    for (const body of ["{", JSON.stringify({ text: "x" })]) {
      stubFetch(async () => new Response(body, { status: 200 }));
      await expect(client.complete(request)).rejects.toMatchObject({ exitCode: 2, key: "error.completion_malformed" });
    }
  });
});

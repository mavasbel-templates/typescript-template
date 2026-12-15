import { describe, expect, it } from "vitest";
import { fromWire, matchFixture, parseFixture, toWire, type CompletionRequest } from "../../../src/core/completion.js";

const wire = { text: "hi", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 2 } };
const response = { text: "hi", stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 2 } };
const request = (...messages: [string, string][]): CompletionRequest => ({
  model: "example-model",
  messages: messages.map(([role, content]) => ({ role, content })),
  maxTokens: 5,
});

describe("UC-TS-LLM-01 wire format and fixture matching", () => {
  it("maps request and response to and from the wire", () => {
    expect(toWire(request(["user", "p"]))).toEqual({
      model: "example-model",
      messages: [{ role: "user", content: "p" }],
      max_tokens: 5,
    });
    expect(fromWire(wire, "k")).toEqual(response);
  });

  it("parses JSONL (blank lines skipped) and matches the last user message", () => {
    const entries = parseFixture(
      [JSON.stringify({ prompt: "a", response: wire }), "", "  ", JSON.stringify({ prompt: "b", response: { ...wire, text: "B" } })].join(
        "\n",
      ),
    );
    expect(entries).toHaveLength(2);
    expect(matchFixture(entries, request(["user", "a"]))).toEqual(response);
    expect(matchFixture(entries, request(["user", "a"], ["assistant", "x"], ["user", "b"], ["assistant", "a"])).text).toBe("B");
  });
});

describe("UC-TS-LLM-N1 malformed responses and fixtures, no match", () => {
  it("malformed wire response → exit 2 with the given key and vars", () => {
    const bad = [
      null,
      [],
      { ...wire, text: 1 },
      { ...wire, stop_reason: null },
      { ...wire, usage: null },
      { ...wire, usage: { input_tokens: "1", output_tokens: 2 } },
      { ...wire, usage: { input_tokens: 1, output_tokens: "2" } },
    ];
    for (const data of bad) {
      expect(() => fromWire(data, "error.x", { line: "3" })).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.x", vars: { line: "3" } }),
      );
    }
    expect(() => fromWire(null, "error.x")).toThrow(expect.objectContaining({ vars: {} }));
  });

  it("malformed fixture line → exit 2 with the line number", () => {
    const ok = JSON.stringify({ prompt: "a", response: wire });
    for (const line of ["{", "[]", JSON.stringify({ prompt: 1, response: wire }), JSON.stringify({ prompt: "a" })]) {
      expect(() => parseFixture(`${ok}\n${line}`)).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.fixture_malformed", vars: { line: "2" } }),
      );
    }
  });

  it("no matching prompt (or no user message) → exit 3", () => {
    const entries = parseFixture(JSON.stringify({ prompt: "a", response: wire }));
    const missing = expect.objectContaining({ exitCode: 3, key: "error.completion_no_match", vars: {} });
    expect(() => matchFixture(entries, request(["user", "z"]))).toThrow(missing);
    expect(() => matchFixture(entries, request(["assistant", "a"]))).toThrow(missing);
    expect(() => matchFixture(entries, request())).toThrow(missing);
  });
});

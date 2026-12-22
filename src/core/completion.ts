/**
 * LLM-shaped completion request/response and their JSON wire form (pure).
 */

import { BadInputError, MissingError, isRecord, parseJson, type Vars } from "@/core/errors.js";

export interface Message {
  readonly role: string;
  readonly content: string;
}

export interface CompletionRequest {
  readonly model: string;
  readonly messages: readonly Message[];
  readonly maxTokens: number;
}

export interface CompletionResponse {
  readonly text: string;
  readonly stopReason: string;
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number };
}

export function toWire(request: CompletionRequest): unknown {
  return { model: request.model, messages: request.messages, max_tokens: request.maxTokens };
}

/** Wire `{text, stop_reason, usage{input_tokens, output_tokens}}` → response. */
export function fromWire(data: unknown, key: string, vars: Vars = {}): CompletionResponse {
  const usage = isRecord(data) ? data["usage"] : undefined;
  if (
    !isRecord(data) ||
    typeof data["text"] !== "string" ||
    typeof data["stop_reason"] !== "string" ||
    !isRecord(usage) ||
    typeof usage["input_tokens"] !== "number" ||
    typeof usage["output_tokens"] !== "number"
  ) {
    throw new BadInputError(key, vars);
  }
  return {
    text: data["text"],
    stopReason: data["stop_reason"],
    usage: { inputTokens: usage["input_tokens"], outputTokens: usage["output_tokens"] },
  };
}

interface FixtureEntry {
  readonly prompt: string;
  readonly response: CompletionResponse;
}

/** JSONL lines `{"prompt": ..., "response": <wire response>}`; blank lines skipped. */
export function parseFixture(text: string): FixtureEntry[] {
  const entries: FixtureEntry[] = [];
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim() === "") {
      continue;
    }
    const vars = { line: String(index + 1) };
    const data = parseJson(line);
    if (!isRecord(data) || typeof data["prompt"] !== "string") {
      throw new BadInputError("error.fixture_malformed", vars);
    }
    entries.push({ prompt: data["prompt"], response: fromWire(data["response"], "error.fixture_malformed", vars) });
  }
  return entries;
}

/** Matches the last user message against the fixture prompts. */
export function matchFixture(entries: readonly FixtureEntry[], request: CompletionRequest): CompletionResponse {
  const prompt = request.messages.findLast((message) => message.role === "user")?.content;
  const entry = entries.find((candidate) => candidate.prompt === prompt);
  if (entry === undefined) {
    throw new MissingError("error.completion_no_match");
  }
  return entry.response;
}

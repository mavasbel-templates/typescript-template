/** HttpCompletion: generic JSON POST with the global fetch and an AbortSignal timeout. */

import { MissingError, parseJson } from "../core/errors.js";
import { fromWire, toWire, type CompletionRequest, type CompletionResponse } from "../core/completion.js";
import type { CompletionPort } from "../ports/completionPort.js";

export class HttpCompletion implements CompletionPort {
  readonly #url: string;
  readonly #timeoutMs: number;

  constructor(url: string, timeoutMs: number) {
    this.#url = url;
    this.#timeoutMs = timeoutMs;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    let ok: boolean;
    let status: number;
    let body: string;
    try {
      const response = await fetch(this.#url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(toWire(request)),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      ok = response.ok;
      status = response.status;
      body = await response.text();
    } catch (error: unknown) {
      const timedOut = (error as Error).name === "TimeoutError";
      throw new MissingError(timedOut ? "error.completion_timeout" : "error.completion_unreachable", { url: this.#url });
    }
    if (!ok) {
      throw new MissingError("error.completion_status", { status: String(status) });
    }
    return fromWire(parseJson(body), "error.completion_malformed");
  }
}

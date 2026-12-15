/** FixtureCompletion: answers from a JSONL transcript, matched on the last user message. */

import { existsSync, readFileSync } from "node:fs";
import { MissingError } from "../core/errors.js";
import { matchFixture, parseFixture, type CompletionRequest, type CompletionResponse } from "../core/completion.js";
import type { CompletionPort } from "../ports/completionPort.js";

export class FixtureCompletion implements CompletionPort {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    if (!existsSync(this.#path)) {
      throw new MissingError("error.file_missing", { path: this.#path });
    }
    return matchFixture(parseFixture(readFileSync(this.#path, "utf8")), request);
  }
}

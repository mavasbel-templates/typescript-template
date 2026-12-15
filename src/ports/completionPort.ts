/** CompletionPort (LLM-shape): one completion per request. */

import type { CompletionRequest, CompletionResponse } from "../core/completion.js";

export interface CompletionPort {
  complete(request: CompletionRequest): Promise<CompletionResponse>;
}

/** LocalePort: translated messages with `{name}` placeholders. */

import type { Vars } from "../core/errors.js";

export interface LocalePort {
  /** Looks `key` up along the chain of `tag` (exact → base → `en`) and fills the placeholders. */
  translate(key: string, vars: Vars, tag: string): string;
  /** First available tag among the accepted tags, else `en`. */
  negotiate(accepted: readonly string[]): string;
}

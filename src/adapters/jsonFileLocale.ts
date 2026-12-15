/** JsonFileLocale: bundles read from `<dir>/<tag>.json` on every lookup. */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseJson, type Vars } from "../core/errors.js";
import { interpolate, lookup, negotiate, toBundle, type Bundle } from "../core/i18n.js";
import type { LocalePort } from "../ports/localePort.js";

export class JsonFileLocale implements LocalePort {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  #bundle(tag: string): Bundle | undefined {
    const file = join(this.#dir, `${tag}.json`);
    if (!existsSync(file)) {
      return undefined;
    }
    // Stryker disable next-line StringLiteral: with encoding "" readFileSync returns a Buffer and JSON.parse applies ToString, which decodes UTF-8, so the result is identical.
    const text = readFileSync(file, "utf8");
    return toBundle(parseJson(text), tag);
  }

  translate(key: string, vars: Vars, tag: string): string {
    return interpolate(lookup(key, tag, (candidate) => this.#bundle(candidate)), vars);
  }

  negotiate(accepted: readonly string[]): string {
    return negotiate(accepted, (tag) => this.#bundle(tag) !== undefined);
  }
}

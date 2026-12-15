/** MemoryLocale: bundles given as data at construction. */

import type { Vars } from "../core/errors.js";
import { interpolate, lookup, negotiate, type Bundle } from "../core/i18n.js";
import type { LocalePort } from "../ports/localePort.js";

export class MemoryLocale implements LocalePort {
  readonly #bundles: Readonly<Record<string, Bundle>>;

  constructor(bundles: Readonly<Record<string, Bundle>>) {
    this.#bundles = bundles;
  }

  #bundle(tag: string): Bundle | undefined {
    return Object.hasOwn(this.#bundles, tag) ? this.#bundles[tag] : undefined;
  }

  translate(key: string, vars: Vars, tag: string): string {
    return interpolate(lookup(key, tag, (candidate) => this.#bundle(candidate)), vars);
  }

  negotiate(accepted: readonly string[]): string {
    return negotiate(accepted, (tag) => this.#bundle(tag) !== undefined);
  }
}

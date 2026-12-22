/**
 * Locale negotiation, lookup chain and placeholder interpolation (pure).
 * Chain: exact tag → base language → default `en`.
 */

import { BadInputError, MissingError, isRecord, type Vars } from "@/core/errors.js";

export type Bundle = Readonly<Record<string, string>>;
export type BundleFor = (tag: string) => Bundle | undefined;

export const DEFAULT_TAG = "en";

const TAG = /^([a-z]{2,3})(?:-([a-z]{2}))?$/;

/** `es_MX.UTF-8` → [`es-MX`, `es`]; an invalid tag (`C`, `POSIX`, paths) → []. */
export function candidates(raw: string): string[] {
  const match = TAG.exec((raw.split(/[.@]/)[0] as string).replace("_", "-").toLowerCase());
  if (match === null) {
    return [];
  }
  const language = match[1] as string;
  const region = match[2];
  return region === undefined ? [language] : [`${language}-${region.toUpperCase()}`, language];
}

export function chain(raw: string): string[] {
  return [...candidates(raw), DEFAULT_TAG];
}

/** First available candidate of the accepted tags in order, else `en`. */
export function negotiate(accepted: readonly string[], has: (tag: string) => boolean): string {
  for (const tag of accepted.flatMap(candidates)) {
    if (has(tag)) {
      return tag;
    }
  }
  return DEFAULT_TAG;
}

export function lookup(key: string, raw: string, bundleFor: BundleFor): string {
  for (const tag of chain(raw)) {
    const bundle = bundleFor(tag);
    if (bundle !== undefined && Object.hasOwn(bundle, key)) {
      return bundle[key] as string;
    }
  }
  throw new MissingError("error.translation_missing", { key });
}

export function interpolate(template: string, vars: Vars): string {
  return template.replace(/\{(\w+)\}/g, (_whole: string, name: string): string => {
    if (!Object.hasOwn(vars, name)) {
      throw new BadInputError("error.placeholder_missing", { name });
    }
    return vars[name] as string;
  });
}

/** A bundle is a flat JSON object of string values. */
export function toBundle(data: unknown, tag: string): Bundle {
  if (!isRecord(data) || !Object.values(data).every((value) => typeof value === "string")) {
    throw new BadInputError("error.bundle_malformed", { tag });
  }
  return data as Bundle;
}

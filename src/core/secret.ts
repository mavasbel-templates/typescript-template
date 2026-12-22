/**
 * Secret value object and pure parsers for the secrets file formats.
 */

import { BadInputError, DeniedError, MissingError, isRecord } from "@/core/errors.js";

/** First 4 characters + `****` when longer than 8, else `****`. */
export function mask(value: string): string {
  return value.length > 8 ? `${value.slice(0, 4)}****` : "****";
}

/** Masks itself in strings, JSON and `util.inspect`; only `reveal()` returns the value. */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return mask(this.#value);
  }

  toJSON(): string {
    return mask(this.#value);
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `Secret(${mask(this.#value)})`;
  }
}

const LINE = /^(?:export\s+)?([A-Za-z_]\w*)=(.*)$/;

/** `KEY=VALUE` lines, optional `export `, `#` comments, blank lines, quoted values. */
export function parseEnvFile(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const match = LINE.exec(line);
    const value = match === null ? undefined : unquote((match[2] as string).trim());
    if (value === undefined) {
      throw new BadInputError("error.secrets_line_malformed", { line: String(index + 1) });
    }
    values.set((match as RegExpExecArray)[1] as string, value);
  }
  return values;
}

/** Strips one pair of matching quotes; an unbalanced quote → undefined. */
function unquote(value: string): string | undefined {
  const quote = value.charAt(0);
  if (quote !== '"' && quote !== "'") {
    return value;
  }
  return value.length > 1 && value.endsWith(quote) ? value.slice(1, -1) : undefined;
}

/** `<path>#<key>` → [path, key]. */
export function splitSecretName(name: string): [string, string] {
  const hash = name.indexOf("#");
  if (hash < 1 || hash === name.length - 1) {
    throw new BadInputError("error.secret_name_invalid", { name });
  }
  return [name.slice(0, hash), name.slice(hash + 1)];
}

export function checkAllowed(path: string, allowed: readonly string[]): void {
  if (!allowed.includes(path)) {
    throw new DeniedError("error.secret_denied", { path });
  }
}

/** Reads `<path>.data.data.<key>` from a KV-v2-shaped document. */
export function readVaultSecret(document: unknown, path: string, key: string): string {
  if (!isRecord(document)) {
    throw new BadInputError("error.secrets_file_malformed");
  }
  const entry = own(document, path);
  if (entry === undefined) {
    throw new MissingError("error.secret_missing", { name: `${path}#${key}` });
  }
  const data = isRecord(entry) && isRecord(entry["data"]) ? entry["data"]["data"] : undefined;
  if (!isRecord(data)) {
    throw new BadInputError("error.secrets_file_malformed");
  }
  const value = own(data, key);
  if (value === undefined) {
    throw new MissingError("error.secret_missing", { name: `${path}#${key}` });
  }
  if (typeof value !== "string") {
    throw new BadInputError("error.secrets_file_malformed");
  }
  return value;
}

function own(record: Record<string, unknown>, name: string): unknown {
  return Object.hasOwn(record, name) ? record[name] : undefined;
}

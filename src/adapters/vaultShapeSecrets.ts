/** VaultShapeSecrets: a local JSON file shaped like KV-v2 read responses; no network. */

import { existsSync, readFileSync } from "node:fs";
import { MissingError, parseJson } from "../core/errors.js";
import { Secret, checkAllowed, readVaultSecret, splitSecretName } from "../core/secret.js";
import type { SecretsPort } from "../ports/secretsPort.js";

export class VaultShapeSecrets implements SecretsPort {
  readonly #path: string;
  readonly #allowed: readonly string[];
  readonly #audit: (line: string) => void;

  constructor(path: string, allowed: readonly string[], audit: (line: string) => void) {
    this.#path = path;
    this.#allowed = allowed;
    this.#audit = audit;
  }

  /** `name` is `<path>#<key>`; a path outside the allow-list is audited and denied. */
  get(name: string): Secret {
    const [path, key] = splitSecretName(name);
    try {
      checkAllowed(path, this.#allowed);
    } catch (error: unknown) {
      this.#audit(`audit event=secret-denied path=${path}`);
      throw error;
    }
    if (!existsSync(this.#path)) {
      throw new MissingError("error.file_missing", { path: this.#path });
    }
    // Stryker disable next-line StringLiteral: with encoding "" readFileSync returns a Buffer and JSON.parse applies ToString, which decodes UTF-8, so the result is identical.
    const text = readFileSync(this.#path, "utf8");
    const document = parseJson(text);
    return new Secret(readVaultSecret(document, path, key));
  }
}

/** EnvFileSecrets: secrets read from a `.env`-style file on every lookup. */

import { existsSync, readFileSync } from "node:fs";
import { MissingError } from "../core/errors.js";
import { Secret, parseEnvFile } from "../core/secret.js";
import type { SecretsPort } from "../ports/secretsPort.js";

export class EnvFileSecrets implements SecretsPort {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  get(name: string): Secret {
    if (!existsSync(this.#path)) {
      throw new MissingError("error.file_missing", { path: this.#path });
    }
    const value = parseEnvFile(readFileSync(this.#path, "utf8")).get(name);
    if (value === undefined) {
      throw new MissingError("error.secret_missing", { name });
    }
    return new Secret(value);
  }
}

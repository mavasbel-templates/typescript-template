/** SecretsPort: named secrets, returned masked. */

import type { Secret } from "../core/secret.js";

export interface SecretsPort {
  get(name: string): Secret;
}

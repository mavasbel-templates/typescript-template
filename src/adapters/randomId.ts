/** RandomId: identifiers from node:crypto randomUUID. */

import { randomUUID } from "node:crypto";
import type { IdPort } from "../ports/idPort.js";

export class RandomId implements IdPort {
  newId(): string {
    return randomUUID();
  }
}

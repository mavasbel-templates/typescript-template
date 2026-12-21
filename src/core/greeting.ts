/** Pure greeting validation shared by the application service and adapters. */

import { BadInputError } from "./errors.js";

const ID = /^[\w-]+$/;

export function validateGreetingId(id: string): string {
  if (!ID.test(id)) {
    throw new BadInputError("error.id_invalid", { id });
  }
  return id;
}

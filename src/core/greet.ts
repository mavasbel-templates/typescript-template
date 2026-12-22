/**
 * UC-TS-01 greeting; UC-TS-N1 blank name.
 */

import { BlankNameError, type Vars } from "@/core/errors.js";

export type Translate = (key: string, vars: Vars) => string;

export function greet(name: string, translate: Translate): string {
  const trimmed: string = name.trim();
  if (trimmed === "") {
    throw new BlankNameError();
  }
  return translate("greeting", { name: trimmed });
}

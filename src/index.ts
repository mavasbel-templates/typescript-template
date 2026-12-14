#!/usr/bin/env node
/**
 * ts-adapter + ts-composition: concrete entry and single wiring module.
 */

import { BlankNameError, greet } from "./core.js";
import type { Greeter } from "./port.js";

const greeter: Greeter = { greet };

export function parseName(argv: string[]): string | undefined {
  const flag = argv.indexOf("--name");
  if (flag === -1) {
    return undefined;
  }
  return argv[flag + 1];
}

export function main(argv: string[]): number {
  const name = parseName(argv);
  if (name === undefined) {
    console.error("error: missing required flag --name <value>");
    return 2;
  }
  try {
    console.log(greeter.greet(name));
  } catch (error: unknown) {
    if (error instanceof BlankNameError) {
      console.error(`error: ${error.message}`);
      return 1;
    }
    throw error;
  }
  return 0;
}

/** Entry: runs main with the process arguments and applies the exit code. */
export function entry(argv: string[]): number {
  const code: number = main(argv);
  if (code !== 0) {
    process.exitCode = code;
  }
  return code;
}

// Stryker disable next-line MethodExpression: parseName only uses indexOf, so argv vs argv.slice(2) shifts both indices equally and is equivalent.
entry(process.argv.slice(2));

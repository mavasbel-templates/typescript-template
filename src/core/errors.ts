/**
 * Domain errors. Each carries a message key (translated by the CLI), the
 * variables for that message and the process exit code. Variables hold names,
 * paths and line numbers only, never a secret value.
 */

export type Vars = Readonly<Record<string, string>>;

export class AppError extends Error {
  readonly exitCode: number;
  readonly key: string;
  readonly vars: Vars;

  constructor(exitCode: number, key: string, vars: Vars) {
    super(key);
    this.exitCode = exitCode;
    this.key = key;
    this.vars = vars;
  }
}

/** UC-TS-N1: a blank name keeps the gen-1 exit code 1. */
export class BlankNameError extends AppError {
  constructor() {
    super(1, "error.name_blank", {});
  }
}

/** Bad input: invalid key, malformed file or token, missing placeholder. */
export class BadInputError extends AppError {
  constructor(key: string, vars: Vars = {}) {
    super(2, key, vars);
  }
}

/** Missing resource or dependency. */
export class MissingError extends AppError {
  constructor(key: string, vars: Vars = {}) {
    super(3, key, vars);
  }
}

/** Compliance: denied secret path or rejected token. */
export class DeniedError extends AppError {
  constructor(key: string, vars: Vars = {}) {
    super(4, key, vars);
  }
}

/** Parses JSON text; a syntax error yields undefined, which every caller rejects as malformed. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  }
  // Stryker disable next-line BlockStatement: an empty catch block also makes the function return undefined.
  catch {
    return undefined;
  }
}

/** True for a plain JSON object (not null, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

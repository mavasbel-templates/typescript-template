/**
 * ts-core: pure domain. No external imports.
 * UC-TS-01 positive path; UC-TS-N1 typed errors.
 */

export class BlankNameError extends RangeError {
  constructor(message = "name must not be empty or blank") {
    super(message);
    this.name = "BlankNameError";
  }
}

export function greet(name: string): string {
  if (typeof name !== "string") {
    throw new TypeError(`name must be str, got ${typeof name}`);
  }
  const trimmed: string = name.trim();
  if (trimmed === "") {
    throw new BlankNameError();
  }
  return `Hello, ${trimmed}!`;
}

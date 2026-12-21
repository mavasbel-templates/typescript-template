import { describe, expect, it } from "vitest";
import { validateGreetingId } from "../../../src/core/greeting.js";

describe("UC-TS-PERSIST-01 greeting id grammar", () => {
  it("accepts letters, digits, underscores and hyphens", () => {
    for (const id of ["a", "ABC-123_x", "0"]) {
      expect(validateGreetingId(id)).toBe(id);
    }
  });
});

describe("UC-TS-PERSIST-N1 invalid greeting ids", () => {
  it("rejects blank, spaced, slashed and dotted ids with exit 2", () => {
    for (const id of ["", " ", "a b", "a/b", "../x", "a.b"]) {
      expect(() => validateGreetingId(id)).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.id_invalid", vars: { id } }),
      );
    }
  });
});

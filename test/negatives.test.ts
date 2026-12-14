import { describe, expect, it, vi } from "vitest";
import { BlankNameError, greet } from "../src/core.js";
import { main } from "../src/index.js";

describe("UC-TS-N1 negatives", () => {
  it("rejects a non-string with TypeError", () => {
    const coerce = greet as unknown as (value: unknown) => string;
    expect(() => coerce(123)).toThrow(TypeError);
  });

  it("rejects empty and blank names with BlankNameError", () => {
    expect(() => greet("")).toThrow(BlankNameError);
    expect(() => greet("   ")).toThrow(BlankNameError);
  });

  it("main exits 1 on blank name", () => {
    expect(main(["--name", "   "])).toBe(1);
  });

  it("main exits 2 when --name is missing", () => {
    expect(main([])).toBe(2);
  });

  it("main exits 2 when --name has no value", () => {
    expect(main(["--name"])).toBe(2);
  });
});

describe("UC-TS-N1 rethrow of unexpected errors", () => {
  it("rethrows a non-BlankNameError raised while greeting", () => {
    const spy = vi.spyOn(String.prototype, "trim").mockImplementation(() => {
      throw new Error("boom");
    });
    try {
      expect(() => main(["--name", "Ada"])).toThrow("boom");
    } finally {
      spy.mockRestore();
    }
  });
});

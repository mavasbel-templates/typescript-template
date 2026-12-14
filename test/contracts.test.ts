import { describe, expect, it, vi } from "vitest";
import { BlankNameError, greet } from "../src/core.js";
import { main, parseName } from "../src/index.js";

describe("UC-TS-N1 contract messages", () => {
  it("pins the BlankNameError message, name and base class", () => {
    const error = new BlankNameError();
    expect(error.message).toBe("name must not be empty or blank");
    expect(error.name).toBe("BlankNameError");
    expect(error).toBeInstanceOf(RangeError);
    expect(() => greet("  ")).toThrow("name must not be empty or blank");
  });

  it("pins the TypeError message for a non-string", () => {
    const coerce = greet as unknown as (value: unknown) => string;
    expect(() => coerce(123)).toThrow("name must be str, got number");
  });

  it("pins the missing-flag error text on stderr", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(main([])).toBe(2);
      expect(spy).toHaveBeenCalledWith("error: missing required flag --name <value>");
    } finally {
      spy.mockRestore();
    }
  });

  it("pins the blank-name error text on stderr", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(main(["--name", "   "])).toBe(1);
      expect(spy).toHaveBeenCalledWith("error: name must not be empty or blank");
    } finally {
      spy.mockRestore();
    }
  });

  it("parseName finds the flag and its value", () => {
    expect(parseName(["--name", "Ada"])).toBe("Ada");
    expect(parseName(["x", "--name", "Ada"])).toBe("Ada");
    expect(parseName([])).toBeUndefined();
    expect(parseName(["--other"])).toBeUndefined();
  });
});

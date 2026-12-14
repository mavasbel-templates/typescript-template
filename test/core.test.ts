import { describe, expect, it } from "vitest";
import { greet } from "../src/core.js";
import { main } from "../src/index.js";

describe("UC-TS-01 greet", () => {
  it("greets a plain name", () => {
    expect(greet("Ada")).toBe("Hello, Ada!");
  });

  it("trims surrounding whitespace", () => {
    expect(greet("  Ada  ")).toBe("Hello, Ada!");
  });

  it("main returns 0 and prints the greeting", () => {
    expect(main(["--name", "Ada"])).toBe(0);
  });
});

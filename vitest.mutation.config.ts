import { defineConfig } from "vitest/config";

/** Mutation gate: unit and component tests together kill mutants in core, ports and adapters. */
export default defineConfig({
  test: {
    environment: "node",
    include: [
      "tests/unit/**/*.test.ts",
      "tests/component/**/*.test.ts",
    ],
  },
});

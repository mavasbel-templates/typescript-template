import { defineConfig } from "vitest/config";
import { SRC_ALIAS } from "./vitest.shared.ts";

/** Mutation gate: unit and component tests together kill mutants in core, ports and adapters. */
export default defineConfig({
  resolve: { alias: SRC_ALIAS },
  test: {
    environment: "node",
    include: [
      "tests/unit/**/*.test.ts",
      "tests/component/**/*.test.ts",
    ],
  },
});

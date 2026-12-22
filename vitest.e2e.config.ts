import { coverageConfigDefaults, defineConfig } from "vitest/config";
import { SRC_ALIAS } from "./vitest.shared.ts";

/** e2e tier: the real composition root, 100 % over the whole src tree. */
export default defineConfig({
  resolve: { alias: SRC_ALIAS },
  test: {
    include: ["tests/e2e/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [...coverageConfigDefaults.exclude],
      reportsDirectory: "coverage/e2e",
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});

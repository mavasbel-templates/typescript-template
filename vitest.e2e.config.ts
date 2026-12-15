import { coverageConfigDefaults, defineConfig } from "vitest/config";

/** e2e tier: the real composition root, 100 % over the whole src tree. */
export default defineConfig({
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

import { coverageConfigDefaults, defineConfig } from "vitest/config";

/** Unit tier: 100 % over core, ports, application, adapters and persistence. */
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/core/**/*.ts", "src/ports/**/*.ts", "src/application/**/*.ts", "src/adapters/**/*.ts", "src/persistence/**/*.ts"],
      exclude: [...coverageConfigDefaults.exclude],
      reportsDirectory: "coverage/unit",
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});

import { coverageConfigDefaults, defineConfig } from "vitest/config";
import { SRC_ALIAS } from "./vitest.shared.ts";

/** Unit tier: 100 % over core, ports, application, adapters and persistence. */
export default defineConfig({
  resolve: { alias: SRC_ALIAS },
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

import { coverageConfigDefaults, defineConfig } from "vitest/config";
import { SRC_ALIAS } from "./vitest.shared.ts";

/** Component and live tiers (no coverage gate); see vitest.unit.config.ts and vitest.e2e.config.ts. */
export default defineConfig({
  resolve: { alias: SRC_ALIAS },
  test: {
    include: ["tests/component/**/*.test.ts", "tests/live/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [...coverageConfigDefaults.exclude],
    },
  },
});

import { coverageConfigDefaults, defineConfig } from "vitest/config";

/** Component and live tiers (no coverage gate); see vitest.unit.config.ts and vitest.e2e.config.ts. */
export default defineConfig({
  test: {
    include: ["tests/component/**/*.test.ts", "tests/live/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [...coverageConfigDefaults.exclude],
    },
  },
});

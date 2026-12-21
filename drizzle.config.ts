import { defineConfig } from "drizzle-kit";

/** Drizzle Kit config: `npx drizzle-kit generate` writes SQL migrations into `drizzle/`. */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/persistence/schema.ts",
  out: "./drizzle",
});

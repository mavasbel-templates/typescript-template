/** Drizzle schema for the persisted greeting aggregate (SQLite). */

import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const greetings = sqliteTable("greetings", {
  // Stryker disable next-line StringLiteral: text("") sets keyAsName, which resolves to the same database column name as this property key.
  id: text("id").primaryKey(),
  // Stryker disable next-line StringLiteral: text("") sets keyAsName, which resolves to the same database column name as this property key.
  name: text("name").notNull(),
  // Stryker disable next-line StringLiteral: text("") sets keyAsName, which resolves to the same database column name as this property key.
  locale: text("locale").notNull(),
  // Stryker disable next-line StringLiteral: text("") sets keyAsName, which resolves to the same database column name as this property key.
  message: text("message").notNull(),
  createdAt: text("created_at").notNull(),
});

export type GreetingRow = typeof greetings.$inferSelect;
export type NewGreetingRow = typeof greetings.$inferInsert;

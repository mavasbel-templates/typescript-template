#!/usr/bin/env node
// Architecture gate (hexagonal): prints "arch check: ok" or each violation and exits 1.
//  - src/core imports only src/core and never reads process or the clock;
//  - src/ports imports only src/core and src/ports (abstraction types only);
//  - src/application imports only src/core, src/ports and src/application;
//  - src/adapters modules implement exactly one port and never import another adapter, persistence or application;
//  - src/persistence imports core, ports and persistence only, implements at most one port per module;
//  - ORM and HTTP framework imports are allowed only in src/adapters, src/persistence and src/composition.ts;
//  - only src/composition.ts reads process.env.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .map((file) => join(src, file));
const violations = [];
const codeDirs = ["src", "tests", "scripts"];
for (const dir of codeDirs) {
  for (const file of readdirSync(join(root, dir), { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts") || name.endsWith(".mjs") || name.endsWith(".js"))) {
    const text = readFileSync(join(root, dir, file), "utf8");
    if (/\b(?:from|import)\s*\(?\s*["']\./.test(text)) {
      violations.push(`${dir}/${file}: relative import forbidden; use @/ or @tests/ aliases`);
    }
  }
}
const frameworkPackages = ["drizzle-orm", "drizzle-kit", "mongodb", "node:http", "fastify", "express", "@prisma/client", "prisma", "typeorm", "better-sqlite3", "sqlite3"];
const isFrameworkImport = (spec) => frameworkPackages.some((name) => spec === name || spec.startsWith(`${name}/`));

for (const file of files) {
  const text = readFileSync(file, "utf8");
  const name = relative(src, file);
  const layer = name.includes("/") ? name.split("/")[0] : name;
  // Static (`from "x"`), side-effect (`import "x"`) and dynamic (`import("x")`) imports.
  const imports = [...text.matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g)].map((match) => match[1]);
  const internal = imports
    .filter((spec) => spec.startsWith(".") || spec.startsWith("@/"))
    .map((spec) =>
      spec.startsWith("@/")
        ? relative(src, resolve(src, spec.slice(2)))
        : relative(src, resolve(dirname(file), spec)),
    );
  const external = imports.filter((spec) => !spec.startsWith(".") && !spec.startsWith("@/"));
  const fail = (rule) => violations.push(`${name}: ${rule}`);
  if (imports.some((spec) => spec.startsWith("."))) {
    fail("relative imports are forbidden; use @/ aliases");
  }

  if (layer === "core") {
    if (external.length > 0 || internal.some((target) => !target.startsWith("core/"))) {
      fail("core imports only core");
    }
    if (/\bprocess\.|Date\.now|new Date\(/.test(text)) {
      fail("core reads no process state and no clock");
    }
  }
  if (layer === "ports" && (external.length > 0 || internal.some((target) => !target.startsWith("core/") && !target.startsWith("ports/")))) {
    fail("ports import core and ports only");
  }
  if (layer === "application" && (external.length > 0 || internal.some((target) => !target.startsWith("core/") && !target.startsWith("ports/") && !target.startsWith("application/")))) {
    fail("application imports core, ports and application only");
  }
  if (layer === "adapters") {
    if (internal.some((target) => target.startsWith("adapters/") || target.startsWith("persistence/") || target.startsWith("application/"))) {
      fail("adapters never import another adapter, persistence or application");
    }
    if (internal.some((target) => !target.startsWith("core/") && !target.startsWith("ports/"))) {
      fail("adapters import core and ports only");
    }
    if ((text.match(/\bimplements\s+\w+Port\b/g) ?? []).length !== 1) {
      fail("adapter implements exactly one port");
    }
  }
  if (layer === "persistence") {
    if (internal.some((target) => !target.startsWith("core/") && !target.startsWith("ports/") && !target.startsWith("persistence/"))) {
      fail("persistence imports core, ports and persistence only");
    }
    if ((text.match(/\bimplements\s+\w+Port\b/g) ?? []).length > 1) {
      fail("persistence module implements at most one port");
    }
  }
  const allowedFrameworkLayer = layer === "adapters" || layer === "persistence" || name === "composition.ts";
  if (!allowedFrameworkLayer && external.some(isFrameworkImport)) {
    fail("ORM and HTTP framework imports belong only in adapters, persistence and composition");
  }
  if (name !== "composition.ts" && /process\.env/.test(text)) {
    fail("only composition.ts reads process.env");
  }
}

if (violations.length > 0) {
  console.error(violations.join("\n"));
  process.exit(1);
}
console.log(`arch check: ok (${files.length} files)`);

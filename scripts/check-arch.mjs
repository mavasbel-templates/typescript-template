#!/usr/bin/env node
// Architecture gate (hexagonal): prints "arch check: ok" or each violation and exits 1.
//  - src/core imports only src/core and never reads process or the clock;
//  - src/ports imports only src/core;
//  - src/adapters never import another adapter and implement exactly one port;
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

for (const file of files) {
  const text = readFileSync(file, "utf8");
  const name = relative(src, file);
  const layer = name.includes("/") ? name.split("/")[0] : name;
  // Static (`from "x"`), side-effect (`import "x"`) and dynamic (`import("x")`) imports.
  const imports = [...text.matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g)].map((match) => match[1]);
  const internal = imports
    .filter((spec) => spec.startsWith("."))
    .map((spec) => relative(src, resolve(dirname(file), spec)));
  const external = imports.filter((spec) => !spec.startsWith("."));
  const fail = (rule) => violations.push(`${name}: ${rule}`);

  if (layer === "core") {
    if (external.length > 0 || internal.some((target) => !target.startsWith("core/"))) {
      fail("core imports only core");
    }
    if (/\bprocess\.|Date\.now|new Date\(/.test(text)) {
      fail("core reads no process state and no clock");
    }
  }
  if (layer === "ports" && (external.length > 0 || internal.some((target) => !target.startsWith("core/")))) {
    fail("ports import core only");
  }
  if (layer === "adapters") {
    if (internal.some((target) => target.startsWith("adapters/"))) {
      fail("adapters never import other adapters");
    }
    if ((text.match(/\bimplements\s+\w+Port\b/g) ?? []).length !== 1) {
      fail("adapter implements exactly one port");
    }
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

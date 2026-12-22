#!/usr/bin/env node
// Rewrite "@/..." import specifiers emitted by tsc into relative specifiers in dist.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const SPEC = /((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+))(["'])(@\/[^"']+)\2/g;

const files = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter(
  (file) => file.endsWith(".js") || file.endsWith(".d.ts"),
);
for (const file of files) {
  const path = join(dist, file);
  const text = readFileSync(path, "utf8");
  const rewritten = text.replace(SPEC, (match, prefix, quote, spec) => {
    let target = relative(dirname(path), join(dist, spec.slice(2))).replaceAll("\\", "/");
    if (!target.startsWith(".")) {
      target = `./${target}`;
    }
    return `${prefix}${quote}${target}${quote}`;
  });
  if (rewritten !== text) {
    writeFileSync(path, rewritten);
  }
}

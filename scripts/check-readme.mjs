#!/usr/bin/env node
// README gate: required sections, relative links/images exist, and each embedded
// diagram has both its .drawio source and exported .drawio.svg beside it.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readmePath = join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const problems = [];

const requiredSections = [
  ["overview", /^## (Overview|What this template gives you)/m],
  ["architecture", /^## Architecture/m],
  ["request and data flow", /^## (Request and data flow|Request\/data flow|Flow)/m],
  ["quickstart and instructions", /^## (Quickstart|Instructions|Quickstart \/ instructions)/m],
  ["tests and gates", /^## Tests and gates/m],
  ["extension recipe", /^## Extension recipe/m],
  ["use recommendations", /^## Use recommendations/m],
  ["troubleshooting", /^## Troubleshooting/m],
  ["license", /^## License/m],
];
for (const [name, pattern] of requiredSections) {
  if (!pattern.test(readme)) {
    problems.push(`README missing section: ${name}`);
  }
}

const linked = [...readme.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
const embeds = [...readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
for (const target of linked) {
  if (/^[a-z]+:/i.test(target) || target.startsWith("#")) {
    continue;
  }
  const clean = target.split("#")[0];
  if (!existsSync(resolve(root, clean))) {
    problems.push(`README link target missing: ${clean}`);
  }
}
if (embeds.length === 0) {
  problems.push("README embeds no diagram image");
}
for (const embed of embeds) {
  if (!embed.endsWith(".drawio.svg")) {
    problems.push(`README embed is not a .drawio.svg export: ${embed}`);
    continue;
  }
  const source = embed.slice(0, -".svg".length);
  if (!existsSync(resolve(root, embed))) {
    problems.push(`README diagram SVG missing: ${embed}`);
  }
  if (!existsSync(resolve(root, source))) {
    problems.push(`README diagram source missing: ${source}`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`readme check: ok (${requiredSections.length} sections, ${embeds.length} diagrams)`);

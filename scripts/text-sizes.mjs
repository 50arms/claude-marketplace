#!/usr/bin/env node
// Prints the size of the two texts of this repo that agents carry all the time, each against its budget: the plugin's prompt stamp, paid on
// every prompt, and the repo's CLAUDE.md, loaded into every session and sub-agent opened here. Names and counts are those of the plugin's
// `text_sizes` report, measured by its own code. CLAUDE.md is read from this checkout, so a change shows its size before it is delivered.
// CP-436: a size never fails the batch check that runs this (`make injection-budget`); a text over its budget is shown, and an agent or a
// person decides what to do. Only a text that cannot be measured fails it.
//
// Usage: node --experimental-strip-types --no-warnings scripts/text-sizes.mjs
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Characters. The stamp's leaves room for a longer clock line, never for a standing instruction on every prompt (DX-3347). CLAUDE.md's is
// the most a file of rules alone needs; explanation goes on its docs page (CP-338).
const BUDGETS = { prompt_stamp: 200, "CLAUDE.md": 30_000 };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The plugin's modules import each other with no file extension, which Node alone does not resolve.
const ADD_TS_EXTENSION = `export const resolve = (specifier, context, next) =>
  next(/^\\.\\.?\\/.*(?<!\\.ts)$/.test(specifier) ? specifier + ".ts" : specifier, context);`;

async function measure() {
  register(`data:text/javascript,${encodeURIComponent(ADD_TS_EXTENSION)}`);
  const { charsOf, pluginTexts } = await import("../50arms/hooks/reports/text-sizes.ts");
  const stamp = pluginTexts().find((text) => text.name === "prompt_stamp");
  const claudeMd = fs.readFileSync(path.join(ROOT, "CLAUDE.md"), "utf8");
  return [
    { name: stamp.name, chars: stamp.chars },
    { name: "CLAUDE.md", chars: charsOf(claudeMd) },
  ];
}

for (const { name, chars } of await measure()) {
  const over = chars - BUDGETS[name];
  console.log(`${name}: ${chars} characters, budget ${BUDGETS[name]}${over > 0 ? `, OVER BUDGET by ${over}` : ""}`);
}

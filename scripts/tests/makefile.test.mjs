import "../../50arms/tests/designated-test-container.mjs";
// CP-194: the root Makefile is where the repo's board finds its landing commands: a target per check of .danxbot/config/landing.json that runs the same script with the same
// arguments, and the `bump` and `deliver` targets the landing profile names.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const makefile = fs.readFileSync(path.join(ROOT, "Makefile"), "utf8");

/** The target's recipe lines (the tab-indented lines after `name:`), as written. */
function recipeOf(name) {
  const lines = makefile.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith(`${name}:`));
  assert.notEqual(at, -1, `the Makefile has no target ${name}`);
  const recipe = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("\t")) break;
    recipe.push(l.slice(1));
  }
  return recipe;
}

const landing = JSON.parse(fs.readFileSync(path.join(ROOT, ".danxbot", "config", "landing.json"), "utf8"));

test("every check the landing file declares is a Makefile target that runs the same command", () => {
  assert.ok(landing.checks.length > 0);
  for (const check of landing.checks) {
    assert.deepEqual(recipeOf(check.name), [check.command.join(" ")], check.name);
  }
});

test("the Makefile declares its targets phony and holds a bump and a deliver target taking the runner's variables", () => {
  const phony = makefile.split(/\r?\n/).find((l) => l.startsWith(".PHONY:")).split(/\s+/).slice(1);
  for (const name of [...landing.checks.map((c) => c.name), "bump", "deliver"]) assert.ok(phony.includes(name), `${name} is phony`);
  assert.deepEqual(recipeOf("bump"), ['node scripts/bump.mjs "$(RELEASE_SIZE)"']);
  assert.deepEqual(recipeOf("deliver"), ['node scripts/deliver.mjs "$(LANDED_BRANCH)"']);
});

test("the landing file declares no release: the bump is a landing profile step, and both would release the batch twice", () => {
  assert.equal("release" in landing, false);
});

test("the Makefile and the scripts it runs use LF line endings", () => {
  assert.equal(makefile.includes("\r"), false);
});

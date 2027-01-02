import "../../50arms/tests/designated-test-container.mjs";
// scripts/text-sizes.mjs (CP-436), run as `make injection-budget` runs it, in a made-up repo that holds the plugin's own hooks.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Runs the script in a repo whose CLAUDE.md and prompt stamp are the given texts. */
function run(t, { claudeMd, stamp }) {
  const repo = mkdtempSync(path.join(tmpdir(), "text-sizes-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  mkdirSync(path.join(repo, "scripts"));
  cpSync(path.join(REPO_ROOT, "scripts", "text-sizes.mjs"), path.join(repo, "scripts", "text-sizes.mjs"));
  cpSync(path.join(REPO_ROOT, "50arms", "hooks"), path.join(repo, "50arms", "hooks"), { recursive: true });
  writeFileSync(path.join(repo, "50arms", "hooks", "context", "stamp.ts"), `export const stamp = () => ({ line: ${JSON.stringify(stamp)} })\n`);
  writeFileSync(path.join(repo, "CLAUDE.md"), claudeMd);
  return spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", path.join(repo, "scripts", "text-sizes.mjs")], { encoding: "utf8" });
}

/** The printed lines as name, size and budget, and whether the line marks the text as over. */
const rows = (stdout) =>
  [...stdout.matchAll(/^(\S+): (\d+) \D+(\d+)(.*)$/gm)].map(([, name, chars, budget, rest]) => ({ name, chars: +chars, budget: +budget, over: rest !== "" }));

test("both texts over their budgets: both are shown as over, and the run still passes", (t) => {
  const result = run(t, { claudeMd: "x".repeat(30_001), stamp: "y".repeat(201) });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(rows(result.stdout), [
    { name: "prompt_stamp", chars: 201, budget: 200, over: true },
    { name: "CLAUDE.md", chars: 30_001, budget: 30_000, over: true },
  ]);
});

test("a text at its budget is not over, and sizes count characters, not bytes", (t) => {
  const result = run(t, { claudeMd: "é".repeat(30_000), stamp: "😀".repeat(200) });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(rows(result.stdout), [
    { name: "prompt_stamp", chars: 200, budget: 200, over: false },
    { name: "CLAUDE.md", chars: 30_000, budget: 30_000, over: false },
  ]);
});

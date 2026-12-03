import "../../50arms/tests/designated-test-container.mjs";
// CP-193: the landing checks of .danxbot/config/landing.json: the line-ending check, the hooks-module check's no-verdict rule, the test
// check's scope, and the file's own shape (each check names a script this repo holds).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { filesWithCrlf, hasCrlf } from "../check-line-endings.mjs";
import { claudeCommand, desktopCli, validateModules } from "../check-hooks-modules.mjs";
import { testArgsFor } from "../check-affected-tests.mjs";
import { batchRange, CheckFailure, CheckFault, exitFor, FAULT_EXIT } from "../lib/landing-check.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "landing-checks-"));

test("hasCrlf: a text file with a CRLF ending, never an LF file or a binary one", () => {
  assert.equal(hasCrlf(Buffer.from("a\r\nb\n")), true);
  assert.equal(hasCrlf(Buffer.from("a\nb\n")), false);
  assert.equal(hasCrlf(Buffer.from("a\0\r\nb")), false);
});

test("filesWithCrlf names each file of the batch that has CRLF line endings", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "ok.md"), "one\ntwo\n");
  fs.writeFileSync(path.join(dir, "bad-a.md"), "one\r\ntwo\r\n");
  fs.writeFileSync(path.join(dir, "bad-b.mjs"), "x\r\n");
  assert.deepEqual(filesWithCrlf(dir, ["ok.md", "bad-a.md", "bad-b.mjs"]), ["bad-a.md", "bad-b.mjs"]);
});

test("check-line-endings with no batch range is no verdict (79), never a pass", () => {
  const env = { ...process.env };
  delete env.DANX_BATTERY_BASE;
  delete env.DANX_BATTERY_HEAD;
  const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "check-line-endings.mjs")], { env, encoding: "utf8" });
  assert.equal(r.status, FAULT_EXIT);
  assert.match(r.stderr, /no verdict/);
});

test("batchRange needs both commits", () => {
  assert.deepEqual(batchRange({ DANX_BATTERY_BASE: "a", DANX_BATTERY_HEAD: "b" }), { base: "a", head: "b" });
  assert.throws(() => batchRange({ DANX_BATTERY_BASE: "a" }), CheckFault);
});

function repoWithModules(withModules) {
  const root = tmp();
  fs.mkdirSync(path.join(root, ".claude-plugin"));
  fs.writeFileSync(path.join(root, ".claude-plugin", "marketplace.json"), JSON.stringify({ plugins: [{ source: "./p" }] }));
  fs.mkdirSync(path.join(root, "p", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(root, "p", "hooks", "hooks.json"), JSON.stringify({ modules: withModules ? ["./m.tsx"] : [] }));
  return root;
}

test("hooks modules: a CLI that cannot be found is no verdict, not a failure", () => {
  assert.throws(() => validateModules(repoWithModules(true), path.join(tmp(), "no-such-claude")), CheckFault);
});

test("hooks modules: a CLI that runs and rejects the module fails the check (exit 1)", () => {
  // node stands in for the CLI: it starts, then refuses `plugin validate p` (no such script) with its own output and a non-zero exit
  assert.equal(validateModules(repoWithModules(true), process.execPath), 1);
});

test("hooks modules: the desktop app's newest CLI is found under its data folder, none when it has no CLI", () => {
  const data = tmp();
  for (const rel of ["profile/claude-code/2.1.9/aaa/claude.exe", "profile/claude-code/2.1.10/bbb/claude.exe", "profile/claude-code/2.1.11/ccc/other.txt"]) {
    fs.mkdirSync(path.dirname(path.join(data, rel)), { recursive: true });
    fs.writeFileSync(path.join(data, rel), "");
  }
  assert.equal(desktopCli(data), path.join(data, "profile", "claude-code", "2.1.10", "bbb", "claude.exe"));
  assert.equal(desktopCli(path.join(data, "absent")), null);
});

test("hooks modules: CLAUDE_BIN names the CLI before any lookup", () => {
  assert.equal(claudeCommand({ CLAUDE_BIN: "/x/claude" }), "/x/claude");
});

test("hooks modules: a repo with no module needs no CLI", () => {
  assert.equal(validateModules(repoWithModules(false), path.join(tmp(), "no-such-claude")), 0);
});

test("the test check runs the scope's files, the whole suite for all, and nothing for none", () => {
  assert.deepEqual(testArgsFor({ kind: "files", files: ["a.test.mjs", "b.test.mjs"] }), ["--", "a.test.mjs", "b.test.mjs"]);
  assert.deepEqual(testArgsFor({ kind: "all" }), []);
  assert.equal(testArgsFor({ kind: "none" }), null);
});

test("landing.json: the declared checks the card names, each a script this repo holds, the test check alone marked as running tests", () => {
  const file = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, ".danxbot", "config", "landing.json"), "utf8"));
  assert.deepEqual(Object.keys(file), ["checks"]);
  assert.deepEqual(
    file.checks.map((c) => c.name),
    ["frontmatter-lint", "general-audience", "line-endings", "hooks-modules", "injection-budget", "tests"],
  );
  for (const check of file.checks) {
    assert.deepEqual(Object.keys(check).sort(), ["command", "name", "tests"]);
    assert.equal(check.command[0], "node");
    assert.ok(fs.existsSync(path.join(REPO_ROOT, check.command[1])), `${check.name}: ${check.command[1]} exists`);
    assert.equal(check.tests, check.name === "tests");
  }
});

test("package.json: land, lock-done and add-worktree run the one thin script", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  for (const command of ["land", "lock-done", "add-worktree"]) assert.equal(scripts[command], `bash scripts/50arms-command.sh ${command}`);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scripts", "50arms-command.sh")));
});

test("exitFor: a fault is no verdict (79), a failure is a failed check (1), anything else is rethrown", () => {
  assert.equal(exitFor("c", new CheckFault("npm cannot be run")), FAULT_EXIT);
  assert.equal(exitFor("c", new CheckFailure("npm ci failed")), 1);
  assert.throws(() => exitFor("c", new Error("bug")), /bug/);
});

import "../../50arms/tests/designated-test-container.mjs";
// CP-193: the batch checks (the Makefile's check targets): the line-ending check, the hooks-module check's no-verdict rule and the test
// check's scope, with what they share (lib/batch-check.mjs) and the repo's delivery commands.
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
import { batchRange, CheckFailure, CheckFault, exitFor, FAULT_EXIT, noVerdictLines } from "../lib/batch-check.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "batch-checks-"));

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
  assert.match(r.stdout, /^LANDING_CHECK_OUTCOME=no_verdict$/m);
  assert.match(r.stdout, /^LANDING_CHECK_REASON=check-line-endings: .*DANX_BATTERY_BASE/m);
});

test("batchRange needs both commits", () => {
  assert.deepEqual(batchRange({ DANX_BATTERY_BASE: "a", DANX_BATTERY_HEAD: "b" }), { base: "a", head: "b" });
  assert.throws(() => batchRange({ DANX_BATTERY_BASE: "a" }), CheckFault);
});

function repoWithModules(withModules) {
  const root = tmp();
  fs.mkdirSync(path.join(root, ".claude-plugin"));
  fs.writeFileSync(path.join(root, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "m", plugins: [{ name: "p", source: "./p" }] }));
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

test("hooks modules: the desktop app's newest CLI is found under its data folder past the plain files kept there, none when it has no CLI", () => {
  const data = tmp();
  for (const rel of ["profile/claude-code/2.1.9/aaa/claude.exe", "profile/claude-code/2.1.10/bbb/claude.exe", "profile/claude-code/2.1.11/ccc/other.txt", "profile/claude-code/predownload-version"]) {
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

test("package.json: deliver, batch-fix-done and add-worktree run the one thin script", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  for (const command of ["deliver", "batch-fix-done", "add-worktree"]) assert.equal(scripts[command], `bash scripts/50arms-command.sh ${command}`);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scripts", "50arms-command.sh")));
});

test("exitFor: a fault is no verdict (79), a failure is a failed check (1), anything else is rethrown", () => {
  const written = [];
  const realWrite = process.stdout.write;
  const exitWriting = (error) => {
    written.length = 0;
    process.stdout.write = (chunk) => (written.push(String(chunk)), true);
    try {
      return exitFor("c", error);
    } finally {
      process.stdout.write = realWrite;
    }
  };
  assert.equal(exitWriting(new CheckFault("npm cannot be run")), FAULT_EXIT);
  assert.match(written.join(""), /^LANDING_CHECK_OUTCOME=no_verdict$/m);
  assert.equal(exitWriting(new CheckFailure("npm ci failed")), 1);
  assert.doesNotMatch(written.join(""), /LANDING_CHECK_OUTCOME/);
  assert.equal(noVerdictLines("a\n  b"), "LANDING_CHECK_OUTCOME=no_verdict\nLANDING_CHECK_REASON=a b\n");
  assert.throws(() => exitFor("c", new Error("bug")), /bug/);
});

// CP-194 (agent note 85157): a requested change checked in place judges a head against a held head that is not its ancestor, so changedFiles compares the two trees, not a merge base.
test("changedFiles compares two trees: a base that is not an ancestor of the head names what differs between them", async () => {
  const { changedFiles } = await import("../lib/batch-check.mjs");
  const git = (dir, ...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const dir = tmp();
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  fs.writeFileSync(path.join(dir, "shared.txt"), "one\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "root");
  const root = git(dir, "rev-parse", "HEAD");
  // two siblings of the root: neither is an ancestor of the other
  git(dir, "switch", "-q", "-c", "left");
  fs.writeFileSync(path.join(dir, "left.txt"), "l\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "left");
  const left = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "right", root);
  fs.writeFileSync(path.join(dir, "right.txt"), "r\n");
  fs.writeFileSync(path.join(dir, "shared.txt"), "two\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "right");
  const right = git(dir, "rev-parse", "HEAD");
  assert.notEqual(spawnSync("git", ["merge-base", "--is-ancestor", left, right], { cwd: dir }).status, 0);
  // the files present in `right` and different from `left`'s tree: added or modified there; `left.txt` (only in the base) is no file of the head
  assert.deepEqual(changedFiles(dir, left, right).sort(), ["right.txt", "shared.txt"]);
  assert.deepEqual(changedFiles(dir, right, left), ["left.txt", "shared.txt"].sort());
});

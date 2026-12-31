import "../../50arms/tests/designated-test-container.mjs";
// CP-194: the bump command (scripts/bump.mjs, `make bump RELEASE_SIZE=<size>`) over scratch repositories: it raises each plugin the batch changed by the size, changes
// nothing else, leaves a batch that changed no plugin alone, never merges a version main already carried (CP-288), and refuses a dirty tree or an unknown size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TEXT_DATES_FILE, bump, changedPlugins, withVersion } from "../bump.mjs";
import { raise } from "../lib/marketplace.mjs";

const BUMP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bump.mjs");

function git(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const manifest = (version) => `${JSON.stringify({ name: "p", version, description: "d" }, null, 2)}\n`;

/** A repo with plugins `a` (1.2.3) and `b` (0.4.9), one commit on main named `base`, with origin/main at it. */
function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  fs.mkdirSync(path.join(dir, ".claude-plugin"));
  fs.writeFileSync(path.join(dir, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "m", plugins: [{ name: "a", source: "./a" }, { name: "b", source: "./b" }] }));
  for (const [name, version] of [["a", "1.2.3"], ["b", "0.4.9"]]) {
    fs.mkdirSync(path.join(dir, name, ".claude-plugin"), { recursive: true });
    fs.writeFileSync(path.join(dir, name, ".claude-plugin", "plugin.json"), manifest(version));
    fs.writeFileSync(path.join(dir, name, "file.txt"), "one\n");
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "switch", "-q", "-c", "card/X");
  return dir;
}

const versionIn = (dir, plugin) => JSON.parse(fs.readFileSync(path.join(dir, plugin, ".claude-plugin", "plugin.json"), "utf8")).version;

test("raise: each size, and an unknown one refuses", () => {
  assert.equal(raise("1.2.3", "patch"), "1.2.4");
  assert.equal(raise("1.2.3", "minor"), "1.3.0");
  assert.equal(raise("1.2.3", "major"), "2.0.0");
  assert.throws(() => raise("1.2.3", "huge"), /release size/);
});

test("a batch that changed one plugin raises that plugin's manifest by the size and nothing else", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "change a");
  const raised = bump(dir, "minor");
  assert.deepEqual(raised, [{ plugin: "a", from: "1.2.3", to: "1.3.0" }]);
  assert.equal(versionIn(dir, "a"), "1.3.0");
  assert.equal(versionIn(dir, "b"), "0.4.9");
  assert.equal(git(dir, "status", "--porcelain"), "M a/.claude-plugin/plugin.json");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "a", ".claude-plugin", "plugin.json"), "utf8")).description, "d");
});

test("a batch that changed both plugins raises both", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  fs.writeFileSync(path.join(dir, "b", "new.txt"), "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "change both");
  assert.deepEqual(bump(dir, "patch").map((r) => `${r.plugin} ${r.to}`), ["a 1.2.4", "b 0.4.10"]);
});

test("a batch that changed no plugin's directory changes nothing", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "README.md"), "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "readme only");
  assert.deepEqual(bump(dir, "major"), []);
  assert.equal(git(dir, "status", "--porcelain"), "");
});

test("a plugin whose manifest the batch already raised is left, so a second run changes nothing", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "change a");
  bump(dir, "patch");
  git(dir, "commit", "-qam", "release");
  assert.deepEqual(bump(dir, "patch"), []);
  assert.equal(versionIn(dir, "a"), "1.2.4");
});

/** Puts plugin `a` at `version` in one commit on main, as a merged batch does, and stands on the card branch at it. */
function landOnMain(dir, version) {
  git(dir, "switch", "-q", "main");
  fs.writeFileSync(path.join(dir, "a", ".claude-plugin", "plugin.json"), manifest(version));
  git(dir, "commit", "-qam", `release ${version}`);
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "switch", "-q", "-C", "card/X");
}

test("a changed plugin whose version at the batch's head is below main's is raised above main's, and a second run changes nothing", () => {
  const dir = scratch();
  landOnMain(dir, "1.3.0");
  fs.writeFileSync(path.join(dir, "a", ".claude-plugin", "plugin.json"), manifest("1.2.3"));
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "a fix that puts the old version back");
  assert.deepEqual(bump(dir, "patch"), [{ plugin: "a", from: "1.2.3", to: "1.3.1" }]);
  git(dir, "commit", "-qam", "release");
  assert.deepEqual(bump(dir, "patch"), []);
  assert.equal(versionIn(dir, "a"), "1.3.1");
});

test("after main itself fell back to a lower version, the next release is above the highest main ever carried", () => {
  const dir = scratch();
  for (const version of ["1.9.0", "1.10.0", "1.9.0"]) landOnMain(dir, version);
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "change a");
  assert.deepEqual(bump(dir, "minor"), [{ plugin: "a", from: "1.9.0", to: "1.11.0" }]);
});

test("the merge base is the base: what main gained since the card branched is not the card's change", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "card\n");
  git(dir, "commit", "-qam", "card change to a");
  git(dir, "switch", "-q", "main");
  fs.writeFileSync(path.join(dir, "b", "file.txt"), "main moved\n");
  git(dir, "commit", "-qam", "main change to b");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "switch", "-q", "card/X");
  assert.deepEqual(bump(dir, "patch").map((r) => r.plugin), ["a"]);
});

test("a dirty tree and an unknown size are refused, changing nothing", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  assert.throws(() => bump(dir, "patch"), /not clean/);
  git(dir, "commit", "-qam", "change a");
  assert.throws(() => bump(dir, ""), /release size/);
  assert.throws(() => bump(dir, "huge"), /release size/);
  assert.equal(versionIn(dir, "a"), "1.2.3");
});

test("changedPlugins matches a plugin's directory, never a name that only starts the same", () => {
  const marketplace = { name: "m", plugins: [{ name: "50arms", dir: "50arms" }, { name: "50arms-theme", dir: "50arms-theme" }] };
  assert.deepEqual(changedPlugins(marketplace, ["50arms-theme/x.md"]).map((p) => p.name), ["50arms-theme"]);
  assert.deepEqual(changedPlugins(marketplace, ["CLAUDE.md", "scripts/a.mjs"]), []);
});

test("the command line: the size is the first argument, the last line names what was raised, a bad size exits 1", () => {
  const dir = scratch();
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "change a");
  // the script reads its own repo root, so run a copy of it placed inside the scratch repo
  fs.mkdirSync(path.join(dir, "scripts", "lib"), { recursive: true });
  fs.copyFileSync(BUMP, path.join(dir, "scripts", "bump.mjs"));
  for (const lib of ["marketplace.mjs", "batch-check.mjs"]) fs.copyFileSync(path.join(path.dirname(BUMP), "lib", lib), path.join(dir, "scripts", "lib", lib));
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "carry the script");
  const ok = spawnSync(process.execPath, [path.join(dir, "scripts", "bump.mjs"), "patch"], { cwd: dir, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim().split("\n").at(-1), "a 1.2.3 -> 1.2.4 (patch release)");
  git(dir, "checkout", "--", ".");
  const bad = spawnSync(process.execPath, [path.join(dir, "scripts", "bump.mjs"), ""], { cwd: dir, encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /release size/);
});

test("withVersion changes only the version value: indentation, key order, line endings and a missing final newline stay", () => {
  const text = '{\r\n\t"name": "p",\r\n\t"version" : "1.2.3",\r\n\t"keywords": ["a",   "b"]}';
  assert.equal(withVersion(text, "1.2.3", "1.2.4", "m"), text.replace("1.2.3", "1.2.4"));
  assert.throws(() => withVersion('{"version": "1.2.3", "x": {"version": "1.2.3"}}', "1.2.3", "1.2.4", "m"), /2 "version"/);
  assert.throws(() => withVersion('{"name": "p"}', "1.2.3", "1.2.4", "m"), /0 "version"/);
});

test("a manifest with its own formatting is raised byte for byte except the version", () => {
  const dir = scratch();
  const file = path.join(dir, "a", ".claude-plugin", "plugin.json");
  const odd = '{"name":"p",  "version":"1.2.3",\n "description": "d"}';
  fs.writeFileSync(file, odd);
  git(dir, "commit", "-qam", "odd format");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "change a");
  bump(dir, "patch");
  assert.equal(fs.readFileSync(file, "utf8"), odd.replace("1.2.3", "1.2.4"));
});

test("a changed plugin's text dates become the time of each listed file's last commit", () => {
  const dir = scratch();
  const record = path.join(dir, "a", TEXT_DATES_FILE);
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, "export const D = {\n  'file.txt': '2020-01-01T00:00:00.000Z',\n} as const\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "record");
  fs.writeFileSync(path.join(dir, "a", "file.txt"), "two\n");
  git(dir, "commit", "-qam", "change a");
  const changed = new Date(git(dir, "log", "-1", "--format=%cI", "--", "a/file.txt")).toISOString();
  bump(dir, "patch");
  assert.equal(fs.readFileSync(record, "utf8"), `export const D = {\n  'file.txt': '${changed}',\n} as const\n`);
});

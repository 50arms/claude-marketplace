import "../../50arms/tests/designated-test-container.mjs";
// CP-352 / DEC-6171: inside a git worktree, `claude plugin update --scope project` judges the main checkout's row and answers it current, so the worktree's own row
// was never updated and the delivery's verify step failed. The update script now brings a row the CLI did not reach to the version the CLI reported, from the
// record the CLI wrote for that version, and fails naming the row when there is none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "update-plugins.sh");
const PLUGIN = "p@m";
const LATEST = "2.0.0";

/**
 * A Claude config folder holding `rows` for one plugin, and a stand-in CLI that answers every update as the real one does from a worktree: the version it judged
 * (LATEST) is already current, and it writes nothing.
 */
function world(rows) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "update-unreached-"));
  const config = path.join(base, "claude");
  fs.mkdirSync(path.join(config, "plugins"), { recursive: true });
  const installed = path.join(config, "plugins", "installed_plugins.json");
  fs.writeFileSync(installed, JSON.stringify({ version: 2, plugins: { [PLUGIN]: rows(base) } }, null, 2));
  const cli = path.join(base, "claude-stub");
  fs.writeFileSync(cli, `#!/usr/bin/env bash\necho "✔ p is already at the latest version (${LATEST})."\n`, { mode: 0o755 });
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_EXECPATH: cli, HOME: base };
  const run = () => spawnSync("bash", [SCRIPT], { env, encoding: "utf8" });
  const read = () => JSON.parse(fs.readFileSync(installed, "utf8")).plugins[PLUGIN];
  return { base, run, read };
}

const dir = (base, name) => {
  const d = path.join(base, name);
  fs.mkdirSync(d, { recursive: true });
  return d;
};

const current = (base) => ({ scope: "user", installPath: dir(base, `cache/${LATEST}`), version: LATEST, gitCommitSha: "new-sha", lastUpdated: "2026-12-16T00:00:00.000Z" });
const stale = (base) => ({ scope: "project", projectPath: dir(base, "worktree"), installPath: dir(base, "cache/1.0.0"), version: "1.0.0", gitCommitSha: "old-sha", lastUpdated: "2026-12-01T00:00:00.000Z" });

test("a project row the CLI answered current while it holds an older version takes the record the CLI wrote for the reported version", () => {
  const w = world((base) => [current(base), stale(base)]);
  const r = w.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [user, worktree] = w.read();
  assert.equal(worktree.version, LATEST);
  assert.equal(worktree.installPath, user.installPath);
  assert.equal(worktree.gitCommitSha, "new-sha");
  assert.equal(worktree.projectPath, path.join(w.base, "worktree"));
  assert.equal(worktree.scope, "project");
});

test("a row already at the reported version is left exactly as it was", () => {
  const w = world((base) => [current(base), stale(base)]);
  const before = w.read()[0];
  w.run();
  assert.deepEqual(w.read()[0], before);
});

test("a row the CLI did not reach, with no record of the reported version whose cached copy exists, fails the run naming the row", () => {
  const w = world((base) => {
    const user = current(base);
    fs.rmSync(user.installPath, { recursive: true });
    return [user, stale(base)];
  });
  const r = w.run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /p@m \[project @ worktree\]/);
  assert.equal(w.read()[1].version, "1.0.0");
});

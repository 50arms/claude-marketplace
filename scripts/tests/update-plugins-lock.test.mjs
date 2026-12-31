import "../../50arms/tests/designated-test-container.mjs";
// CP-194: the update script's lock (a `mkdir` directory holding its holder's pid, since Git for Windows' bash has no flock): a held lock skips a plain run, makes --wait wait and then run,
// and a holder whose process is gone holds nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "update-plugins.sh");

/** A Claude config folder with one installed plugin row and a stand-in CLI that records each `plugin update` it is asked for. */
function world() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "update-lock-"));
  const config = path.join(base, "claude");
  fs.mkdirSync(path.join(config, "plugins"), { recursive: true });
  fs.writeFileSync(path.join(config, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "a@m": [{ scope: "user", version: "1" }] } }));
  const cli = path.join(base, "claude-stub");
  const marker = path.join(base, "ran");
  fs.writeFileSync(cli, `#!/usr/bin/env bash\necho "$@" >> "${marker}"\necho "already current"\n`, { mode: 0o755 });
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_EXECPATH: cli, HOME: base };
  const lock = path.join(config, "plugins", ".plugin-update.lock.d");
  return { env, marker, lock };
}

const ran = (w) => fs.existsSync(w.marker);

test("a lock held by a live process skips a plain run, which exits 0 having updated nothing", () => {
  const w = world();
  fs.mkdirSync(w.lock);
  fs.writeFileSync(path.join(w.lock, "pid"), String(process.pid));
  const r = spawnSync("bash", [SCRIPT, "--quiet"], { env: w.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(ran(w), false);
  assert.ok(fs.existsSync(w.lock), "the holder's lock is left alone");
});

test("--wait waits for the holder to let go, then runs", async () => {
  const w = world();
  fs.mkdirSync(w.lock);
  fs.writeFileSync(path.join(w.lock, "pid"), String(process.pid));
  const child = spawn("bash", [SCRIPT, "--quiet", "--wait"], { env: w.env, stdio: "ignore" });
  const ended = new Promise((resolve) => child.on("exit", resolve));
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(ran(w), false, "it has not run while the lock is held");
  fs.rmSync(w.lock, { recursive: true });
  assert.equal(await ended, 0);
  assert.equal(ran(w), true);
  assert.equal(fs.existsSync(w.lock), false, "its own lock is freed when it ends");
});

test("a holder whose process is gone holds nothing: the run takes over and frees the lock", () => {
  const w = world();
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  fs.mkdirSync(w.lock);
  fs.writeFileSync(path.join(w.lock, "pid"), gone);
  const r = spawnSync("bash", [SCRIPT, "--quiet"], { env: w.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(ran(w), true);
  assert.equal(fs.existsSync(w.lock), false);
});

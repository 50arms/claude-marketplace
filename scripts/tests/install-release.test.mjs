import "../../50arms/tests/designated-test-container.mjs";
// CP-194: the release install command (scripts/install-release.mjs, `make install-release MERGED_BRANCH=main`) over scratch repositories and a scratch Claude config folder: each of its
// six steps fails the command with its own message; a failed step 1 or 2 stops everything, a failed records step (3, 4) still lets the main worktree (5) and the repo's
// main folder (6) move, and the command fails naming every failed step. A complete run leaves the marketplace clone, the records and the main worktree on the merged commit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carriedVersions, installRelease, InstallFailed, InstallStepFailure, gitBash, installedPlugins } from "../install-release.mjs";
import { liveCheckLock, mainWorktreeOf } from "../lib/worktrees.mjs";

function git(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const manifest = (version) => `${JSON.stringify({ name: "a", version }, null, 2)}\n`;

/**
 * A world: a bare `origin`, a batch checkout (a worktree of `main`'s repo, standing on the merged commit), a `preview` worktree with main checked out,
 * a marketplace clone of origin under a scratch Claude config folder, and installed records and a cache at the OLD version unless `installed`.
 */
function world({ installed = false, clone = true, installedVersion = "1.0.0" } = {}) {
  const base = tmp("install-release-");
  const origin = path.join(base, "origin.git");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  git(base, "clone", "-q", origin, work);
  git(work, "config", "user.email", "t@example.com");
  git(work, "config", "user.name", "t");
  fs.mkdirSync(path.join(work, ".claude-plugin"), { recursive: true });
  fs.writeFileSync(path.join(work, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "mk", plugins: [{ name: "a", source: "./a" }] }));
  fs.mkdirSync(path.join(work, "a", ".claude-plugin"), { recursive: true });
  fs.writeFileSync(path.join(work, "a", ".claude-plugin", "plugin.json"), manifest("1.0.0"));
  git(work, "add", "-A");
  git(work, "commit", "-qm", "v1");
  git(work, "push", "-q", "origin", "main");
  const config = path.join(base, "claude");
  if (clone) git(base, "clone", "-q", origin, path.join(config, "plugins", "marketplaces", "mk"));
  // the merged commit: a bump, pushed
  fs.writeFileSync(path.join(work, "a", ".claude-plugin", "plugin.json"), manifest("1.0.1"));
  fs.writeFileSync(path.join(work, "a", "added.txt"), "merged\n");
  git(work, "add", "-A");
  git(work, "commit", "-qm", "v1.0.1");
  git(work, "push", "-q", "origin", "main");
  const merged = git(work, "rev-parse", "HEAD");
  // `work` becomes the batch checkout, detached on the merged commit; `preview` is a second worktree holding main at the commit before
  git(work, "checkout", "-q", "--detach", merged);
  const preview = path.join(base, "preview");
  git(work, "worktree", "add", "-q", "--detach", preview, "HEAD~1");
  git(preview, "switch", "-q", "-C", "main");
  const record = (version) => {
    fs.mkdirSync(path.join(config, "plugins"), { recursive: true });
    fs.writeFileSync(path.join(config, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "a@mk": [{ scope: "user", version }] } }));
    fs.mkdirSync(path.join(config, "plugins", "cache", "mk", "a", version), { recursive: true });
  };
  record(installed ? "1.0.1" : installedVersion);
  return { work, preview, config, merged, record, env: { CLAUDE_CONFIG_DIR: config } };
}

/**
 * A world installed from a checkout of its own, as the delivery runner's is, so the repo's main folder (`main`, the worktree git lists first) is a folder the release install has to move:
 * it stands one commit behind the merged one, on a bare commit.
 */
function worldWithMainFolderBehind(options = { installed: true }) {
  const w = world(options);
  const checkout = path.join(path.dirname(w.work), "checkout");
  git(w.work, "worktree", "add", "-q", "--detach", checkout, w.merged);
  git(w.work, "checkout", "-q", "--detach", "HEAD~1");
  return { ...w, main: w.work, work: checkout };
}

const headOf = (dir) => git(dir, "rev-parse", "HEAD");

const quiet = async (fn) => {
  const log = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = log;
  }
};

const ok = { ok: true, out: "" };

test("mainWorktreeOf names the worktree with main checked out, none when no worktree has", () => {
  const porcelain = "worktree /r\nHEAD aaa\nbranch refs/heads/card/x\n\nworktree /r/preview\nHEAD bbb\nbranch refs/heads/main\n\nworktree /r/d\nHEAD ccc\ndetached\n";
  assert.equal(mainWorktreeOf(porcelain), "/r/preview");
  assert.equal(mainWorktreeOf("worktree /r\nHEAD aaa\nbranch refs/heads/mainline\n"), null);
});

test("installedPlugins keeps the marketplace's plugins that have an install row", () => {
  const dir = tmp("installed-");
  const file = path.join(dir, "installed_plugins.json");
  fs.writeFileSync(file, JSON.stringify({ plugins: { "a@mk": [{ scope: "user", version: "1" }], "b@mk": [], "c@other": [{ scope: "user", version: "1" }] } }));
  assert.deepEqual(installedPlugins(file, "mk", ["a", "b", "c"]), ["a"]);
});

test("carriedVersions reads the versions the checkout's manifests carry", () => {
  const w = world();
  assert.deepEqual(carriedVersions(w.work), { marketplace: "mk", plugins: [{ name: "a", version: "1.0.1" }] });
});

test("a complete release install: the clone holds the merged commit, the records are verified, main's worktree is fast-forwarded", async () => {
  const w = world();
  await quiet(() =>
    installRelease(w.work, w.env, {
      updateRecords: () => {
        w.record("1.0.1");
        return ok;
      },
    }),
  );
  assert.equal(git(path.join(w.config, "plugins", "marketplaces", "mk"), "rev-parse", "HEAD"), w.merged);
  assert.equal(git(w.preview, "rev-parse", "HEAD"), w.merged);
});

test("a release install run again on what it installed changes nothing and still succeeds", async () => {
  const w = world({ installed: true });
  const steps = { updateRecords: () => ok };
  await quiet(() => installRelease(w.work, w.env, steps));
  await quiet(() => installRelease(w.work, w.env, steps));
  assert.equal(git(w.preview, "rev-parse", "HEAD"), w.merged);
});

test("step 2 fails naming the missing marketplace clone, and the records are never touched", async () => {
  const w = world({ clone: false });
  let touched = false;
  await assert.rejects(
    quiet(() => installRelease(w.work, w.env, { updateRecords: () => ((touched = true), ok) })),
    (e) => e instanceof InstallStepFailure && /release install step 2 \(marketplace\) failed: .*no marketplace clone/.test(e.message),
  );
  assert.equal(touched, false);
  assert.notEqual(git(w.preview, "rev-parse", "HEAD"), w.merged);
});

test("step 2 fails when the clone does not hold the merged commit once fast-forwarded", async () => {
  const w = world();
  // the merged commit exists locally only: origin does not carry it
  git(w.work, "commit", "-q", "--allow-empty", "-m", "unpushed");
  await assert.rejects(
    quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })),
    /release install step 2 \(marketplace\) failed: .*does not hold the merged commit/,
  );
});

test("step 3 fails with the update script's own output, and the main worktree still moves to the merged commit", async () => {
  const w = world();
  await assert.rejects(
    quiet(() => installRelease(w.work, w.env, { updateRecords: () => ({ ok: false, out: "no claude CLI" }) })),
    /release install step 3 \(records\) failed: .*no claude CLI/,
  );
  assert.equal(git(w.preview, "rev-parse", "HEAD"), w.merged);
});

test("step 4 fails when the records still name the old version, and the main worktree still moves to the merged commit", async () => {
  const w = world();
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 4 \(verify\) failed: a is not running v1\.0\.1/);
  assert.equal(git(w.preview, "rev-parse", "HEAD"), w.merged);
});

test("a release install whose records part and main worktree both fail names both failed steps", async () => {
  const w = world();
  git(w.preview, "checkout", "-q", "--detach");
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), (e) => {
    assert.match(e.message, /release install step 4 \(verify\) failed: a is not running v1\.0\.1/);
    assert.match(e.message, /release install step 5 \(preview\) failed: no worktree .* has main checked out/);
    return true;
  });
});

test("step 5 fails when main's worktree cannot be fast-forwarded", async () => {
  const w = world({ installed: true });
  git(w.preview, "config", "user.email", "t@example.com");
  git(w.preview, "config", "user.name", "t");
  git(w.preview, "commit", "-q", "--allow-empty", "-m", "a live commit that diverges");
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 5 \(preview\) failed: .*could not be fast-forwarded/);
});

test("step 5 leaves a main worktree that is already ahead of the merged commit alone", async () => {
  const w = world({ installed: true });
  git(w.preview, "config", "user.email", "t@example.com");
  git(w.preview, "config", "user.name", "t");
  git(w.preview, "merge", "-q", "--ff-only", w.merged);
  git(w.preview, "commit", "-q", "--allow-empty", "-m", "newer");
  const newer = git(w.preview, "rev-parse", "HEAD");
  await quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok }));
  assert.equal(git(w.preview, "rev-parse", "HEAD"), newer);
});

test("step 5 fails loudly when no worktree has main checked out", async () => {
  const w = world({ installed: true });
  git(w.preview, "checkout", "-q", "--detach");
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 5 \(preview\) failed: no worktree .* has main checked out/);
});

test("step 5 names the live check that has the folder and how it ends", async () => {
  const w = world({ installed: true });
  git(w.work, "worktree", "lock", "--reason", liveCheckLock("CP-7"), w.preview);
  git(w.preview, "checkout", "-q", "--detach");
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 5 \(preview\) failed: a live check of CP-7 has .*make live-check-end/);
});

test("step 6 moves the repo's main folder, on a bare commit, to the merged commit", async () => {
  const w = worldWithMainFolderBehind();
  await quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok }));
  assert.equal(headOf(w.main), w.merged);
  assert.equal(fs.readFileSync(path.join(w.main, "a", "added.txt"), "utf8"), "merged\n");
});

test("step 6 moves the main folder's branch with it when the folder is on one", async () => {
  const w = worldWithMainFolderBehind();
  git(w.main, "switch", "-q", "-c", "card/x");
  await quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok }));
  assert.equal(headOf(w.main), w.merged);
  assert.equal(git(w.main, "branch", "--show-current"), "card/x");
});

test("step 6 leaves a main folder with a changed tracked file untouched and says so, after the live plugin folder moved", async () => {
  const w = worldWithMainFolderBehind();
  const before = headOf(w.main);
  const marketplace = path.join(w.main, ".claude-plugin", "marketplace.json");
  fs.appendFileSync(marketplace, "\n");
  const edited = fs.readFileSync(marketplace, "utf8");
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 6 \(main folder\) failed: .*changed tracked files.*\n.*marketplace\.json/);
  assert.equal(headOf(w.main), before);
  assert.equal(fs.readFileSync(marketplace, "utf8"), edited);
  assert.equal(headOf(w.preview), w.merged);
});

test("step 6 leaves a main folder on a commit that is not on main untouched and says so", async () => {
  const w = worldWithMainFolderBehind();
  git(w.main, "commit", "-q", "--allow-empty", "-m", "only here");
  const own = headOf(w.main);
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 6 \(main folder\) failed: .*is not on main/);
  assert.equal(headOf(w.main), own);
});

for (const ignored of [false, true]) {
  test(`step 6 never overwrites an ${ignored ? "ignored" : "untracked"} file of the main folder that the merged commit carries`, async () => {
    const w = worldWithMainFolderBehind();
    const before = headOf(w.main);
    if (ignored) fs.appendFileSync(path.join(w.main, ".git", "info", "exclude"), "added.txt\n");
    fs.writeFileSync(path.join(w.main, "a", "added.txt"), "mine\n");
    await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 6 \(main folder\) failed: [^]*added\.txt/);
    assert.equal(headOf(w.main), before);
    assert.equal(fs.readFileSync(path.join(w.main, "a", "added.txt"), "utf8"), "mine\n");
  });
}

test("step 6 leaves a main folder that already stands on a newer commit of main alone", async () => {
  const w = worldWithMainFolderBehind();
  git(w.main, "checkout", "-q", "--detach", w.merged);
  git(w.main, "commit", "-q", "--allow-empty", "-m", "merged later");
  git(w.main, "push", "-q", "origin", "HEAD:main");
  const newer = headOf(w.main);
  await quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok }));
  assert.equal(headOf(w.main), newer);
});

test("step 6 succeeds on a main folder that already stands on the merged commit, its changed files kept", async () => {
  const w = worldWithMainFolderBehind();
  git(w.main, "checkout", "-q", "--detach", w.merged);
  const added = path.join(w.main, "a", "added.txt");
  fs.writeFileSync(added, "edited\n");
  await quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok }));
  assert.equal(fs.readFileSync(added, "utf8"), "edited\n");
});

test("the main folder still moves when a live check holds the live plugin folder", async () => {
  const w = worldWithMainFolderBehind();
  git(w.main, "worktree", "lock", "--reason", liveCheckLock("CP-7"), w.preview);
  git(w.preview, "checkout", "-q", "--detach");
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /^Error: release install step 5 \(preview\) failed: a live check of CP-7 has [^\n]*$/);
  assert.equal(headOf(w.main), w.merged);
});

test("gitBash: Git for Windows' bash by path on Windows, failing loudly naming where it looked; bash elsewhere", () => {
  assert.equal(gitBash("linux", () => false), "bash");
  assert.equal(gitBash("win32", (p) => p === "C:/Program Files (x86)/Git/bin/bash.exe"), "C:/Program Files (x86)/Git/bin/bash.exe");
  assert.throws(() => gitBash("win32", () => false), (e) => e instanceof InstallStepFailure && /Git for Windows' bash\.exe was not found \(looked in C:\/Program Files\/Git/.test(e.message));
});

test("step 4 fails when none of the marketplace's plugins is installed on this machine", async () => {
  const w = world({ installed: true });
  fs.writeFileSync(path.join(w.config, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: {} }));
  await assert.rejects(quiet(() => installRelease(w.work, w.env, { updateRecords: () => ok })), /release install step 4 \(verify\) failed: none of a is installed from mk/);
});

test("step 1 fails when the checkout has no merged commit to read", async () => {
  const w = world();
  await assert.rejects(quiet(() => installRelease(tmp("not-a-repo-"), w.env, { updateRecords: () => ok })), /release install step 1 \(read\) failed/);
});

test("the command refuses a merged branch other than main and changes nothing", () => {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "install-release.mjs");
  for (const args of [["feature"], []]) {
    const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /merged branch must be main/);
  }
});

// CP-404: the delivery runner passes the merged branch to the make target as MERGED_BRANCH; the target must hand that value to the command.
// CP-397 / CP-446: `deliver` is the name a batch opened under the old delivery profile still runs, until CP-446 removes it.
for (const target of ["install-release", "deliver"]) {
  test(`make ${target} hands the MERGED_BRANCH it is given to the release install command`, () => {
    const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
    const r = spawnSync("make", ["-s", "-C", repo, target, "MERGED_BRANCH=feature"], { encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /merged branch must be main\b.*\(got "feature"\)/);
  });
}

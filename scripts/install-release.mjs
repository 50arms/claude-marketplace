#!/usr/bin/env node
// The release install command (`make install-release MERGED_BRANCH=main`), a command step of the repo's delivery profile that runs after the merge, from a checkout of the merged commit
// (the delivery runner's own, off the merge path). It brings THIS machine onto the commit the batch merged, in six steps, each failing with its own message. A failed step 1 or 2
// (the commit cannot be read, or origin's main does not carry it) stops everything. Steps 3 and 4 (the installed records), step 5 (the live plugin folder) and step 6 (the repo's
// main folder) do not depend on each other: a failed step 3 stops step 4, steps 5 and 6 run either way, and the command then fails naming every failed step. It bumps, commits,
// pushes and tests nothing: the version rode in the merged batch, and the batch checks judged it.
//   1. read      the merged commit (HEAD of this checkout) and the marketplace's plugins with the versions that commit carries
//   2. marketplace  refresh this machine's marketplace clone (`<claude dir>/plugins/marketplaces/<name>`) to origin's main and prove it holds the merged commit
//   3. records   update this machine's installed plugin records (scripts/update-plugins.sh: every project's row of every installed plugin)
//   4. verify    prove every installed plugin of the marketplace is recorded at the version the merged commit carries, and its newest cached version is that one
//   5. preview   fast-forward the worktree that has `main` checked out (the operator's live plugin folder) to the merged commit
//   6. main folder  fast-forward the repo's main folder, whose CLAUDE.md every session opened there loads, to the merged commit; left untouched when that would lose work
// It runs again safely on a commit it already installed: every step reads where the machine stands and does only what is missing.
// Claude CLI: CLAUDE_BIN, else `claude` on PATH, else the desktop app's own (the runner's shell has none on PATH): the same lookup as the hooks-module batch check.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { claudeCommand } from "./check-hooks-modules.mjs";
import { capture } from "./lib/batch-check.mjs";
import { manifestPath, readMarketplace, versionOf } from "./lib/marketplace.mjs";
import { liveCheckOf, mainFolderOf, mainWorktreeOf } from "./lib/worktrees.mjs";

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));

/** A release install step that failed: its message names the step and what to do. */
export class InstallStepFailure extends Error {
  constructor(step, message) {
    super(`release install step ${step} failed: ${message}`);
  }
}

const gitIn = (cwd, ...args) => capture(cwd, "git", args);

/** A release install that failed after step 2: its message names each failed step, one per line. */
export class InstallFailed extends Error {
  constructor(failures) {
    super(failures.map((f) => f.message).join("\n"));
  }
}

/** Runs one part of the release install and keeps its step failure, so the other parts still run; any other error is a fault of the command and is thrown. */
function attempt(failures, part) {
  try {
    part();
  } catch (e) {
    if (!(e instanceof InstallStepFailure)) throw e;
    failures.push(e);
  }
}

/** The marketplace's plugins with the version the checkout's manifests carry. */
export function carriedVersions(root) {
  const marketplace = readMarketplace(root);
  return {
    marketplace: marketplace.name,
    plugins: marketplace.plugins.map((p) => ({ name: p.name, version: versionOf(fs.readFileSync(path.join(root, manifestPath(p.dir)), "utf8"), manifestPath(p.dir)) })),
  };
}

/** The installed plugins of the marketplace: those with at least one row in the installed-records file. */
export function installedPlugins(installedFile, marketplace, names) {
  const rows = JSON.parse(fs.readFileSync(installedFile, "utf8")).plugins ?? {};
  return names.filter((name) => (rows[`${name}@${marketplace}`] ?? []).length > 0);
}

// CP-194: the delivery runner starts this command from Git Bash, but a bash named bare can resolve to WSL's, so Git for Windows' own is named by path.
const GIT_BASH_PATHS = ["C:/Program Files/Git/bin/bash.exe", "C:/Program Files (x86)/Git/bin/bash.exe"];

/**
 * The bash that runs the update script. On Windows a bare `bash` can resolve to WSL's `System32\bash.exe`, which reads a Windows script path wrongly, so Git for Windows' own
 * bash is named by path; none found is a failure naming where it was looked for.
 */
export function gitBash(platform = process.platform, exists = fs.existsSync) {
  if (platform !== "win32") return "bash";
  const found = GIT_BASH_PATHS.find((p) => exists(p));
  if (found === undefined) throw new InstallStepFailure("3 (records)", `Git for Windows' bash.exe was not found (looked in ${GIT_BASH_PATHS.join(", ")}), and the update script needs it`);
  return found;
}

// CP-194: the SessionStart sweep takes the same lock; without --wait a held lock makes the script skip with exit 0, which would pass for an install that did not happen.
/** Step 3's own work: the machine's update script, with the CLI it should drive named for it. `--wait`: a sweep already running is waited for, never taken for this run's work. */
function updateRecords(root, env, cli) {
  const withCli = { ...env };
  if (path.isAbsolute(cli) && fs.existsSync(cli)) withCli.CLAUDE_CODE_EXECPATH = cli;
  return capture(root, gitBash(), [path.join(SCRIPTS, "update-plugins.sh"), "--wait"], { env: withCli });
}

const log = (message) => console.log(message);

const short = (sha) => sha.slice(0, 10);

/** Step 1: the merged commit and the plugins' versions it carries. */
function readMerged(root) {
  const head = gitIn(root, "rev-parse", "HEAD");
  if (!head.ok) throw new InstallStepFailure("1 (read)", `the merged commit cannot be read in ${root}: ${head.out || head.error}`);
  let carried;
  try {
    carried = carriedVersions(root);
  } catch (e) {
    throw new InstallStepFailure("1 (read)", `the plugins at ${short(head.out)} cannot be read: ${e.message}`);
  }
  log(`installing release ${short(head.out)}: ${carried.plugins.map((p) => `${p.name} ${p.version}`).join(", ")}`);
  return { merged: head.out, carried };
}

/** Step 2: this machine's marketplace clone holds the merged commit. */
function refreshMarketplace(claudeDir, marketplace, merged) {
  const clone = path.join(claudeDir, "plugins", "marketplaces", marketplace);
  if (!fs.existsSync(path.join(clone, ".git"))) throw new InstallStepFailure("2 (marketplace)", `this machine has no marketplace clone at ${clone}, so no session here can load the new version; add the marketplace (claude plugin marketplace add) and run make install-release again`);
  const pulled = gitIn(clone, "pull", "--ff-only");
  if (!pulled.ok) throw new InstallStepFailure("2 (marketplace)", `${clone} could not be fast-forwarded (git pull --ff-only): ${pulled.out || pulled.error}`);
  if (!gitIn(clone, "merge-base", "--is-ancestor", merged, "HEAD").ok) throw new InstallStepFailure("2 (marketplace)", `${clone} was fast-forwarded but does not hold the merged commit ${short(merged)}: origin's main does not carry it yet`);
  log(`marketplace clone ${clone} holds ${short(merged)}`);
}

/** Step 3: the installed records are updated by the machine's update script. */
function updateInstalledRecords(root, env, steps) {
  const updated = steps.updateRecords(root, env, claudeCommand(env));
  if (!updated.ok) throw new InstallStepFailure("3 (records)", `scripts/update-plugins.sh failed: ${updated.out || updated.error}`);
  log("installed plugin records updated");
}

/** Step 4: every installed plugin of the marketplace runs the version the merged commit carries. */
function verifyInstalled(root, claudeDir, carried) {
  const installedFile = path.join(claudeDir, "plugins", "installed_plugins.json");
  let installed;
  try {
    installed = installedPlugins(installedFile, carried.marketplace, carried.plugins.map((p) => p.name));
  } catch (e) {
    throw new InstallStepFailure("4 (verify)", `${installedFile} cannot be read: ${e.message}`);
  }
  if (installed.length === 0) throw new InstallStepFailure("4 (verify)", `none of ${carried.plugins.map((p) => p.name).join(", ")} is installed from ${carried.marketplace} on this machine (${installedFile}), so nothing here runs the released version`);
  for (const name of installed) {
    const expected = carried.plugins.find((p) => p.name === name).version;
    const checked = capture(root, process.execPath, [path.join(SCRIPTS, "verify-install.mjs"), installedFile, path.join(claudeDir, "plugins", "cache", carried.marketplace), carried.marketplace, name, expected]);
    if (!checked.ok) throw new InstallStepFailure("4 (verify)", `${name} is not running v${expected} on this machine:\n${checked.out}\nRun scripts/update-plugins.sh and run make install-release again.`);
    log(`${name} v${expected} verified in every install row a session loads`);
  }
}

/** The repo's worktrees as git lists them, for `step`. */
function listWorktrees(root, step) {
  const listed = gitIn(root, "worktree", "list", "--porcelain");
  if (!listed.ok) throw new InstallStepFailure(step, `the worktrees cannot be listed: ${listed.out || listed.error}`);
  return listed.out;
}

/** Step 5: the worktree that has main checked out (the live plugin folder) is on the merged commit. */
function moveMainWorktree(root, merged) {
  const worktrees = listWorktrees(root, "5 (preview)");
  // CP-277: a live check holds the folder on purpose and its end brings main to origin's main, so this failure must not send anyone to check main out under it.
  const check = liveCheckOf(worktrees);
  if (check !== null) throw new InstallStepFailure("5 (preview)", `a live check of ${check.card} has ${check.path}, so the live plugin folder was not moved to ${short(merged)}; make live-check-end, run when that check is done, moves it, and nothing else of this release install is left`);
  const preview = mainWorktreeOf(worktrees);
  // CP-194: an install that moved nothing must not read as installed, so no worktree on main is a failure.
  if (preview === null) throw new InstallStepFailure("5 (preview)", `no worktree of ${root} has main checked out, so the live plugin folder was not moved to ${short(merged)}; check main out in the preview worktree and run make install-release again`);
  if (gitIn(preview, "merge-base", "--is-ancestor", merged, "HEAD").ok) {
    log(`main worktree ${preview} already holds ${short(merged)}`);
    return;
  }
  const forwarded = gitIn(preview, "merge", "--ff-only", merged);
  if (!forwarded.ok) throw new InstallStepFailure("5 (preview)", `${preview} (main) could not be fast-forwarded to ${short(merged)}: ${forwarded.out || forwarded.error}`);
  log(`main worktree ${preview} fast-forwarded to ${short(merged)}`);
}

/**
 * Step 6: the repo's main folder is on the merged commit, with the branch it has checked out, if any. People and sessions work in that folder, so anything the move could lose
 * leaves it untouched and fails the step: changed tracked files, a commit main does not carry, an untracked or ignored file the merged commit would overwrite.
 */
function moveMainFolder(root, merged) {
  const step = "6 (main folder)";
  const folder = mainFolderOf(listWorktrees(root, step));
  const untouched = (why) => new InstallStepFailure(step, `${folder} was left untouched, so sessions opened there still load older instructions than ${short(merged)}: ${why}`);
  const at = gitIn(folder, "rev-parse", "HEAD");
  if (!at.ok) throw untouched(`the commit it stands on cannot be read: ${at.out || at.error}`);
  if (at.out === merged) {
    log(`main folder ${folder} already stands on ${short(merged)}`);
    return;
  }
  if (!gitIn(folder, "merge-base", "--is-ancestor", at.out, merged).ok) {
    // a release install run again after a later one
    if (gitIn(folder, "merge-base", "--is-ancestor", at.out, "refs/remotes/origin/main").ok) {
      log(`main folder ${folder} is already past ${short(merged)} on main`);
      return;
    }
    throw untouched(`the commit it stands on, ${short(at.out)}, is not on main; push it to its card branch, put the folder on origin/main and run make install-release again`);
  }
  const changed = gitIn(folder, "status", "--porcelain", "--untracked-files=no");
  if (!changed.ok) throw untouched(`its changed files cannot be read: ${changed.out || changed.error}`);
  if (changed.stdout.trim() !== "") throw untouched(`it has changed tracked files; commit or undo them and run make install-release again:\n${changed.stdout.trimEnd()}`);
  // CP-380: by default git silently overwrites an ignored file the merged commit carries.
  const moved = gitIn(folder, "merge", "--ff-only", "--no-overwrite-ignore", merged);
  if (!moved.ok) throw untouched(moved.out || moved.error);
  log(`main folder ${folder} stands on ${short(merged)}`);
}

/** Installs the release at the commit `root` stands on, step by step. `steps.updateRecords` is the tests' seam for the machine's update script. */
export function installRelease(root, env, steps = { updateRecords }) {
  const claudeDir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  const { merged, carried } = readMerged(root);
  refreshMarketplace(claudeDir, carried.marketplace, merged);
  // CP-353: every desktop session here loads the live plugin folder, so a stale install record failing verify must not leave them all on the old plugin.
  const failures = [];
  attempt(failures, () => {
    updateInstalledRecords(root, env, steps);
    verifyInstalled(root, claudeDir, carried);
  });
  attempt(failures, () => moveMainWorktree(root, merged));
  attempt(failures, () => moveMainFolder(root, merged));
  if (failures.length > 0) throw new InstallFailed(failures);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const branch = process.argv[2];
    if (branch !== "main") throw new Error(`the merged branch must be main, the one the marketplace loads (got ${JSON.stringify(branch ?? "")}); run it as make install-release MERGED_BRANCH=main`);
    installRelease(path.resolve(SCRIPTS, ".."), process.env);
    console.log("release installed");
  } catch (e) {
    console.error(`install-release: ${e.message}`);
    process.exitCode = 1;
  }
}

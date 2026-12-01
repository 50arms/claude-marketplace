// CP-193: what every declared landing check shares (.danxbot/config/landing.json, run by the landing runner in its clean worktree at the batch's head).
// The runner reads a check's exit code: 0 passed, any other code failed, and FAULT_EXIT (79, the runner's own `BATTERY_FAULT_EXIT`) means the
// check could not run, so it judged nothing: the runner judges it again and the batch stays checking. A check that cannot run therefore never
// exits 1, and a check that ran and found a fault never exits 79.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const FAULT_EXIT = 79;

/** The commits the runner sets in every declared check's environment: the batch's base and head. */
export const BASE_ENV = "DANX_BATTERY_BASE";
export const HEAD_ENV = "DANX_BATTERY_HEAD";

/** A check that could not run (no verdict): thrown by a check, ends the process with FAULT_EXIT. */
export class CheckFault extends Error {}

const GIT_OUTPUT_MAX_BYTES = 256 * 1024 * 1024;

/** The batch's base and head from the environment; a check run without them has no batch to judge, which is a fault, never a pass. */
export function batchRange(env) {
  const base = env[BASE_ENV];
  const head = env[HEAD_ENV];
  if (!base || !head) throw new CheckFault(`${BASE_ENV} and ${HEAD_ENV} are not set: this check judges a batch's range, and only the landing runner names it`);
  return { base, head };
}

/** `git <args>` in `root`; a git that cannot answer is a fault of the check, never a verdict. */
export function git(root, ...args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: GIT_OUTPUT_MAX_BYTES });
  if (r.error || r.status !== 0) throw new CheckFault(`git ${args.join(" ")} failed: ${r.error?.message ?? r.stderr.trim()}`);
  return r.stdout;
}

/** The repo-relative paths the range changed and still holds (added, copied, modified, renamed), which are the files of the batch. */
export function changedFiles(root, base, head) {
  return git(root, "diff", "--name-only", "--diff-filter=ACMR", base, head).split("\n").filter(Boolean);
}

/** Runs `command` in `root`, its output passed through; the child's exit code, or a fault when the command cannot start. */
export function run(root, command, args, options = {}) {
  const r = spawnSync(command, args, { cwd: root, stdio: "inherit", windowsHide: true, ...options });
  if (r.error) throw new CheckFault(`could not run ${command}: ${r.error.message}`);
  if (r.status === null) throw new CheckFault(`${command} ended by signal ${r.signal}`);
  return r.status;
}

/** The runner's worktree is clean, so a check that needs the repo's dependencies readies them itself, from the lockfile and with no install scripts. */
export function ensureDependencies(root) {
  if (fs.existsSync(path.join(root, "node_modules", "js-yaml"))) return;
  const status = run(root, "npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { shell: process.platform === "win32" });
  if (status !== 0) throw new CheckFault(`npm ci failed (exit ${status}), so the repo's dependencies are not installed`);
}

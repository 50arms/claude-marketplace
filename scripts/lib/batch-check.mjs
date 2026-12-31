// CP-193: what the batch checks share (each a Makefile target that a step of the board's delivery profile names, run by the delivery runner in its clean worktree at the batch's head).
// Exit 0 passed and any other code failed, unless the check printed the no-verdict lines (below): it then could not run, so it judged nothing, and the runner
// judges it again while the batch stays checking. A check that cannot run also exits FAULT_EXIT (79), never 1, and a check that ran and found a fault never
// exits 79 and never prints those lines.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const FAULT_EXIT = 79;

/**
 * The runner runs each check as `make <command>`, and a failing make recipe always exits 2, so the exit code 79 never reaches it. The no-verdict signal that
 * survives make is these lines on standard output: `LANDING_CHECK_OUTCOME=no_verdict` and `LANDING_CHECK_REASON=<why>`. A check that could not run prints them
 * (and still exits FAULT_EXIT); a check that ran, passed or failed, never does.
 */
export const NO_VERDICT_LINE = "LANDING_CHECK_OUTCOME=no_verdict";

/** The two no-verdict lines for `reason`, the reason squeezed onto one line. */
export function noVerdictLines(reason) {
  return `${NO_VERDICT_LINE}\nLANDING_CHECK_REASON=${String(reason).replace(/\s+/g, " ").trim()}\n`;
}

/** The commits the runner sets in every check's environment: the batch's base and head. */
export const BASE_ENV = "DANX_BATTERY_BASE";
export const HEAD_ENV = "DANX_BATTERY_HEAD";

/** A check that could not run (no verdict): thrown by a check, ends the process with FAULT_EXIT. */
export class CheckFault extends Error {}

/** A check that ran and found the batch wrong: thrown by a check, ends the process with exit 1 and the message. */
export class CheckFailure extends Error {}

/** Ends the process the way `error` says: FAULT_EXIT for a fault, 1 for a failure; anything else is a bug of the check and is rethrown. */
export function exitFor(name, error) {
  if (error instanceof CheckFault) {
    process.stdout.write(noVerdictLines(`${name}: ${error.message}`));
    console.error(`${name}: no verdict: ${error.message}`);
    return FAULT_EXIT;
  }
  if (error instanceof CheckFailure) {
    console.error(`${name}: failed: ${error.message}`);
    return 1;
  }
  throw error;
}

const GIT_OUTPUT_MAX_BYTES = 256 * 1024 * 1024;

/** The batch's base and head from the environment; a check run without them has no batch to judge, which is a fault, never a pass. */
export function batchRange(env) {
  const base = env[BASE_ENV];
  const head = env[HEAD_ENV];
  if (!base || !head) throw new CheckFault(`${BASE_ENV} and ${HEAD_ENV} are not set: this check judges a batch's range, and only the delivery runner names it`);
  return { base, head };
}

/** `command args` in `root` with its output captured: `{ok, stdout, stderr, out, error}` (`out` both streams joined and trimmed); never throws, so a caller decides what a failure means. */
export function capture(root, command, args, options = {}) {
  const r = spawnSync(command, args, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: GIT_OUTPUT_MAX_BYTES, ...options });
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  return { ok: !r.error && r.status === 0, stdout, stderr, out: `${stdout}${stderr}`.trim(), error: r.error?.message };
}

/** `git <args>` in `root`; a git that cannot answer is a fault of the check, never a verdict. */
export function git(root, ...args) {
  const r = capture(root, "git", args);
  if (!r.ok) throw new CheckFault(`git ${args.join(" ")} failed: ${r.error ?? r.stderr.trim()}`);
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

const NPM_SHELL = process.platform === "win32";

/**
 * The runner's worktree is clean, so a check that needs the repo's dependencies readies them itself, from the lockfile and with no install scripts.
 * No npm is a fault of the machine (no verdict); an install that fails with npm present is the batch's own package.json or lockfile being wrong,
 * so it is a failed check naming the install failure.
 */
export function ensureDependencies(root) {
  if (fs.existsSync(path.join(root, "node_modules", "js-yaml"))) return;
  if (run(root, "npm", ["--version"], { stdio: "ignore", shell: NPM_SHELL }) !== 0) throw new CheckFault("npm cannot be run, so the repo's dependencies cannot be installed");
  const status = run(root, "npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { shell: NPM_SHELL });
  if (status !== 0) throw new CheckFailure(`npm ci failed (exit ${status}): the batch's package.json and package-lock.json cannot be installed (npm's output is above)`);
}

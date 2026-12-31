#!/usr/bin/env node
// The live check of a plugin card (`make live-check CARD=<id>`, `make live-check-end`): every Claude desktop session on this machine loads the plugin from one folder, the
// worktree that has `main` checked out, so a card's plugin runs in a real session only while that worktree stands at the card branch's tip.
//   start <card>  checks that worktree out, detached, at `origin/card/<card>`; refused unless it is clean and its main is origin's main
//   end           checks it out at main again, brings main to origin's main and proves the folder is clean and equal to it
import path from "node:path";
import { fileURLToPath } from "node:url";
import { capture } from "./lib/batch-check.mjs";
import { liveCheckLock, liveCheckOf, mainWorktreeOf } from "./lib/worktrees.mjs";

const CARD_ID = /^[A-Z][A-Z0-9-]*-[0-9]+$/;
const ORIGIN_MAIN = "refs/remotes/origin/main";

const log = (message) => console.log(message);

/** `git <args>` in `cwd`, its standard output; a git that fails is an error saying `what` could not be done and git's own words. */
function git(cwd, what, ...args) {
  const r = capture(cwd, "git", args);
  if (!r.ok) throw new Error(`${what}: ${r.out || r.error}`);
  return r.stdout.trim();
}

const short = (sha) => sha.slice(0, 10);

const listWorktrees = (root) => git(root, "the worktrees cannot be listed", "worktree", "list", "--porcelain");

/** Fetches `branches` of origin into their remote-tracking refs. */
function fetchBranches(cwd, ...branches) {
  git(cwd, `origin's ${branches.join(" and ")} cannot be fetched`, "fetch", "--quiet", "origin", ...branches.map((b) => `+refs/heads/${b}:refs/remotes/origin/${b}`));
}

/** Throws unless `folder`, which has main checked out, has no uncommitted or untracked file and stands at origin's main. */
function assertAtOriginMain(folder) {
  const changed = git(folder, `${folder} cannot be read`, "status", "--porcelain");
  if (changed !== "") throw new Error(`${folder} is not clean; commit or remove these first:\n${changed}`);
  const at = git(folder, `${folder} cannot be read`, "rev-parse", "HEAD");
  const origin = git(folder, "origin's main cannot be read", "rev-parse", ORIGIN_MAIN);
  if (at !== origin) throw new Error(`main in ${folder} stands at ${short(at)}, not at origin's main ${short(origin)}; bring it there first`);
}

/** Points the live plugin folder at the tip of `card`'s pushed branch. */
export function startLiveCheck(root, card) {
  if (!CARD_ID.test(card)) throw new Error(`name the card to check: make live-check CARD=<card id> (got ${JSON.stringify(card)})`);
  const worktrees = listWorktrees(root);
  const running = liveCheckOf(worktrees);
  if (running !== null) throw new Error(`a live check of ${running.card} already has ${running.path}; it ends with make live-check-end`);
  const folder = mainWorktreeOf(worktrees);
  if (folder === null) throw new Error("no worktree has main checked out, so there is no live plugin folder to point at the card");
  const branch = `card/${card}`;
  fetchBranches(root, "main", branch);
  assertAtOriginMain(folder);
  const tip = git(root, `origin's ${branch} cannot be read`, "rev-parse", `refs/remotes/origin/${branch}`);
  git(root, `${folder} cannot be taken for a live check`, "worktree", "lock", "--reason", liveCheckLock(card), folder);
  try {
    git(folder, `${folder} cannot be checked out at ${branch}`, "checkout", "--quiet", "--detach", tip);
  } catch (e) {
    git(root, `${e.message}\nand its lock cannot be taken off`, "worktree", "unlock", folder);
    throw e;
  }
  log(`${folder} now runs ${branch} at ${tip}: every desktop session on this machine loads it.`);
  log(`Put it back as soon as the check is done: make -C "${root.replaceAll("\\", "/")}" live-check-end`);
}

/** Puts the live plugin folder back on main, at origin's main. */
export function endLiveCheck(root) {
  const running = liveCheckOf(listWorktrees(root));
  if (running === null) throw new Error("no live check is running");
  const folder = running.path;
  // CP-277: main first, the proof after it, so no refusal below leaves every session on the card's plugin; the lock comes off last, so a failed end can be run again.
  git(folder, `${folder} cannot be checked out at main`, "checkout", "--quiet", "main");
  fetchBranches(folder, "main");
  // CP-277: a batch that merged during the check could not move this folder (step 5 of make install-release), so ending the check does.
  git(folder, `main in ${folder} cannot be brought to origin's main`, "merge", "--quiet", "--ff-only", ORIGIN_MAIN);
  assertAtOriginMain(folder);
  git(root, `the live check's lock on ${folder} cannot be taken off`, "worktree", "unlock", folder);
  log(`the live check of ${running.card} ended: ${folder} is clean and back on main at ${git(folder, `${folder} cannot be read`, "rev-parse", "HEAD")}, origin's main.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const [verb, card = ""] = process.argv.slice(2);
  try {
    if (verb === "start") startLiveCheck(root, card);
    else if (verb === "end") endLiveCheck(root);
    else throw new Error(`unknown step ${JSON.stringify(verb ?? "")}: start <card> or end`);
  } catch (e) {
    console.error(`live-check: ${e.message}`);
    process.exitCode = 1;
  }
}

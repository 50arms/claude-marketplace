import "../../50arms/tests/designated-test-container.mjs";
// CP-277: the live check of a plugin card (scripts/live-check.mjs, `make live-check` and `make live-check-end`) over scratch repositories.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { endLiveCheck, startLiveCheck } from "../live-check.mjs";

function git(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

/** A bare origin with main and card/CP-7, a checkout standing detached, and a `preview` worktree that has main. */
function world() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "live-check-"));
  const origin = path.join(base, "origin.git");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  git(base, "clone", "-q", origin, work);
  git(work, "config", "user.email", "t@example.com");
  git(work, "config", "user.name", "t");
  const commit = (text) => {
    fs.writeFileSync(path.join(work, "plugin.txt"), text);
    git(work, "add", "-A");
    git(work, "commit", "-qm", text);
    return git(work, "rev-parse", "HEAD");
  };
  const main = commit("main");
  git(work, "push", "-q", "origin", "HEAD:main");
  git(work, "checkout", "-q", "--detach");
  const tip = commit("card");
  git(work, "push", "-q", "origin", "HEAD:refs/heads/card/CP-7");
  const preview = path.join(base, "preview");
  git(work, "worktree", "add", "-q", preview, "main");
  /** A batch lands on origin's main while this machine's main stays behind. */
  const merge = () => {
    git(work, "checkout", "-q", "--detach", main);
    const merged = commit("merged");
    git(work, "push", "-q", "origin", "HEAD:main");
    return merged;
  };
  return { work, preview, main, tip, merge, head: () => git(preview, "rev-parse", "HEAD"), branch: () => git(preview, "branch", "--show-current") };
}

/** Runs `fn` and answers what it printed. */
function printed(fn) {
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(line);
  try {
    fn();
  } finally {
    console.log = log;
  }
  return lines.join("\n");
}

const start = (w, card = "CP-7") => printed(() => startLiveCheck(w.work, card));
const end = (w) => printed(() => endLiveCheck(w.work));

test("a live check puts the live folder at the card branch's tip and prints the tip and the command that puts it back", () => {
  const w = world();
  const out = start(w);
  assert.equal(w.head(), w.tip);
  assert.equal(w.branch(), "");
  assert.ok(out.includes(w.tip));
  assert.ok(out.includes(`make -C "${w.work}" live-check-end`));
});

test("ending a live check puts the folder back on main, and the next check can start", () => {
  const w = world();
  start(w);
  end(w);
  assert.equal(w.head(), w.main);
  assert.equal(w.branch(), "main");
  start(w);
  assert.equal(w.head(), w.tip);
});

test("ending a live check brings main to a batch that merged while it ran", () => {
  const w = world();
  start(w);
  const merged = w.merge();
  end(w);
  assert.equal(w.head(), merged);
  assert.equal(w.branch(), "main");
});

test("a live check is refused while the live folder has a file of its own, and nothing moves", () => {
  const w = world();
  fs.writeFileSync(path.join(w.preview, "live-edit.txt"), "x");
  assert.throws(() => start(w), /is not clean.*\n.*live-edit\.txt/);
  assert.equal(w.branch(), "main");
});

test("a live check is refused while main is not origin's main, and nothing moves", () => {
  const w = world();
  w.merge();
  assert.throws(() => start(w), /not at origin's main/);
  assert.equal(w.head(), w.main);
});

test("a live check is refused for a card with no pushed branch, and nothing moves", () => {
  const w = world();
  assert.throws(() => start(w, "CP-8"), /card\/CP-8 cannot be fetched/);
  assert.equal(w.branch(), "main");
});

test("a second live check is refused naming the card that has the folder", () => {
  const w = world();
  start(w);
  assert.throws(() => start(w), /a live check of CP-7 already has/);
  assert.equal(w.head(), w.tip);
});

test("a file left in the folder fails the end naming it, with the folder already on main, and the end can be run again", () => {
  const w = world();
  start(w);
  const left = path.join(w.preview, "left.txt");
  fs.writeFileSync(left, "x");
  assert.throws(() => end(w), /is not clean.*\n.*left\.txt/);
  assert.equal(w.branch(), "main");
  fs.rmSync(left);
  end(w);
  assert.throws(() => end(w), /no live check is running/);
});

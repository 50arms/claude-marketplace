#!/usr/bin/env node
// The housekeeping of the session root files (`<CLAUDE_PLUGIN_DATA>/session-roots/<session id>`, one line `{root, writer}`), which the hooks module cannot do itself: `$.fs`
// has no delete. A root file names the plugin folder a session runs and the engine pid that wrote it (hooks/update/session-update.ts).
//   node session-roots.mjs sweep <plugin data folder>              deletes every file whose writer no longer runs (every load does this)
//   node session-roots.mjs drop <plugin data folder> <engine pid>  deletes every file whose writer is that engine (a session.end that ends the process does this)
// Prints ONE JSON line `{ok: true, removed: [<file>...]}` or `{ok: false, reason}`. A file that is not a root file is left alone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isRunning } from "./lib/own-server.mjs";

const writerOf = (file) => {
  try {
    const record = JSON.parse(fs.readFileSync(file, "utf8"));
    return Number.isInteger(record?.writer) && record.writer > 0 ? record.writer : null;
  } catch {
    return null;
  }
};

/** Removes the files `doomed(writer)` names; returns the names removed. A directory that is not there is nothing to do. */
export function removeRoots(dataDir, doomed) {
  const dir = path.join(dataDir, "session-roots");
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const removed = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const writer = writerOf(file);
    if (writer === null || !doomed(writer)) continue;
    try {
      fs.rmSync(file);
      removed.push(name);
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }
  return removed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [mode, dataDir, pid] = process.argv.slice(2);
  let outcome;
  try {
    if (!dataDir) throw new Error("needs the plugin data folder");
    if (mode === "sweep") outcome = { ok: true, removed: removeRoots(dataDir, (writer) => !isRunning(writer)) };
    else if (mode === "drop" && /^[1-9][0-9]*$/.test(pid ?? "")) outcome = { ok: true, removed: removeRoots(dataDir, (writer) => writer === Number(pid)) };
    else throw new Error(`unknown mode ${JSON.stringify(mode)}, or no engine pid for drop`);
  } catch (err) {
    outcome = { ok: false, reason: err.message };
  }
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(outcome.ok ? 0 : 1);
}

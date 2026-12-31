#!/usr/bin/env node
// CP-193: the hooks-module check of the delivery runner's batch (`make hooks-modules`). A plugin whose
// hooks.json declares "modules" ships native function hooks; the engine loads a module whole or not at all and says nothing visible when one fails,
// so `claude plugin validate <plugin>` runs for each such plugin. The CLI is CLAUDE_BIN when set, else `claude` on PATH, else the Claude desktop app's own CLI
// (CLAUDE_CODE_EXECPATH of a Claude session, else the newest `claude-code/<version>/<hash>/claude.exe` under the app's data folder): the delivery runner's shell has no
// `claude` on PATH on a machine that only has the desktop app.
// Exit 0 every module valid, 1 a module is invalid (the tool's own output above says which), 79 the CLI cannot be found: no verdict.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CheckFault, run, exitFor } from "./lib/batch-check.mjs";
import { pluginsWithModules } from "./lib/plugins-with-modules.mjs";

/** Whether `command` can be started at all (its `--version` answers, whatever the answer). */
function canStart(command) {
  const r = spawnSync(command, ["--version"], { stdio: "ignore", windowsHide: true });
  return !r.error;
}

const byVersion = (a, b) => a.localeCompare(b, undefined, { numeric: true });

/** The newest `claude.exe` the desktop app keeps (`<dataRoot>/<profile>/claude-code/<version>/<hash>/claude.exe`; `dataRoot` is its Claude-Data folder), or null when there is none. */
export function desktopCli(dataRoot) {
  const found = [];
  // Folders only: the app also keeps plain files beside its version folders.
  const folders = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);
  for (const profile of folders(dataRoot)) {
    const versions = path.join(dataRoot, profile, "claude-code");
    for (const version of folders(versions).sort(byVersion)) {
      for (const hash of folders(path.join(versions, version))) {
        const exe = path.join(versions, version, hash, "claude.exe");
        if (fs.existsSync(exe)) found.push(exe);
      }
    }
  }
  return found.at(-1) ?? null;
}

/** The CLI command to run: CLAUDE_BIN, else `claude` when it starts, else the session's CLAUDE_CODE_EXECPATH, else the desktop app's newest CLI; `claude` when none is found (the check then reports it cannot be started). */
export function claudeCommand(env) {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN;
  if (canStart("claude")) return "claude";
  if (env.CLAUDE_CODE_EXECPATH && canStart(env.CLAUDE_CODE_EXECPATH)) return env.CLAUDE_CODE_EXECPATH;
  const local = env.LOCALAPPDATA ? desktopCli(path.join(env.LOCALAPPDATA, "Claude-Data")) : null;
  return local ?? "claude";
}

/** Validates each plugin's hooks modules; returns the exit code. `claudeCommand` is the CLI to run. */
export function validateModules(root, claudeCommand) {
  const plugins = pluginsWithModules(root);
  if (plugins.length > 0 && !canStart(claudeCommand)) {
    throw new CheckFault(`${plugins.join(", ")} declares hooks modules, so this check needs the claude CLI to validate them, and '${claudeCommand}' cannot be started (set CLAUDE_BIN to the claude executable)`);
  }
  let failed = 0;
  for (const plugin of plugins) {
    console.log(`Validating ${plugin}'s hooks modules...`);
    if (run(root, claudeCommand, ["plugin", "validate", plugin]) !== 0) failed += 1;
  }
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    process.exitCode = validateModules(root, claudeCommand(process.env));
  } catch (e) {
    process.exitCode = exitFor("check-hooks-modules", e);
  }
}

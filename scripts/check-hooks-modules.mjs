#!/usr/bin/env node
// CP-193: the hooks-module check of the landing runner's batch (.danxbot/config/landing.json), moved out of publish.sh. A plugin whose
// hooks.json declares "modules" ships native function hooks; the engine loads a module whole or not at all and says nothing visible when one fails,
// so `claude plugin validate <plugin>` runs for each such plugin. CLAUDE_BIN names the CLI when `claude` is not on PATH.
// Exit 0 every module valid, 1 a module is invalid (the tool's own output above says which), 79 the CLI cannot be found: no verdict.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CheckFault, FAULT_EXIT, run } from "./lib/landing-check.mjs";
import { pluginsWithModules } from "./lib/plugins-with-modules.mjs";

/** Whether `command` can be started at all (its `--version` answers, whatever the answer). */
function canStart(command) {
  const r = spawnSync(command, ["--version"], { stdio: "ignore", windowsHide: true });
  return !r.error;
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
    process.exitCode = validateModules(root, process.env.CLAUDE_BIN || "claude");
  } catch (e) {
    if (!(e instanceof CheckFault)) throw e;
    console.error(`check-hooks-modules: no verdict: ${e.message}`);
    process.exitCode = FAULT_EXIT;
  }
}

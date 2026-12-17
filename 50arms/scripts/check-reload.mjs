#!/usr/bin/env node
// The end of the update's step `update`: whether the desktop app has loaded the installed plugin into this session. On a marketplace install the plugin version the session
// runs (its own manifest, which its hooks module was loaded from) must be the version of the install Claude Code loads for the session's project folder (`loadedRow`): until then a server ended for the update would
// come back on the old one (the start script runs the version the session's hooks run). A plugin folder named to Claude Code always passes: its version is its folder's.
//   node check-reload.mjs <plugin folder> <project folder>
// Prints ONE JSON line: `{ok: true, version}`, `{ok: false, pending: <the installed version>, reason}` (not loaded yet: no failure by itself) or `{ok: false, reason, final?}`, where `final: true` is
// a reason no later check changes (any other may pass: every session on the computer shares the record, which can be locked for a moment). Exit 0 when the reload has come.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadedInstall, NotInstalledError, pluginInstallOf } from "./lib/plugin-update.mjs";

/** `{ok, ...}` for the plugin folder `root` and the session's project folder `projectDir`. Never throws. */
export function reloadCame(root, projectDir) {
  let own;
  try {
    own = JSON.parse(readFileSync(path.join(root, ".claude-plugin", "plugin.json"), "utf8")).version;
  } catch (err) {
    return { ok: false, reason: `the plugin's own manifest cannot be read (${err.code ?? err.message})` };
  }
  const install = pluginInstallOf(root);
  if (install.kind === "plugin_folder") return { ok: true, version: own };
  let loaded;
  try {
    loaded = loadedInstall(install, projectDir);
  } catch (err) {
    return { ok: false, reason: err.message, ...(err instanceof NotInstalledError ? { final: true } : {}) };
  }
  if (loaded.version !== own) return { ok: false, pending: loaded.version, reason: `the session runs plugin ${own}, but ${loaded.version} is installed at ${loaded.scope} scope` };
  return { ok: true, version: own };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [root, projectDir] = process.argv.slice(2);
  const outcome = root && projectDir ? reloadCame(root, projectDir) : { ok: false, final: true, reason: "needs the plugin folder and the project folder" };
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(outcome.ok ? 0 : 1);
}

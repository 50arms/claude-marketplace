#!/usr/bin/env node
// The end of the update's step `update`: whether the desktop app has loaded the installed plugin into this session. On a marketplace install the plugin version the session
// runs (its own manifest, which its hooks module was loaded from) must be the version installed for the session's folder: until then a server ended for the update would
// come back on the old one (the start script runs the version the session's hooks run). A plugin folder named to Claude Code always passes: its version is its folder's.
//   node check-reload.mjs <plugin folder> <session folder>
// Prints ONE JSON line: `{ok: true, version}`, `{ok: false, pending: <the installed version>, reason}` (not loaded yet: no failure by itself) or `{ok: false, reason, final?}`, where `final: true` is
// a reason no later check changes (any other may pass: every session on the computer shares the record, which can be locked for a moment). Exit 0 when the reload has come.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installedScopes, NotInstalledError, pluginInstallOf } from "./lib/plugin-update.mjs";

const same = (a, b) => path.resolve(a ?? "") === path.resolve(b ?? "");

/** `{ok, ...}` for the plugin folder `root` and the session's folder `projectDir`. Never throws. */
export function reloadCame(root, projectDir) {
  let own;
  try {
    own = JSON.parse(readFileSync(path.join(root, ".claude-plugin", "plugin.json"), "utf8")).version;
  } catch (err) {
    return { ok: false, reason: `the plugin's own manifest cannot be read (${err.code ?? err.message})` };
  }
  const install = pluginInstallOf(root);
  if (install.kind === "plugin_folder") return { ok: true, version: own };
  let scopes;
  try {
    scopes = installedScopes(install);
  } catch (err) {
    return { ok: false, reason: err.message, ...(err instanceof NotInstalledError ? { final: true } : {}) };
  }
  // the scopes that apply to this session's folder: the user scope, and a local or project scope of this very folder
  const applicable = scopes.filter((s) => s.scope === "user" || same(s.projectPath, projectDir));
  if (applicable.length === 0) return { ok: false, final: true, reason: `${install.key} is installed in no scope that covers ${projectDir}` };
  const behind = applicable.filter((s) => s.version !== own);
  if (behind.length > 0) return { ok: false, pending: [...new Set(behind.map((s) => s.version))].join(", "), reason: `the session runs plugin ${own}, but ${behind.map((s) => `${s.version} is installed at ${s.scope} scope`).join(", ")}` };
  return { ok: true, version: own };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [root, projectDir] = process.argv.slice(2);
  const outcome = root && projectDir ? reloadCame(root, projectDir) : { ok: false, final: true, reason: "needs the plugin folder and the session folder" };
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(outcome.ok ? 0 : 1);
}

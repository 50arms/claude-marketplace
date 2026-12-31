#!/usr/bin/env node
// Asks the desktop app to load the installed plugins into its open sessions again. The app does that whenever the content of Claude Code's record of installed plugins
// (`installed_plugins.json`) changes, once per change, and has no other request a plugin can make; installing a version that is already there changes nothing in the record.
// So this gives the plugin's own entries a new update time. Run only for a session that missed the reload its install caused.
//   node ask-reload.mjs <plugin folder>
// Prints ONE JSON line: `{ok: true}` or `{ok: false, reason, final?}`, where `final: true` is a reason no later ask changes.
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installedScopes, NotInstalledError, pluginInstallOf, registryFile } from "./lib/plugin-update.mjs";

/** Stamps the entries of the plugin in folder `root` with `now` (an ISO time). `{ok: true}`, or `{ok: false, reason, final?}` with the record left as it was. Never throws. */
export function askReload(root, now) {
  const install = pluginInstallOf(root);
  if (install.kind === "plugin_folder") return { ok: false, final: true, reason: `${root} is a plugin folder, not a marketplace install` };
  const file = registryFile(install);
  const draft = `${file}.${process.pid}.tmp`;
  try {
    installedScopes(install);
    const before = readFileSync(file, "utf8");
    const record = JSON.parse(before);
    for (const entry of record.plugins[install.key]) entry.lastUpdated = now;
    writeFileSync(draft, JSON.stringify(record, null, 2));
    // an install wrote the record meanwhile: that change makes the app reload, and this one would undo it
    if (readFileSync(file, "utf8") === before) renameSync(draft, file);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err.message.includes(file) ? err.message : `${file} could not be updated (${err.code ?? err.message})`, ...(err instanceof NotInstalledError ? { final: true } : {}) };
  } finally {
    rmSync(draft, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const root = process.argv[2];
  const outcome = root ? askReload(root, new Date().toISOString()) : { ok: false, final: true, reason: "needs the plugin folder" };
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(outcome.ok ? 0 : 1);
}

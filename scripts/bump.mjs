#!/usr/bin/env node
// The bump command (`make bump RELEASE_SIZE=<patch|minor|major>`), a command step of the repo's delivery profile that runs before the merge: the delivery
// runner runs it in a clean worktree at the batch's head and commits what it changed into the batch's one release commit, so the version rides in the checked batch.
// For each plugin whose directory the batch changed (its files between the merge base with origin/main and HEAD) it raises `version` in that plugin's
// manifest above the highest version origin/main ever carried for it, by the size, and writes into the plugin when each file that holds a text of its own was last changed
// (`refreshTextDates`); it changes nothing else. A batch that changed no plugin's directory changes
// nothing. A plugin whose manifest version at HEAD is already above that highest one was raised by this batch and is left as it is, so running it again changes nothing.
// It commits, pushes, tests and validates nothing: the batch checks judge the batch and the runner merges it.
// Exit 0 done (nothing to bump included), 1 refused or failed, with the reason on stderr. The last line it prints names what was raised.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { git } from "./lib/batch-check.mjs";
import { RELEASE_SIZES, compareVersions, manifestPath, raise, readMarketplace, versionOf } from "./lib/marketplace.mjs";

/** The repo-relative paths that changed between `base` and HEAD, deletions included: a plugin whose files were removed changed too. */
export function changedPaths(root, base) {
  return git(root, "diff", "--name-only", base, "HEAD").split("\n").filter(Boolean);
}

/** The plugins (of `marketplace`) with at least one changed path under their directory. */
export function changedPlugins(marketplace, paths) {
  return marketplace.plugins.filter((p) => paths.some((f) => f.startsWith(`${p.dir}/`)));
}

/**
 * The highest version any commit of origin/main gave the plugin's `manifest`, or null when main never held it.
 * CP-288: never main's current version alone. An installed plugin keeps the first copy it fetched of a version number, so a number main carried once is used up, even after main fell back below it.
 */
export function highestReleased(root, manifest) {
  const added = git(root, "log", "--format=", "-p", "--unified=0", "origin/main", "--", manifest);
  const versions = [...added.matchAll(/^\+.*"version"\s*:\s*"([0-9]+\.[0-9]+\.[0-9]+)"/gm)].map((m) => m[1]);
  return versions.sort(compareVersions).at(-1) ?? null;
}

/** `text` with the one `"version": "<from>"` value replaced by `to`, every other byte as it was. A manifest that does not hold exactly one such value is an error, never a guess. */
export function withVersion(text, from, to, where) {
  const pattern = new RegExp(String.raw`("version"\s*:\s*")` + from.replaceAll(".", String.raw`\.`) + '(")', "g");
  // CP-194: a manifest holding two such values cannot say which is the plugin's, and guessing would rewrite the wrong one.
  const found = text.match(pattern)?.length ?? 0;
  if (found !== 1) throw new Error(`${where} holds ${found} "version": "${from}" values, so the one to raise cannot be told`);
  return text.replace(pattern, `$1${to}$2`);
}

/** The plugin's record of when each file that holds a text of its own last changed: one `'<file>': '<time>',` line a file. */
export const TEXT_DATES_FILE = "hooks/reports/own-text-dates.ts";

/** Writes the time of each listed file's last commit into the plugin's record: an installed plugin has no history to ask. A plugin with no record has none written. */
export function refreshTextDates(root, dir) {
  const file = path.join(root, dir, TEXT_DATES_FILE);
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  const dated = text.replace(/^( {2}')([^']+)(': ')[^']*(',)$/gm, (_line, open, name, middle, close) => {
    const at = git(root, "log", "-1", "--format=%cI", "HEAD", "--", `${dir}/${name}`).trim();
    if (at === "") throw new Error(`${dir}/${TEXT_DATES_FILE} lists ${name}, which no commit holds`);
    return `${open}${name}${middle}${new Date(at).toISOString()}${close}`;
  });
  if (dated !== text) fs.writeFileSync(file, dated);
}

/** Raises each changed plugin's manifest and refreshes its text dates; returns `[{plugin, from, to}]` for what it raised. Throws on a tree that is not clean. */
export function bump(root, size) {
  if (!RELEASE_SIZES.includes(size)) throw new Error(`the release size must be one of ${RELEASE_SIZES.join(", ")} (got ${JSON.stringify(size)}); run it as make bump RELEASE_SIZE=<size>`);
  // CP-194: the runner commits whatever the bump changed, so a tree that already differs would fold unrelated changes into the release commit.
  const dirty = git(root, "status", "--porcelain").split("\n").filter(Boolean);
  if (dirty.length > 0) throw new Error(`the tree is not clean, so what the bump changes could not be told from what was already changed:\n${dirty.join("\n")}`);
  const baseRev = git(root, "merge-base", "origin/main", "HEAD").trim();
  const marketplace = readMarketplace(root);
  const raised = [];
  for (const plugin of changedPlugins(marketplace, changedPaths(root, baseRev))) {
    refreshTextDates(root, plugin.dir);
    const manifest = manifestPath(plugin.dir);
    const file = path.join(root, manifest);
    const text = fs.readFileSync(file, "utf8");
    const current = versionOf(text, manifest);
    const released = highestReleased(root, manifest);
    if (released === null) {
      console.log(`${plugin.name}: new in this batch (origin/main never held its manifest), its version ${current} stands`);
      continue;
    }
    // CP-194: the runner may run the bump again on a batch it already released; a second raise would skip a version.
    if (compareVersions(current, released) > 0) {
      console.log(`${plugin.name}: already raised by this batch to ${current}`);
      continue;
    }
    const next = raise(released, size);
    fs.writeFileSync(file, withVersion(text, current, next, manifest));
    raised.push({ plugin: plugin.name, from: current, to: next });
  }
  return raised;
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const size = process.argv[2];
  const raised = bump(root, size);
  if (raised.length === 0) console.log(`no plugin's directory changed in this batch: nothing was raised`);
  else console.log(raised.map((r) => `${r.plugin} ${r.from} -> ${r.to}`).join(", ") + ` (${size} release)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`bump: ${e.message}`);
    process.exitCode = 1;
  }
}

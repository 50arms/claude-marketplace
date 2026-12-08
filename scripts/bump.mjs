#!/usr/bin/env node
// The bump command (`make bump RELEASE_SIZE=<patch|minor|major>`), a command step of the repo's landing profile that runs before the merge: the landing
// runner runs it in a clean worktree at the batch's head and commits what it changed into the batch's one release commit, so the version rides in the checked batch.
// For each plugin whose directory the batch changed (its files between the merge base with origin/main and HEAD) it raises `version` in that plugin's
// manifest by the size, and changes nothing else. A batch that changed no plugin's directory changes nothing. It bumps what a batch has not already bumped:
// a plugin whose manifest version at HEAD is not the one at the merge base was raised by this batch and is left as it is, so running it again changes nothing.
// It commits, pushes, tests and validates nothing: the landing checks judge the batch and the runner lands it.
// Exit 0 done (nothing to bump included), 1 refused or failed, with the reason on stderr. The last line it prints names what was raised.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RELEASE_SIZES, manifestPath, raise, readMarketplace, versionOf } from "./lib/marketplace.mjs";

function git(root, ...args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.error?.message ?? r.stderr.trim()}`);
  return r.stdout;
}

/** The repo-relative paths that changed between `base` and HEAD, deletions included: a plugin whose files were removed changed too. */
export function changedPaths(root, base) {
  return git(root, "diff", "--name-only", base, "HEAD").split("\n").filter(Boolean);
}

/** The plugins (of `marketplace`) with at least one changed path under their directory. */
export function changedPlugins(marketplace, paths) {
  return marketplace.plugins.filter((p) => paths.some((f) => f.startsWith(`${p.dir}/`)));
}

/** `text` with the one `"version": "<from>"` value replaced by `to`, every other byte as it was. A manifest that does not hold exactly one such value is an error, never a guess. */
export function withVersion(text, from, to, where) {
  const pattern = new RegExp(String.raw`("version"\s*:\s*")` + from.replaceAll(".", String.raw`\.`) + '(")', "g");
  const found = text.match(pattern)?.length ?? 0;
  if (found !== 1) throw new Error(`${where} holds ${found} "version": "${from}" values, so the one to raise cannot be told`);
  return text.replace(pattern, `$1${to}$2`);
}

/** Raises each changed plugin's manifest; returns `[{plugin, from, to}]` for what it raised. Throws on a tree that is not clean. */
export function bump(root, size, base) {
  if (!RELEASE_SIZES.includes(size)) throw new Error(`the release size must be one of ${RELEASE_SIZES.join(", ")} (got ${JSON.stringify(size)}); run it as make bump RELEASE_SIZE=<size>`);
  const dirty = git(root, "status", "--porcelain").split("\n").filter(Boolean);
  if (dirty.length > 0) throw new Error(`the tree is not clean, so what the bump changes could not be told from what was already changed:\n${dirty.join("\n")}`);
  const baseRev = base ?? git(root, "merge-base", "origin/main", "HEAD").trim();
  const marketplace = readMarketplace(root);
  const raised = [];
  for (const plugin of changedPlugins(marketplace, changedPaths(root, baseRev))) {
    const manifest = manifestPath(plugin.dir);
    const file = path.join(root, manifest);
    const text = fs.readFileSync(file, "utf8");
    const current = versionOf(text, manifest);
    const baseText = spawnSync("git", ["show", `${baseRev}:${manifest}`], { cwd: root, encoding: "utf8", windowsHide: true });
    if (baseText.status !== 0) {
      console.log(`${plugin.name}: new in this batch (no manifest at ${baseRev.slice(0, 10)}), its version ${current} stands`);
      continue;
    }
    if (versionOf(baseText.stdout, `${manifest} at ${baseRev.slice(0, 10)}`) !== current) {
      console.log(`${plugin.name}: already raised by this batch to ${current}`);
      continue;
    }
    const next = raise(current, size);
    fs.writeFileSync(file, withVersion(text, current, next, manifest));
    raised.push({ plugin: plugin.name, from: current, to: next });
  }
  return raised;
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const [size, baseFlag, base] = process.argv.slice(2);
  const raised = bump(root, size, baseFlag === "--base" ? base : undefined);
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

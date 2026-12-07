#!/usr/bin/env node
// CP-193: the frontmatter-lint check of the landing runner's batch (.danxbot/config/landing.json): readies the repo's dependencies (the lint
// parses YAML with js-yaml, and the runner's worktree is clean), then runs scripts/lint-frontmatter.js over the whole repo.
// Exit 0 clean, 1 a file failed (the lint's own output names it) or the batch's own package.json / lockfile cannot be installed, 79 npm cannot be run: no verdict.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureDependencies, exitFor, run } from "./lib/landing-check.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try {
  ensureDependencies(root);
  process.exitCode = run(root, process.execPath, [path.join(root, "scripts", "lint-frontmatter.js"), root]);
} catch (e) {
  process.exitCode = exitFor("check-frontmatter", e);
}

// Folders laid out as git lays them, for code that reads which repository a folder belongs to: a main checkout and a linked worktree of it.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export function layRepo(dir) {
  const main = path.join(dir, "repo");
  const worktree = path.join(dir, "repo-worktree");
  const gitDir = path.join(main, ".git", "worktrees", "repo-worktree");
  for (const folder of [gitDir, path.join(main, "src"), worktree]) mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(gitDir, "commondir"), "../..\n");
  writeFileSync(path.join(worktree, ".git"), `gitdir: ${gitDir}\n`);
  return { main, worktree };
}

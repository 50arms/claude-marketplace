// The repo's worktrees as `git worktree list --porcelain` names them: which one has `main` checked out (the live plugin folder), which one a live check has out,
// and which one is the repo's main folder.

// CP-277: a live check is recorded as git's own lock on the worktree it took, so the command that ends it finds the folder again while no worktree has main checked out,
// and a second check is refused by git itself.
const LIVE_CHECK_LOCK = "live-check ";

/** The lock reason a live check of `card` puts on the worktree it takes. */
export const liveCheckLock = (card) => `${LIVE_CHECK_LOCK}${card}`;

/** Every worktree: its directory, its branch ref (null when detached) and its lock reason (null when it has none). */
function worktreesOf(porcelain) {
  return porcelain
    .split(/\r?\n\r?\n/)
    .filter((block) => block.trim() !== "")
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const valueOf = (key) => lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1) ?? null;
      return { path: valueOf("worktree"), branch: valueOf("branch"), lock: valueOf("locked") };
    });
}

/** The worktree directory with `refs/heads/main` checked out; null when none has. */
export function mainWorktreeOf(porcelain) {
  return worktreesOf(porcelain).find((w) => w.branch === "refs/heads/main")?.path ?? null;
}

/** The repo's main folder: the one its `.git` is in, which sessions are opened in. Git always lists it first, whatever it has checked out. */
export function mainFolderOf(porcelain) {
  return worktreesOf(porcelain)[0].path;
}

/** The live check that is running: the worktree it took and the card it checks; null when none is. */
export function liveCheckOf(porcelain) {
  const taken = worktreesOf(porcelain).find((w) => w.lock?.startsWith(LIVE_CHECK_LOCK));
  return taken === undefined ? null : { path: taken.path, card: taken.lock.slice(LIVE_CHECK_LOCK.length) };
}

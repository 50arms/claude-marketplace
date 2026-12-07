// A card session works in its card's worktree. The check (guard.ts) moves the main conversation of a session that holds a card into that card's worktree just before it starts a sub-agent or edits a
// file; the worktree is made with the command the card's repo declares (`worktree_card_command` on its dashboard row), an argument list with a `{card}` token that exits 0 and prints the worktree's
// absolute path as its last line, the contract a fix job's `worktree_command` has (ready/connect-job.ts `worktreePathOf`). Running it again for a card that has its worktree prints the same path. The plugin
// names no command of its own. The pure part is here; every `$` call is in the hooks module.

// The repo of a card is its board's `repo_name`: the card's `board_id` (`GET /api/issues/<card>`) and the board's row (`GET /api/boards/<board_id>`). Both reads need only the permission to view cards,
// where the boards list needs another one an agent's key does not have until a person approves it. An answer that names no board, or a board that names no repo, is a failure, never a default repo.
export function boardIdOf(issue: unknown, card: string): number {
  const id = (issue as { board_id?: unknown } | null)?.board_id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new Error(`bad_response: the read of ${card} answered no board_id`)
  return id
}

export function repoOfBoard(board: unknown, id: number): string {
  const repo = (board as { repo_name?: unknown } | null)?.repo_name
  if (typeof repo !== 'string' || repo === '') throw new Error(`bad_response: the read of board ${id} answered no repo_name`)
  return repo
}

// What a card's repo declares: nothing (its sessions are left as they are), or the argument list that makes a card's worktree, and the repo's GitHub remote that the session's checkout is matched with.
export type CardForm = { kind: 'none' } | { kind: 'declared'; repo: string; template: string[]; remote: { owner: string; repo: string } | null }
export type Declared = Extract<CardForm, { kind: 'declared' }>

const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''

// The card form of the repo's worktree command, as `GET /api/repos/:repo` answers it. null is no declaration; anything else that is not an argument list naming `{card}` is a failure, never no declaration.
export function cardFormOf(repo: string, row: unknown): CardForm {
  const declared = (row as { worktree_card_command?: unknown } | null)?.worktree_card_command
  if (declared === null) return { kind: 'none' }
  if (!Array.isArray(declared) || declared.length === 0 || !declared.every(isText) || !declared.some(arg => arg.includes('{card}'))) {
    throw new Error('bad_response: the repo row answered no worktree_card_command (null, or an argument list naming {card})')
  }
  const remote = (row as { github_remote?: { owner?: unknown; repo?: unknown } | null }).github_remote
  return { kind: 'declared', repo, template: declared, remote: isText(remote?.owner) && isText(remote?.repo) ? { owner: remote.owner, repo: remote.repo } : null }
}

export const cardArgv = (template: readonly string[], card: string): string[] => template.map(arg => arg.replaceAll('{card}', card))

// What the plugin keeps of a session's worktree, in `$.state` so a module reload keeps it: the card it concerns, whether the plugin accepted the worktree the session stands in as that card's, whether the plugin
// moved the session in (only then does it move it out), a fix job's own worktree (`path` null: the job has none), what was last told about a failure (told once), and the shared checkout it judged to be another repo's.
export type CardWorktree = { card: string; accepted: boolean; entered: boolean; job: { path: string | null } | null; told: string | null; other: string | null }

// Where the session stands, from ONE git call: `git rev-parse --path-format=absolute --git-dir --git-common-dir --show-toplevel --abbrev-ref HEAD`. The first two differ in a linked worktree and are equal in a
// main checkout. The branch is `HEAD` while it is detached (a rebase, a checkout of a commit): then there is none. Git that cannot answer (no checkout, no git, a repo with no commit) is `unknown`, never a guess.
export const GIT_QUESTION = ['git', 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel', '--abbrev-ref', 'HEAD'] as const
export type Standing = { kind: 'main'; top: string } | { kind: 'linked'; branch: string | null; folder: string } | { kind: 'unknown'; why: string }

export function standingOf(run: { exitCode: number; stdout: string; stderr: string }): Standing {
  if (run.exitCode !== 0) return { kind: 'unknown', why: `git exited ${run.exitCode}${run.stderr.trim() === '' ? '' : `: ${run.stderr.trim().slice(0, 200)}`}` }
  const lines = run.stdout.split(/\r?\n/).map(l => l.trim()).filter(l => l !== '')
  if (lines.length !== 4) return { kind: 'unknown', why: `git answered ${lines.length} lines, not 4` }
  const [gitDir, common, top, head] = lines
  if (gitDir === common) return { kind: 'main', top }
  return { kind: 'linked', branch: head === 'HEAD' ? null : head, folder: top.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) ?? '' }
}

const CARD_BRANCH = /^card\/([A-Z][A-Z0-9]*-[0-9]+)$/

// the card whose branch the session stands on, when it is another card's
export const otherCardOf = (standing: Standing, card: string): string | null => {
  if (standing.kind !== 'linked' || standing.branch === null) return null
  const m = CARD_BRANCH.exec(standing.branch)
  return m !== null && m[1] !== card ? m[1] : null
}

// A worktree is the card's when its branch is `card/<card>`, its folder is named after the card, or the plugin already accepted it for this card (paths are never compared: they differ in slashes and case
// on Windows). Once accepted, only another card's branch or a main checkout ends that.
export function isCardsWorktree(standing: Standing, card: string, accepted: boolean): boolean {
  if (standing.kind !== 'linked') return false
  if (standing.branch === `card/${card}` || standing.folder.toLowerCase() === card.toLowerCase()) return true
  return accepted && otherCardOf(standing, card) === null
}

// The only places a step is ever refused for a worktree: a repo's main checkout and another card's branch. Both have a way out the session takes by itself (EnterWorktree goes straight from one worktree to another of
// the same repo).
export const refusable = (standing: Standing, card: string): boolean => standing.kind === 'main' || otherCardOf(standing, card) !== null

const whereOf = (standing: Standing, card: string): string => {
  const other = otherCardOf(standing, card)
  return other !== null ? `in the worktree of ${other}` : standing.kind === 'main' ? "in the repo's shared checkout" : 'in another folder'
}

// The way out of every refusal: it needs nothing from 50 Arms.
const wayOut = (card: string) => `To go on: find or make ${card}'s worktree by this repo's own instructions and call EnterWorktree with its path; every step then goes through.`

// The refusals. Each names the cause, then the one way out.
// Refusal (section 565 "Refusals" of the event-system plan): the plugin's own check decides this, so it stays code.
export const refusedText = (card: string, standing: Standing, cause: string): string =>
  `This step is refused: ${cause}, and this session, which holds ${card}, stands ${whereOf(standing, card)}, not in ${card}'s worktree. ${wayOut(card)}`

// Refusal (section 565 "Refusals" of the event-system plan): the plugin's own check decides this, so it stays code.
export const movedText = (card: string, path: string): string =>
  `This edit was not made: the session has just been moved into ${card}'s worktree at ${path}, so a path chosen before the move may name the shared copy. Repeat the same edit on the same file under ${path}; later edits go through.`

// told when the step goes on after a failure: where the session stands needs no refusal
export const wentOnText = (card: string, cause: string): string =>
  `The plugin could not put this session in ${card}'s worktree (${cause}). This step goes on where the session stands. If ${card} has a worktree, work in it by its full path.`

// told when taking the session out of the worktree failed: the one call to make
export const leaveFailedText = (card: string, cause: string): string =>
  `The plugin could not take this session out of ${card}'s worktree (${cause}). Call ExitWorktree with action keep when you are done there; nothing is lost.`

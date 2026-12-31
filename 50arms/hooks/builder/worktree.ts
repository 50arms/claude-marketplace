// A card session works in its card's worktree. The check (guard.ts) moves the main conversation of a session that holds a card into that card's worktree just before it starts a sub-agent or edits a
// file; the worktree is made with the command the card's repo declares (`worktree_card_command` on its dashboard row), an argument list with a `{card}` token that exits 0 and prints the worktree's
// absolute path as its last line, the contract a fix job's `worktree_command` has (ready/connect-job.ts `worktreePathOf`). Running it again for a card that has its worktree prints the same path. The plugin
// names no command of its own. The pure part is here; every `$` call is in the hooks module.

import { CARD_ID } from '../plan/card-ref'

// The repo of a card is its board's `repo_name`: the card's `board_id` (`GET /api/issues/<card>`) and the board's row (`GET /api/boards/<board_id>`). Both reads need only the permission to view cards,
// where the boards list needs another one an agent's key does not have until a person approves it. An answer that names no board or no type, or a board that names no repo, is a failure, never a default.
// `isJob`: a Job card of any kind (a red batch, a failed deploy, a runner start, a task), for which no card worktree is ever made.
export function cardRowOf(issue: unknown, card: string): { boardId: number; isJob: boolean } {
  const { board_id: boardId, type } = (issue ?? {}) as { board_id?: unknown; type?: unknown }
  if (typeof boardId !== 'number' || !Number.isSafeInteger(boardId) || boardId <= 0) throw new Error(`bad_response: the read of ${card} answered no board_id`)
  if (!isText(type)) throw new Error(`bad_response: the read of ${card} answered no type`)
  return { boardId, isJob: type === 'Job' }
}

export function repoOfBoard(board: unknown, id: number): string {
  const repo = (board as { repo_name?: unknown } | null)?.repo_name
  if (typeof repo !== 'string' || repo === '') throw new Error(`bad_response: the read of board ${id} answered no repo_name`)
  return repo
}

// What a card's repo declares: nothing (its sessions are left as they are), or the argument list that makes a card's worktree, and the repo's GitHub remote (`owner/repo`) that the session's checkout is matched with.
export type CardForm = { kind: 'none' } | { kind: 'declared'; repo: string; template: string[]; remote: string | null }

const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''

// The card form of the repo's worktree command, as `GET /api/repos/:repo` answers it. null is no declaration; anything else that is not an argument list naming `{card}` is a failure, never no declaration.
export function cardFormOf(repo: string, row: unknown): CardForm {
  const declared = (row as { worktree_card_command?: unknown } | null)?.worktree_card_command
  if (declared === null) return { kind: 'none' }
  if (!Array.isArray(declared) || declared.length === 0 || !declared.every(isText) || !declared.some(arg => arg.includes('{card}'))) {
    throw new Error('bad_response: the repo row answered no worktree_card_command (null, or an argument list naming {card})')
  }
  const remote = (row as { github_remote?: { owner?: unknown; repo?: unknown } | null }).github_remote
  return { kind: 'declared', repo, template: declared, remote: isText(remote?.owner) && isText(remote?.repo) ? `${remote.owner}/${remote.repo}` : null }
}

// On a Windows host a bare `bash` on the PATH can be WSL's (System32\\bash.exe), which has another home folder and none of the machine's records, so the repo's command runs under Git for Windows' own bash, named by
// path. The folders are the ones the environment names (never a user's own path): the Program Files folders, then a per-user install under the local app data folder.
export type WindowsEnv = { ProgramFiles?: string; programFilesX86?: string; LOCALAPPDATA?: string }
export function gitBashCandidates(env: WindowsEnv): string[] {
  const under = (root: string | undefined, ...rest: string[]) => (isText(root) ? [[root.replace(/[\\/]+$/, ''), ...rest].join('\\')] : [])
  return [...under(env.ProgramFiles, 'Git', 'bin', 'bash.exe'), ...under(env.programFilesX86, 'Git', 'bin', 'bash.exe'), ...under(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')]
}

// The argument list to run: a first word of exactly `bash` on a Windows host (`windows`) becomes Git for Windows' bash (`found`, the first candidate that exists, null for none); every other list, and every other host, runs as given.
// None found is the failure, never the bare `bash`.
export function worktreeProgram(argv: readonly string[], windows: boolean, candidates: readonly string[], found: string | null): { argv: string[] } | { error: string } {
  if (!windows || argv[0] !== 'bash') return { argv: [...argv] }
  if (found === null) {
    return { error: `the repo's worktree command starts with bash, which needs Git for Windows' bash on this machine, and none was found (looked in ${candidates.length === 0 ? 'no folder: ProgramFiles, ProgramFiles(x86) and LOCALAPPDATA are not set' : candidates.join(', ')})` }
  }
  return { argv: [found, ...argv.slice(1)] }
}

export const cardArgv = (template: readonly string[], card: string): string[] => template.map(arg => arg.replaceAll('{card}', card))

// What the session holds and where it works on it, in `$.state` so a module reload keeps it. `card`: the card 50 Arms last answered the session holds, so a load that could not read it changes nothing (no record: it
// answered none, or that the session's key has ended). `job`: the worktree a fix job's connect prepared. `tree`: the card's worktree by its path, as the repo's command gave it or a step found the session in it. `stays`: another
// folder the check settled on after a failure. `last`: what the check's last decision did, until a step finds the session in the card's worktree or the session moves itself; `shut`: it refused, and the app then refused the
// session its way out. `ended`: the card's work is over (a transition answered it Done or Cancelled), so the session has left its worktree and the check moves it there no more, while it still holds the card until it, or the
// ready loop's clear, lets go of it.
export type CardWorktree = { card: string; job: string | null; tree: string | null; stays: string | null; last: 'refused' | 'shut' | 'moved' | null; ended: boolean }
export const heldCard = (card: string): CardWorktree => ({ card, job: null, tree: null, stays: null, last: null, ended: false })

// The session's cards beside the one it holds, each with a record of its own: one it claimed (`job` null), or a fix job it accepted, whose worktree is `job`.
export const besideWith = (cards: CardWorktree[], card: string, job: string | null): CardWorktree[] =>
  cards.some(record => record.card === card) ? cards.map(record => (record.card === card ? { ...record, job: job ?? record.job } : record)) : [...cards, { ...heldCard(card), job }]
export const besideWithout = (cards: CardWorktree[], card: string): CardWorktree[] => (cards.some(record => record.card === card) ? cards.filter(record => record.card !== card) : cards)

// The card states in which a card's work is over
const ENDED_STATUSES: readonly string[] = ['Done', 'Cancelled']

// What a transition's answer says of the card it moved (`POST /api/issues/<card>/transition` answers the card's row as `issue`): its id, and whether its work is over. An answer with no such row is a failure, never a guess.
export function movedCardOf(body: unknown): { card: string; ended: boolean } {
  const issue = (body as { issue?: { id?: unknown; status?: unknown } } | null)?.issue
  if (!isText(issue?.id) || !isText(issue?.status)) throw new Error('bad_response: the transition answered no card id or status')
  return { card: issue.id, ended: ENDED_STATUSES.includes(issue.status) }
}

// Where the session stands, from ONE git call: `git rev-parse --path-format=absolute --git-dir --git-common-dir --show-toplevel --abbrev-ref HEAD`. The first two differ in a linked worktree and are equal in a
// main checkout. The branch is `HEAD` while it is detached (a rebase, a checkout of a commit): then there is none. Git that cannot answer (no checkout, no git, a repo with no commit) is `unknown`, never a guess.
export const GIT_QUESTION = ['git', 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel', '--abbrev-ref', 'HEAD'] as const
export type Standing = { kind: 'main'; top: string } | { kind: 'linked'; top: string; branch: string | null } | { kind: 'unknown'; top: ''; why: string }
export const unknownStanding = (why: string): Standing => ({ kind: 'unknown', top: '', why })

export function standingOf(run: { exitCode: number; stdout: string; stderr: string }): Standing {
  if (run.exitCode !== 0) return unknownStanding(`git exited ${run.exitCode}${run.stderr.trim() === '' ? '' : `: ${run.stderr.trim().slice(0, 200)}`}`)
  const lines = run.stdout.split(/\r?\n/).map(l => l.trim()).filter(l => l !== '')
  if (lines.length !== 4) return unknownStanding(`git answered ${lines.length} lines, not 4`)
  const [gitDir, common, top, head] = lines
  return gitDir === common ? { kind: 'main', top } : { kind: 'linked', top, branch: head === 'HEAD' ? null : head }
}

// The repo's main checkout, from ONE git call run anywhere in the repo, a linked worktree included: `git worktree list --porcelain` lists the main worktree first. A job's worktree is made from there, so a
// session standing in a card's worktree gets the job's worktree beside that worktree, never inside it. A bare repo has no main checkout, and git that cannot answer is the error, never a guess.
export const MAIN_CHECKOUT_QUESTION = ['git', 'worktree', 'list', '--porcelain'] as const
export function mainCheckoutOf(run: { exitCode: number; stdout: string; stderr: string }): { path: string } | { error: string } {
  if (run.exitCode !== 0) return { error: `git could not list the repo's worktrees (it exited ${run.exitCode}${run.stderr.trim() === '' ? '' : `: ${run.stderr.trim().slice(0, 200)}`})` }
  const first = run.stdout.split(/\r?\n\r?\n/)[0].split(/\r?\n/).map(l => l.trim())
  const path = first[0]?.startsWith('worktree ') ? first[0].slice('worktree '.length).trim() : ''
  if (path === '') return { error: "git listed no main checkout of this session's repo" }
  if (first.includes('bare')) return { error: `this session's repo at ${path} is bare, so it has no main checkout to make a worktree from` }
  return { path }
}

// The same folder as text: paths differ in slashes and case on Windows. Two texts this cannot match cost one more decision, never a refusal for ever (guard.ts, row 4).
const plain = (path: string) => path.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()
export const sameFolder = (a: string, b: string): boolean => plain(a) === plain(b)

// A file path below `folder`, in the same spelling as `sameFolder`. A path with a `.` or `..` part is never below it: such a path can climb out of the folder it names first.
export const isBelowFolder = (path: string, folder: string): boolean => {
  const file = plain(path)
  return !file.split('/').some(part => part === '.' || part === '..') && file.startsWith(`${plain(folder)}/`)
}

const CARD_BRANCH = new RegExp(`^card/(${CARD_ID.source})$`, 'u')

// the card whose branch the session stands on, when it is another card's
export const otherCardOf = (standing: Standing, card: string): string | null => {
  if (standing.kind !== 'linked' || standing.branch === null) return null
  const m = CARD_BRANCH.exec(standing.branch)
  return m !== null && m[1] !== card ? m[1] : null
}

const isFolder = (standing: Standing, folder: string | null): boolean => folder !== null && sameFolder(folder, standing.top)
const isNamedFor = (folder: string, card: string): boolean => plain(folder).split('/').at(-1) === card.toLowerCase()

// THE question of the check: is this folder the card's worktree? A worktree on the card's branch or named after the card, and, whatever it is called and whatever branch is checked out there, a fix job's own and the path the repo's
// command gave.
export const isCardsWorktree = (standing: Standing, { card, job, tree }: CardWorktree): boolean =>
  standing.kind === 'linked' && (isFolder(standing, job) || isFolder(standing, tree) || standing.branch === `card/${card}` || isNamedFor(standing.top, card))

// Where the session may work on its card: there, or in the folder the check settled on.
export const isRightPlace = (standing: Standing, record: CardWorktree): boolean => isCardsWorktree(standing, record) || isFolder(standing, record.stays)

// Whether the session, whose own folder is `root` and of which git answered `standing`, stands where it was put for its card, so it leaves that place when the card ends or is let go. The folder decides by its path too: the
// repo's clean-up of a finished card can remove the worktree but not the folder the session holds, and git in that folder then answers the checkout around it.
export const standsInCardsPlace = (root: string, standing: Standing, record: CardWorktree): boolean =>
  [record.job, record.tree, record.stays].some(folder => folder !== null && sameFolder(folder, root)) || isNamedFor(root, record.card) || isRightPlace(standing, record)

// The only places a step is ever refused for a worktree: a repo's main checkout and another card's branch. From both the app lets the session enter a worktree of the same repo.
export const isRefusable = (standing: Standing, card: string): boolean => standing.kind === 'main' || otherCardOf(standing, card) !== null

// The refusal of a failed move: the cause, then the way out, which needs nothing from 50 Arms. The `cd` is part of it: the app refuses EnterWorktree into the folder the shell is in.
// Refusal (section 565 "Refusals" of the event-system plan): the plugin's own check decides this, so it stays code.
export function refusedText(card: string, standing: Standing, cause: string): string {
  const other = otherCardOf(standing, card)
  const where = other === null ? 'a shared checkout' : `the worktree of ${other}`
  const leaveFirst = other === null ? '' : ' If the app answers that switching is limited, call ExitWorktree with action keep first.'
  return `This step is refused: ${cause}, and this session, which works on ${card}, stands in ${where}, not in ${card}'s worktree. To go on: find or make ${card}'s worktree by this repo's own instructions, go back to this session's own folder with \`cd "${standing.top}"\` (the app refuses to enter the folder the shell is in), then call EnterWorktree with the worktree's path; every step then goes through.${leaveFirst} None of that needs 50 Arms. If the app still refuses that call, repeat this step.`
}

// Refusal (section 565 "Refusals" of the event-system plan): the plugin's own check decides this, so it stays code.
export const movedText = (card: string, path: string): string =>
  `This edit was not made: the session has just been moved into ${card}'s worktree at ${path}, so a path chosen before the move may name the shared copy. Repeat the edit: on the same file under ${path}, or on the same path when the file is outside the repo.`

// told once, when a step goes on although the session is not in its card's worktree
export const wentOnText = (card: string, cause: string): string =>
  `The plugin could not put this session in ${card}'s worktree (${cause}). Its edits and sub-agent starts go on where it stands, and the plugin does not try again there. Work in ${card}'s worktree by its full path, or enter it with EnterWorktree once that is possible.`

// told when the session was taken out of the worktree (`from`) and stands in `to`: its relative paths and plain git commands act on another checkout from here on
export const leftText = (card: string, from: string, to: string): string =>
  `The plugin took this session out of ${card}'s worktree, because the session let go of ${card} or its work is over. This session now stands in ${to}, which other sessions may use too: a relative path, and a git command that names no folder, act there and say nothing of ${card}. The worktree it left is ${from}, which this move did not change. Clean up and check ${card}'s work by that full path, for example with git -C "${from}" status.`

// told when the session was moved into `at` for a sub-agent start on another card of its own and could not go back to `home`
export const backFailedText = (card: string, at: string, home: string, cause: string): string =>
  `The plugin moved this session into ${card}'s worktree at ${at} for a sub-agent start and could not move it back to ${home} (${cause}). Until you leave, a relative path, and a git command that names no folder, act on ${card}: call EnterWorktree with ${home}, or ExitWorktree with action keep.`

// told when taking the session out of the worktree failed: the one call to make
export const leaveFailedText = (card: string, cause: string): string =>
  `The plugin could not take this session out of ${card}'s worktree (${cause}). Call ExitWorktree with action keep when you are done there; nothing is lost.`

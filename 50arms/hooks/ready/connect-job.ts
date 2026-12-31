// the same answer reaches a session holding a plan or a card that accepts a queued Job card beside it (`POST /api/dispatch-queue/jobs/<card>/accept` answers `{fixJob}`, the connect's shape, for a fix
// job), which makes no connect. Its folder may be another repo's, so that path first proves the folder is the job's repo (`folderIsRepoError`); a connect's folder is the job's repo by the ready list.
// Either way the command runs from the repo's main checkout, so a session standing in a card's worktree gets the job's worktree beside it.
// A queued fix job a ready session answers its connect message with. 50 Arms asks a ready session to connect to a queued card or plan; the session answers with `session_connect` and the target, and
// the connect itself binds the session to the job (the hold is on the server, so a reload of this module never releases it). For a fix Job card the connect's answer carries `fixJob`: the repo's own
// worktree command and the branch and commit to make it for. The plugin runs that command before the model is told the connect's answer, and adds one line to the answer: the worktree's path, or why it
// could not be made. It takes and leaves nothing. A connect for a `message` dispatch (the answer's `queueItem.purpose`) is answered to the model as it is: no worktree is made and the model is told to build
// nothing here. The pure part is here; every `$` call is in the hooks module.

import { withExitStatus, type WorktreeFailureReport } from '../reports/failure-codes'

export type Worktree = { branch: string; commit: string }
// what a connect answer asks the plugin to prepare: the job's item id, its worktree, and the repo's command with `{branch}` and `{commit}` filled
export type JobPlan = { itemId: number; worktree: Worktree; argv: string[] }

const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''
const isId = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0

// The plan a card connect's answer body asks for. null: nothing to prepare (a card with no `fixJob`, or a `message` dispatch, whose purpose the dashboard wrote and the model reads as written).
// Anything else the plugin cannot prepare from is the reason, with the job's item id when the answer named one.
export function jobPlanOf(body: any): JobPlan | null | { malformed: string; itemId: number | null } {
  if (body === null || typeof body !== 'object') return null
  if (body.queueItem?.purpose === 'message') return null
  const job = body.fixJob
  if (job === undefined || job === null) return null
  if (typeof job !== 'object' || Array.isArray(job)) return { malformed: 'the connect answered a fixJob that is not an object', itemId: null }
  const itemId = isId(job.item_id) ? job.item_id : null
  const w = job.worktree
  if (w === undefined || w === null || typeof w !== 'object' || !isText(w.branch) || !isText(w.commit)) return { malformed: 'the connect answered a fixJob with no worktree branch or commit', itemId }
  const command = job.worktree_command
  if (!Array.isArray(command) || command.length === 0 || !command.every(isText)) return { malformed: 'the connect answered a fixJob worktree but no worktree_command to make it', itemId }
  if (itemId === null) return { malformed: 'the connect answered a fixJob with no item_id', itemId }
  const worktree = { branch: w.branch, commit: w.commit }
  return { itemId, worktree, argv: command.map(arg => arg.replaceAll('{branch}', worktree.branch).replaceAll('{commit}', worktree.commit)) }
}

// The registered name of the repo a fix job is for (`fixJob.repo`), or null when the answer names none
export const jobRepoOf = (body: any): string | null => (isText(body?.fixJob?.repo) ? body.fixJob.repo : null)

// Why the session's folder is not the checkout of the job's repo, or null when it is. `folder` is what the folder's origin and the team's repo row say: an origin the plugin cannot read, or the repo row's remote.
export type FolderRepo = { origin: string } | { error: string }
export function folderIsRepoError(repo: string | null, folder: FolderRepo, repoRemote: string | null): string | null {
  if (repo === null) return 'the accepted fixJob names no repo, so the plugin cannot tell whether this folder is its checkout'
  if ('error' in folder) return `this folder is not known to be the ${repo} checkout (${folder.error})`
  if (repoRemote === null) return `the repo ${repo} has no GitHub remote registered, so this folder cannot be shown to be its checkout`
  if (folder.origin.toLowerCase() !== repoRemote.toLowerCase()) return `this session's folder is ${folder.origin}, not the ${repo} checkout (${repoRemote})`
  return null
}

// Whether the folder is proven to be ANOTHER repo's checkout: its origin and the job repo's registered remote are both known and differ. Every other doubt (no origin, no remote, no repo) is not a proof.
export const folderIsOtherRepo = (folder: FolderRepo, repoRemote: string | null): boolean => 'origin' in folder && repoRemote !== null && folder.origin.toLowerCase() !== repoRemote.toLowerCase()

// How much of a failed command's output the error quotes from each end: a command says first why it failed and last the way out, so a long output loses its middle
export const COMMAND_OUTPUT_END_MAX = 600
function quotedOutput(text: string): string {
  const leftOut = text.length - 2 * COMMAND_OUTPUT_END_MAX
  return leftOut > 0 ? `${text.slice(0, COMMAND_OUTPUT_END_MAX)} [… ${leftOut} characters left out …] ${text.slice(-COMMAND_OUTPUT_END_MAX)}` : text
}

// Why a worktree could not be prepared: `error` for the agent of this session, which can quote what the command printed, and `report`, all that 50 Arms gets.
export type WorktreeFailure = { error: string; report: WorktreeFailureReport }

export const isAbsolute = (path: string) => path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')

// The worktree's path from the command's run: by its contract the command exits 0 and its last line of standard output is the worktree's absolute path. Anything else is the error.
export function worktreePathOf(argv: readonly string[], run: { exitCode: number; stdout: string; stderr: string }): { path: string } | WorktreeFailure {
  const command = argv.join(' ')
  if (run.exitCode !== 0) {
    const output = (run.stderr.trim() !== '' ? run.stderr : run.stdout).trim()
    return { error: `the worktree command \`${command}\` exited ${run.exitCode}${output === '' ? '' : `: ${quotedOutput(output)}`}`, report: withExitStatus('command_failed', run.exitCode) }
  }
  const last = run.stdout.replace(/\s+$/, '').split(/\r?\n/).at(-1)?.trim() ?? ''
  if (!isAbsolute(last)) return { error: `the worktree command \`${command}\` printed no worktree path as its last line${last === '' ? '' : ` (it printed: ${quotedOutput(last)})`}`, report: 'unusable_worktree' }
  return { path: last }
}

export const commandNotRun = (argv: readonly string[], message: string): WorktreeFailure => ({ error: `the worktree command \`${argv.join(' ')}\` could not run: ${message}`, report: 'command_not_run' })

// A queued job is named by the card it is for, never by its queue item number, which no screen shows
const jobOf = (card: string) => `the queued job for ${card}`

// The line the connect's answer gains when the worktree is ready. A session that holds the card is moved into the worktree by the plugin before it edits a file or starts a sub-agent; a session that
// accepts the job beside its card (`beside-card`) stays where it is, and a sub-agent whose brief names the job begins in the job's worktree; one that accepts it beside its plan (`beside-plan`) works there by the path.
export function worktreeReadyLine(card: string, path: string, worktree: Worktree, held: 'job' | 'beside-card' | 'beside-plan'): string {
  const ready = `The plugin prepared ${jobOf(card)}'s worktree: it is ready at ${path}, on ${worktree.branch} at ${worktree.commit}.`
  if (held === 'job') return `${ready} The plugin moves this session there before its first edit or sub-agent start, so edit and start sub-agents as you would in the session's own folder; the move leaves with the card.`
  if (held === 'beside-card') return `${ready} Start the job's sub-agent with a JSON brief whose "card" is "${card}": the plugin starts it in that worktree, where it can run git, write and commit. This session stays in its own card's folder, and the app refuses its git commands in the job's worktree.`
  return `${ready} Work there by its absolute path and \`git -C\`, and never cd into it.`
}

// The line it gains when the worktree could not be made. A connect's job went back to the queue with the code of the failure (the dashboard counts the failure and holds the job after 3 in a row at one commit); an accept beside a plan or card keeps the job with the session, which gives it back itself by `giveBack`, the give-back path of the route it accepted by.
export function worktreeFailedLine(card: string, error: string, how: 'connect' | { giveBack: string } = 'connect'): string {
  const job = jobOf(card)
  if (how !== 'connect') return `The plugin could not prepare ${job}'s worktree: ${error}. Do not brief a sub-agent to fix it here. This session still holds the job beside its plan or card. If the cause is on this machine (a damaged install, a stale worktree, a missing tool), repair it and accept the job again to retry (a repeat accept answers the same job and writes nothing). Otherwise, or when this folder is not the job's repo, give the job back with \`POST ${how.giveBack}\` through 50arms_api so another session can take it, and tell the person what failed.`
  return `The plugin could not prepare ${job}'s worktree: ${error}. The plugin gave the job back to the queue, so this session no longer holds it. 50 Arms got only a code of the failure, never this text. If the cause is on this machine (a damaged install, a stale worktree, a missing tool), tell the person so it can be repaired; do not work the job.`
}

// The line a connect gains when the give-back of its job was itself refused or failed: the session may still hold the job, and the plugin does not try again.
export function giveBackFailedLine(card: string, error: string, refusal: string): string {
  const job = jobOf(card)
  return `The plugin could not prepare ${job}'s worktree: ${error}. The plugin tried to give the job back to the queue and the dashboard refused: ${refusal}. It did not try again. Tell the person what failed.`
}

// The line an accept gains when the plugin proved the folder is another repo's checkout and gave the job back itself (`gaveBack`: null when 50 Arms took it, else the refusal as it answered)
export function gaveBackLine(card: string, error: string, gaveBack: string | null): string {
  const job = jobOf(card)
  if (gaveBack === null) return `The plugin did not prepare ${job}'s worktree: ${error}. It gave the job back to 50 Arms so another session can take it, and this session holds it no longer. Do not brief a sub-agent to fix it here; tell the person what failed.`
  return `The plugin did not prepare ${job}'s worktree: ${error}. It tried to give the job back and 50 Arms refused: ${gaveBack}. The plugin does not retry it. Do not brief a sub-agent to fix it here; tell the person what failed.`
}

// The failures already told to the model, one entry per job and error, so an identical failure at the next connect of the same job adds no line. The newest FAILURES_TOLD_MAX are kept.
export type JobFailureTold = { item_id: number | null; error: string }
export const FAILURES_TOLD_MAX = 20
export const failureWasTold = (told: readonly JobFailureTold[], itemId: number | null, error: string) => told.some(t => t.item_id === itemId && t.error === error)
export const withFailureTold = (told: readonly JobFailureTold[], itemId: number | null, error: string): JobFailureTold[] => [...told, { item_id: itemId, error }].slice(-FAILURES_TOLD_MAX)
// a job whose worktree was made starts over: a later failure of it, even an identical one, is new
export const withoutFailuresOf = (told: readonly JobFailureTold[], itemId: number): JobFailureTold[] => told.filter(t => t.item_id !== itemId)

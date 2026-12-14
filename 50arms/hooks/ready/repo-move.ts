// A ready session that takes a card of another repo moves into that repo's folder and clears, so the card is read, and worked, under that repo's own instructions, hooks, skills, MCP servers and permissions, and
// nothing of the repo the session was opened in is still in force. The pure part is here: the one question "stay, move or give the card back", and the words; which repos this machine lets a session move into is session-repos.ts. Every
// `$` call (the reads, the app's move, the clear) is in the hooks module.
//
// The app's own tool moves a session when the turn that asked ends, and the move leaves the old conversation (its instruction text and skills) in place: only a clear after it puts the new folder's context in force. Session
// start hooks do not run again after a move, so the clear is the start of the new repo's conversation.

import { sameFolder } from '../builder/worktree'
import { SESSION_REPOS_FILE, checkoutsOf, type SessionRepo } from './session-repos'

// The permission modes in which the app's move asks no one; in any other mode (or none known) the card is given back.
const AUTOMATIC_MODES: readonly string[] = ['auto', 'bypassPermissions']
const permitsMove = (mode: unknown): boolean => typeof mode === 'string' && AUTOMATIC_MODES.includes(mode)

// The app's tool that moves a running session into another folder. The user approves the exact folder, unless their permission mode asks no one.
export const CHANGE_DIRECTORY_TOOL = 'mcp__ccd_directory__change_directory'

// How long the plugin waits for the app to show the session in the new folder, and how often it looks. The app moves the session when the turn that asked ends, so the wait starts as the turn does.
export const MOVE_WAIT_MS = 30_000
export const MOVE_POLL_MS = 500

// The move the plugin asked of the app and has not seen through: `origin` is the folder the conversation began in, `folder` the card's repo's. The app may land a move accepted long ago at the end of a later turn, so each look
// compares where the session stands with the record. `failed`: the plugin gave the move up (the card went back); a session found in `folder` then is moved back, never worked in. `backAsked`: the move back was asked and not
// shown, and the person was told; no look asks again (each ask is a change of folder the app may put to the person) until the session has stood in `origin` again.
// The record ends in exactly three ways: the plugin's own clear into `folder` (clearIntoRepo), a conversation that starts while the session stands in `folder` (from then on the conversation is that folder's), or `until`
// passing while the session stands anywhere else. While the session stands in `folder` it never expires, because its folder and its conversation disagree for as long as it stands there.
export type RepoMove = { card: string; repo: string; folder: string; origin: string; failed: boolean; backAsked: boolean; until: number }
export const REPO_MOVE_KEEP_MS = 10 * 60_000

// What a look does about a recorded move, from where the session stands now. `clear`: a move that landed after the plugin stopped waiting for it, for the card the queue still holds and nobody spoke: it is cleared into the new repo as
// the move meant. `back`: the session is in the card's folder and must not stay (the move was given up, or the card or the conversation changed): move it back and confirm it. `wait`: it stands in the folder the conversation began in,
// or somewhere that is not this move's, so nothing is done yet. `drop`: the record has expired while the session stands outside the card's folder.
export type SettleVerdict = 'clear' | 'back' | 'wait' | 'drop'
export function settleVerdict(move: RepoMove, at: { now: number; root: string; queueJob: string | null; personSpoke: boolean }): SettleVerdict {
  if (!sameFolder(at.root, move.folder)) return at.now > move.until ? 'drop' : 'wait'
  return !move.failed && at.queueJob === move.card && !at.personSpoke ? 'clear' : 'back'
}

// The engine stamps a prompt with where it came from. A prompt is a person's unless the engine names its origin as one of these machine-made kinds: a notification, a schedule, another session or agent, a relay or a channel.
// It fails closed: a missing, unclassified or unknown origin counts as a person, since a move clears the conversation and a wrong "nobody is talking" wipes a person's words.
const MACHINE_ORIGINS: ReadonlySet<unknown> = new Set(['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'plugin'])
export const isPersonsPrompt = (origin: { kind?: unknown } | undefined | null): boolean => !MACHINE_ORIGINS.has(origin?.kind)

// Why a queue card the session cannot work goes back: the code the queue decides by (a lasting reason ends its offers of that repo's cards to this session, a passing one ends nothing) and the words the person and the model are told.
// The codes are the ones 50 Arms' give-back takes; another is refused.
export type GiveBackReason =
  | 'app_refused_move'
  | 'move_not_shown'
  | 'no_folder_for_repo'
  | 'several_folders_for_repo'
  | 'permission_mode_asks'
  | 'move_back_owed'
  | 'person_in_conversation'
  | 'session_holds_more'
  | 'session_became_busy'
  | 'clear_failed'
export type GiveBack = { reason: GiveBackReason; text: string }

// What the plugin knows when it decides. `folderIs`: whether the session's folder is proven to be the card's repo (`same`), proven to be another repo's (`other`), or neither (`unknown`: an origin or a remote that cannot
// be read); only a proof of `other` ever moves a session. `holds`: what the session holds now as `session_connect` names it, null while that is not read yet (the card's own connect answer).
export type RepoMoveFacts = {
  card: string
  repo: string
  folderIs: 'same' | 'other' | 'unknown'
  // the card repo's GitHub `owner/repo`, and the repos this machine's trust record lets a session move into (session-repos.ts), both read only for a session proven to stand in another repo
  repoRemote: string | null
  folders: readonly SessionRepo[]
  // the session's permission mode as the desktop app reports it (null when that is not read): only a mode that asks no person lets the plugin's own move go through
  mode: string | null
  // repos an earlier move was refused for, with why
  refused: ReadonlyMap<string, GiveBack>
  conversation: boolean
  holds: readonly string[] | null
  // the recorded move (`repoMove`) when the session stands in that move's card folder now, else null. Such a session's folder and conversation disagree.
  standing: RepoMove | null
}

export type RepoMoveJudgement = { kind: 'stay' } | { kind: 'move'; repo: string; folder: string } | ({ kind: 'give-back' } & GiveBack)

// THE question: does the session stay where it is, move to the card's repo, or give the card back? A session moves only when it is proven to stand in another repo, nobody is talking with it, it holds nothing but this card, its
// permission mode asks no person, and the machine has exactly one trusted checkout of the card's repo. Any doubt about where it stands leaves it where it is, as before. Every other no gives the card back with the reason, so the card is never held by a session that cannot work it.
// A session that stands in the card folder of a recorded move is judged by the record first, whatever repo that folder is. The folder is not its conversation's, so it works no card there: the record's own card, while the
// move is not given up, is the move under way (the look clears into it); every other card goes back with the reason.
export function judgeRepoMove(f: RepoMoveFacts): RepoMoveJudgement {
  if (f.standing !== null) {
    if (f.standing.failed || f.standing.card !== f.card) return { kind: 'give-back', reason: 'move_back_owed', text: moveBackOwedText(f.standing) }
    if (f.conversation) return { kind: 'give-back', ...PERSON_TALKING }
    return { kind: 'move', repo: f.standing.repo, folder: f.standing.folder }
  }
  if (f.folderIs !== 'other') return { kind: 'stay' }
  const refused = f.refused.get(f.repo)
  if (refused !== undefined) return { kind: 'give-back', reason: refused.reason, text: `an earlier move of this session into ${f.repo} was refused (${refused.text})` }
  if (f.conversation) return { kind: 'give-back', ...PERSON_TALKING }
  if (f.holds !== null && !(f.holds.length === 1 && f.holds[0] === f.card)) return { kind: 'give-back', reason: 'session_holds_more', text: `this session holds ${f.holds.length === 0 ? 'nothing' : f.holds.join(' and ')}, not only ${f.card}, and a move clears what it holds` }
  if (!permitsMove(f.mode)) return { kind: 'give-back', reason: 'permission_mode_asks', text: `this session's permission mode (${f.mode ?? 'not known'}) asks a person before the app moves it into another folder` }
  const folders = f.repoRemote === null ? [] : checkoutsOf(f.folders, f.repoRemote)
  if (folders.length === 0) return { kind: 'give-back', reason: 'no_folder_for_repo', text: `this machine has no checkout of the repo ${f.repo}${f.repoRemote === null ? '' : ` (${f.repoRemote})`} in a folder the person trusted for Claude (${SESSION_REPOS_FILE})` }
  if (folders.length > 1) return { kind: 'give-back', reason: 'several_folders_for_repo', text: `this machine has ${folders.length} trusted checkouts of the repo ${f.repo} (${folders.join(', ')}), and the plugin does not choose between them` }
  return { kind: 'move', repo: f.repo, folder: folders[0]! }
}

const PERSON_TALKING: GiveBack = { reason: 'person_in_conversation', text: 'a person is talking with this session, and a move clears the conversation' }
const moveBackOwedText = (move: RepoMove): string =>
  `this session stands in ${move.folder}, where it was moved for ${move.card}, while its conversation began in ${move.origin}, so it takes no other card until it is moved back or a conversation starts there`

// The connect's answer once the move is decided: it holds the card and says no more of it, so nothing of the card is read under the old repo's instructions. The words are the plugin's own and name the one thing to do.
export function movingText(card: string, repo: string, folder: string): string {
  return `${card} is a card of the repo ${repo}, and this session stands in another repo. This session now holds ${card}. The plugin moves it into ${folder} and clears it as soon as this turn ends, and the new conversation opens under ${repo}'s own instructions and tells you ${card} there. Read and do nothing of ${card} here: end this turn now with no other call.`
}

// The words a card handed back is told in, to the person and the model
export const gaveBackText = (card: string, why: string): string => `${card} was given back to the queue: ${why}.`
export const gaveBackFailedText = (card: string, why: string, error: string): string => `${card} should be given back to the queue (${why}), but giving it back failed: ${error}. Call session_connect with target ${card} and disconnect true.`
const notMovedText = (repo: string, why: string): string => `The app did not move this session into the ${repo} folder: ${why}`
export const moveRefused = (repo: string, why: string): GiveBack => ({ reason: 'app_refused_move', text: notMovedText(repo, why) })
export const moveNotShown = (repo: string, folder: string): GiveBack => ({ reason: 'move_not_shown', text: notMovedText(repo, `the session did not show in ${folder} within ${MOVE_WAIT_MS / 1000} seconds of the move`) })
export const clearFailed = (why: string): GiveBack => ({ reason: 'clear_failed', text: `the move was made, but clearing the session afterwards failed: ${why}` })
export const HOLDS_MORE: GiveBack = { reason: 'session_holds_more', text: 'the session holds more than the card, so a clear would wipe what else it holds' }
export const PERSON_CAME: GiveBack = { reason: 'person_in_conversation', text: 'a person began talking with this session while it moved, and a clear would wipe that conversation' }
export const BECAME_BUSY: GiveBack = { reason: 'session_became_busy', text: 'the session became busy after it moved, so it could not be cleared' }
export const TURN_CAME: GiveBack = { reason: 'session_became_busy', text: 'the session began another turn while it moved, so it was not cleared' }
export const notBackText = (origin: string, standing: string): string =>
  `The session could not be shown back in ${origin}: it stands in ${standing}. Its conversation began in ${origin}, so its instructions and its folder disagree until it is moved back. The plugin does not ask again: move it back with the app's own folder change.`
export const movedBackText = (folder: string): string => `The session was asked to move back to ${folder}, where its conversation began, so its folder and its instructions agree again.`
export const REPO_MOVE_WAITS = 'This session moves into the repo of its card as soon as nothing runs in it: a sub-agent or a background task is still running.'
export const repoMoveFailed = (what: string, why: string): string => `Moving into the card's repo: ${what} failed (${why}). The session stays where it is.`

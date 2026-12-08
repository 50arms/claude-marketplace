// A ready session that takes a card of another repo moves into that repo's folder and clears, so the card is read, and worked, under that repo's own instructions, hooks, skills, MCP servers and permissions, and
// nothing of the repo the session was opened in is still in force. The pure part is here: which repos this machine lets a session move to, the one question "stay, move or give the card back", and the words. Every
// `$` call (the reads, the app's move, the clear) is in the hooks module.
//
// The app's own tool moves a session when the turn that asked ends, and the move leaves the old conversation (its instruction text and skills) in place: only a clear after it puts the new folder's context in force. Session
// start hooks do not run again after a move, so the clear is the start of the new repo's conversation.

import { sameFolder } from '../builder/worktree'

// The app's tool that moves a running session into another folder. The user approves the exact folder, unless their permission mode asks no one.
export const CHANGE_DIRECTORY_TOOL = 'mcp__ccd_directory__change_directory'

// How long the plugin waits for the app to show the session in the new folder, and how often it looks. The app moves the session when the turn that asked ends, so the wait starts as the turn does.
export const MOVE_WAIT_MS = 30_000
export const MOVE_POLL_MS = 500

// The move the plugin asked of the app and has not seen through: `origin` is the folder the conversation began in, `folder` the card's repo's. The app may land a move accepted long ago at the end of a later turn, so each look
// compares where the session stands with the record. `failed`: the plugin gave the move up (the card went back); a session found in `folder` then is moved back, never worked in. `backAsked`: the move back was asked and not
// shown, and the person was told; no look asks again (each ask is a change of folder the app may put to the person) until the session has stood in `origin` again.
// CP-249: the record ends in exactly three ways: the plugin's own clear into `folder` (clearIntoRepo), a conversation that starts while the session stands in `folder` (from then on the conversation is that folder's), or `until`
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

// The machine's statement of which repos its sessions may move to, and where each repo's main checkout is: `{"<repo name>": "<absolute folder>"}`, a file of the person's own. A folder is a fact of one machine, so it
// lives on the machine and never in the dashboard. A repo not named here is never moved to; a missing file allows none.
export const REPO_FOLDERS_FILE = 'session-repos.json'
export const repoFoldersPath = (home: string): string => `${home}/.config/danxbot/${REPO_FOLDERS_FILE}`

const isAbsolute = (path: string) => path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')

// The repos and folders the file names. No file (null) is an empty list; a file that is not that object is a failure that names the file, never an empty list.
export function repoFoldersOf(text: string | null): Record<string, string> {
  if (text === null) return {}
  const bad = (why: string) => new Error(`bad_config: ${REPO_FOLDERS_FILE} ${why}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw bad('is not JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw bad('is not an object of repo names and folders')
  const folders: Record<string, string> = {}
  for (const [repo, folder] of Object.entries(parsed)) {
    if (repo === '' || typeof folder !== 'string' || !isAbsolute(folder)) throw bad(`names no absolute folder for the repo ${JSON.stringify(repo)}`)
    folders[repo] = folder
  }
  return folders
}

// The engine stamps a prompt with where it came from. A prompt is a person's unless the engine names its origin as one of these machine-made kinds: a notification, a schedule, another session or agent, a relay or a channel.
// It fails closed: a missing, unclassified or unknown origin counts as a person, since a move clears the conversation and a wrong "nobody is talking" wipes a person's words.
const MACHINE_ORIGINS: ReadonlySet<unknown> = new Set(['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'plugin'])
export const isPersonsPrompt = (origin: { kind?: unknown } | undefined | null): boolean => !MACHINE_ORIGINS.has(origin?.kind)

// What the plugin knows when it decides. `folderIs`: whether the session's folder is proven to be the card's repo (`same`), proven to be another repo's (`other`), or neither (`unknown`: an origin or a remote that cannot
// be read); only a proof of `other` ever moves a session. `holds`: what the session holds now as `session_connect` names it, null while that is not read yet (the card's own connect answer).
export type RepoMoveFacts = {
  card: string
  repo: string
  folderIs: 'same' | 'other' | 'unknown'
  folders: Readonly<Record<string, string>>
  // repos an earlier move was refused for, with the reason
  refused: ReadonlyMap<string, string>
  conversation: boolean
  holds: readonly string[] | null
  // CP-249: the recorded move (`repoMove`) when the session stands in that move's card folder now, else null. Such a session's folder and conversation disagree.
  standing: RepoMove | null
}

export type RepoMoveJudgement = { kind: 'stay' } | { kind: 'move'; repo: string; folder: string } | { kind: 'give-back'; reason: string }

// THE question: does the session stay where it is, move to the card's repo, or give the card back? A session moves only when it is proven to stand in another repo, the machine names the card's repo, nobody is talking
// with it, and it holds nothing but this card. Any doubt about where it stands leaves it where it is, as before. Every other no gives the card back with the reason, so the card is never held by a session that cannot work it.
// CP-249: a session that stands in the card folder of a recorded move is judged by the record first, whatever repo that folder is. The folder is not its conversation's, so it works no card there: the record's own card, while the
// move is not given up, is the move under way (the look clears into it); every other card goes back with the reason.
export function judgeRepoMove(f: RepoMoveFacts): RepoMoveJudgement {
  if (f.standing !== null) {
    if (f.standing.failed || f.standing.card !== f.card) return { kind: 'give-back', reason: moveBackOwedText(f.standing) }
    if (f.conversation) return { kind: 'give-back', reason: PERSON_TALKING_TEXT }
    return { kind: 'move', repo: f.standing.repo, folder: f.standing.folder }
  }
  if (f.folderIs !== 'other') return { kind: 'stay' }
  const refused = f.refused.get(f.repo)
  if (refused !== undefined) return { kind: 'give-back', reason: `an earlier move of this session into ${f.repo} was refused (${refused})` }
  if (f.conversation) return { kind: 'give-back', reason: PERSON_TALKING_TEXT }
  if (f.holds !== null && !(f.holds.length === 1 && f.holds[0] === f.card)) return { kind: 'give-back', reason: `this session holds ${f.holds.length === 0 ? 'nothing' : f.holds.join(' and ')}, not only ${f.card}, and a move clears what it holds` }
  const folder = f.folders[f.repo]
  if (folder === undefined) return { kind: 'give-back', reason: `this machine does not name a folder for the repo ${f.repo} (${REPO_FOLDERS_FILE})` }
  return { kind: 'move', repo: f.repo, folder }
}

const PERSON_TALKING_TEXT = 'a person is talking with this session, and a move clears the conversation'
const moveBackOwedText = (move: RepoMove): string =>
  `this session stands in ${move.folder}, where it was moved for ${move.card}, while its conversation began in ${move.origin}, so it takes no other card until it is moved back or a conversation starts there`

// The connect's answer once the move is decided: it holds the card and says no more of it, so nothing of the card is read under the old repo's instructions. The words are the plugin's own and name the one thing to do.
export function movingText(card: string, repo: string, folder: string): string {
  return `${card} is a card of the repo ${repo}, and this session stands in another repo. This session now holds ${card}. The plugin moves it into ${folder} and clears it as soon as this turn ends, and the new conversation opens under ${repo}'s own instructions and tells you ${card} there. Read and do nothing of ${card} here: end this turn now with no other call.`
}

// The words a card handed back is told in, to the person and the model
export const gaveBackText = (card: string, reason: string): string => `${card} was given back to the queue: ${reason}.`
export const gaveBackFailedText = (card: string, reason: string, why: string): string => `${card} should be given back to the queue (${reason}), but giving it back failed: ${why}. Call session_connect with target ${card} and disconnect true.`
export const moveRefusedText = (repo: string, why: string): string => `The app did not move this session into the ${repo} folder: ${why}`
export const moveNotShownText = (folder: string): string => `the session did not show in ${folder} within ${MOVE_WAIT_MS / 1000} seconds of the move`
export const clearFailedText = (why: string): string => `the move was made, but clearing the session afterwards failed: ${why}`
export const PERSON_CAME_TEXT = 'a person began talking with this session while it moved, and a clear would wipe that conversation'
export const BUSY_TEXT = 'the session became busy after it moved, so it could not be cleared'
export const TURN_CAME_TEXT = 'the session began another turn while it moved, so it was not cleared'
export const notBackText = (origin: string, standing: string): string =>
  `The session could not be shown back in ${origin}: it stands in ${standing}. Its conversation began in ${origin}, so its instructions and its folder disagree until it is moved back. The plugin does not ask again: move it back with the app's own folder change.`
export const movedBackText = (folder: string): string => `The session was asked to move back to ${folder}, where its conversation began, so its folder and its instructions agree again.`
export const REPO_MOVE_WAITS = 'This session moves into the repo of its card as soon as nothing runs in it: a sub-agent or a background task is still running.'
export const repoMoveFailed = (what: string, why: string): string => `Moving into the card's repo: ${what} failed (${why}). The session stays where it is.`

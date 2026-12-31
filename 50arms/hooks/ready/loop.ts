import type { ReadyJob, ReadyLoop, ShellStart } from '../../types'
import { heldForInput } from '../relay/text'

// A session connected to 50 Arms waits in its team's list of ready agents for its folder's repo unless it holds a card or a plan (DEC-4888: one mode, no ready word). Its sign-in puts it on the list; it is handed work, and after
// that work it clears and goes back to the list by itself. Pure: register.tsx does the reads, the writes and the commands. The list itself is the dashboard's: the sign-in marks the session, and the session's report that its clear ran
// (`POST /api/plan-sessions/me/cleared`) puts it back after a job; the plugin writes no mark of its own.
// The dashboard also keeps the session's READY LOOP (the job it took, and whether that job has ended) and decides when it clears, by a handshake: 50 Arms asks, the session wraps up
// and agrees, and 50 Arms releases the clear (the row's `release_id`). Nothing clears on a timer, so a person still talking keeps the session. The plugin runs the `/clear` it released and reports it; it holds no
// rule of its own for when a job has ended.

export const CLEARED_PATH = '/api/plan-sessions/me/cleared'
// how often a session in the loop looks again: it reads its row, which shows a released clear and a lost mark (a team-mate's claim clears a lapsed session's agent, and the mark goes with it).
export const READY_TICK_MS = 60_000

export const READY_STOPPED = 'You stopped this session, so it left the ready list. It rejoins when you send it a message.'
// What the model is told once when background tasks hold the clear it agreed to: it is the one that knows whether a task still matters and can stop it. The plugin's own words, since the hold is the plugin's: no event of the bundle is for it.
export const readyTasksHoldClear = (tasks: string): string =>
  `Ready list: your job is over and you agreed to the clear, but this session cannot clear and go back on the ready list while a background task started in it still runs. Still running: ${tasks}. Stop each one you no longer need now, with TaskStop and its id. Leave alone one you still need: nothing but you or its own end stops it. Once the last one has ended, this session clears and goes back on the ready list by itself, and you agree to nothing again.`
// How long sub-agents may hold an agreed clear before the model is told: most end by themselves within it, while a background command may never end, so that one is told at once.
export const AGENTS_HOLD_TOLD_MS = 2 * 60_000
// What the model is told once when sub-agents still hold the clear it agreed to after AGENTS_HOLD_TOLD_MS. The plugin's own words, for the same reason.
export const readyAgentsHoldClear = (agents: string): string =>
  `Ready list: your job is over and you agreed to the clear, but this session cannot clear and go back on the ready list while a sub-agent started in it still runs. Still running: ${agents}. Stop each one you no longer need now, with TaskStop and its id. Leave alone one whose work you still need. Once the last one has ended, this session clears and goes back on the ready list by itself, and you agree to nothing again.`
// A sub-agent held as running only by a waiting message is ended once the engine called it finished at every look over at least this long: two looks of the ticker, never two that turn ends made seconds apart, since the engine may be about to wake it with the message.
export const FOUND_ENDED_FOR_MS = READY_TICK_MS / 2
// One running background task as that text names it. `start` is undefined for a task whose start was not recorded (it began under a plugin version that kept none).
export const runningTask = (id: string, start: ShellStart | undefined): string => {
  if (start === undefined) return `${id} (start time not recorded)`
  return `${id} (${start.label === null ? '' : `"${start.label}", `}running since ${new Date(start.startedAt).toISOString()})`
}
// what the model is told when the sign-in is refused for want of a team agent: the server's own instruction, and the cap that stops it when the refusal names one
export const readyAgentRefusalNote = (refusal: { instruction: string; cap?: unknown; limit?: unknown; held?: unknown; raised_by?: unknown }): string => {
  const cap = typeof refusal.cap === 'string' ? ` The cap is the ${refusal.cap} cap: ${String(refusal.held)} of ${String(refusal.limit)} agent sessions are in use${typeof refusal.raised_by === 'string' ? `, and ${refusal.raised_by} can raise it` : ''}.` : ''
  return `Ready list: ${refusal.instruction}${cap}`
}
export const READY_NO_AGENT_AGAIN = 'No team agent is free for this session, so it is not on the ready list. It joins when one is.'
export const readyRevoked = (by: string) => `This session left the ready list: ${by} revoked its access.`
export const readyJoined = (repo: string) => `Waiting on the ready list for ${repo}.`
export const readyRejoined = (repo: string) => `Job finished: this session cleared and is back on the ready list for ${repo}.`
export const stillUnderStarter = (why: string) => `The session that started this one is still told of each of its turns: this session could not move to the top level (${why}).`
export const readyFailed = (what: string, why: string) => `Ready list: ${what} failed (${why}). It tries again in a minute.`
// the desktop app's session title while the session waits on the ready list: the ready icon and the agent's name, so no session waiting for work keeps an old card or plan title (dan, 2026-12-04). The icon is part of the title's text (the
// title marks are `sessionTitle`'s and only ever lead it), so it stays until the session is named again, by its next connect.
export const READY_TITLE_ICON = '✅'
export const readyTitle = (agentName: string): string => `${READY_TITLE_ICON} ${agentName}: Waiting for job...`

export const joiningLoop = (): ReadyLoop => ({ phase: 'joining', rejoining: false, told: null, agentName: null, agentBlockTold: null, tasksHoldTold: null, agentsHold: null })

// The words a refused command carries when a person's Stop refused it: `remote-cancel` for a command the Stop interrupted, and Claude Code's hold for one issued after it.
export const stoppedByPerson = (failure: string): boolean => /remote-cancel/i.test(failure) || heldForInput(failure)

// The folder's GitHub origin, read by the job worktree check (`withJobWorktree`): the one place the plugin still reads a remote
export type GithubOrigin = { owner: string; repo: string }

// the origin forms a GitHub repo has: https, scp-like (with an SSH config alias `github.com-<alias>` too) and ssh://, each with or without `.git`
const ORIGIN_FORMS = [/^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/, /^git@github\.com(?:-[^:]+)?:([^/]+)\/([^/]+?)(?:\.git)?$/, /^ssh:\/\/git@github\.com(?:-[^/]+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/]

export function parseGithubOrigin(url: string): GithubOrigin | null {
  const trimmed = url.trim()
  for (const form of ORIGIN_FORMS) {
    const m = form.exec(trimmed)
    if (m !== null) return { owner: m[1], repo: m[2] }
  }
  return null
}

// The session's own dashboard id, as its row names it: the id the MCP signed the session in under, which names its clear file. It is not `$.session.id()`, which a /clear changes while the MCP keeps its id.
export function sessionIdOf(session: any): string {
  if (typeof session?.session_id !== 'string' || session.session_id === '') throw new Error('bad_response: GET /api/plan-sessions/me answered a session with no session_id')
  return session.session_id
}

// Whether the row holds a plan, a card or a queue job with neither (`queue_item_id`). A server that does not yet serve `queue_item_id` leaves it out: that reads as no job. A row it cannot read is a failure, never "no work".
// A behavior policy or policy group job is held by the loop alone: the row's plan_id, card_id and queue_item_id stay null while it is open, so `server` (the row's `ready_loop`) settles it.
export function holdsWork(session: any, server: ServerLoop | null = null): boolean {
  const policyJob = server?.job?.kind === 'behavior_policy' || server?.job?.kind === 'behavior_policy_group'
  const job = session?.queue_item_id
  if (job !== undefined && job !== null && typeof job !== 'number') throw new Error('bad_response: GET /api/plan-sessions/me answered a session whose queue_item_id cannot be read')
  if (typeof session?.plan_id === 'number' || typeof session?.card_id === 'string' || typeof job === 'number') return true
  if (session?.plan_id === null && session?.card_id === null) return policyJob && server?.ended === false
  throw new Error('bad_response: GET /api/plan-sessions/me answered a session whose plan_id and card_id cannot be read')
}

// The session's ready loop as the dashboard keeps it: the repo it rejoins, the job it took (null between jobs), and whether that job has ended, by the dashboard's one rule for that
// (a card Done or Cancelled, a plan whose work is finished, or work the session left). null: the session is in no loop on the server (one only marked ready, that never took a job, included).
// `releaseId`: the clear release 50 Arms stands behind right now, set only while the job has ended and an agreement answers its current ending. It is the one word on which release to run: the
// MCP's clear file gets it only at its stream's next frame, and may still name an older one.
export type ServerLoop = { repo: string; job: ReadyJob | null; ended: boolean; releaseId: string | null }

// The `ready_loop` of an answer of `route` (`GET /api/plan-sessions/me`). Anything else is a failure, never "no loop": a
// missed job would carry its conversation into the next.
export function serverLoopOf(body: any, route: string): ServerLoop | null {
  const loop = body?.ready_loop
  if (loop === null) return null
  const bad = (why: string) => new Error(`bad_response: ${route} answered a ready_loop ${why}`)
  if (typeof loop !== 'object' || loop === undefined) throw bad('that is not an object or null')
  if (typeof loop.repo !== 'string' || typeof loop.ended !== 'boolean') throw bad('with no repo or no ended')
  if (loop.release_id !== null && (typeof loop.release_id !== 'string' || loop.release_id === '')) throw bad('with no release_id')
  const releaseId: string | null = loop.release_id
  const job = loop.job
  if (job === null) return { repo: loop.repo, job: null, ended: loop.ended, releaseId }
  if (job?.kind === 'card' && typeof job.id === 'string') return { repo: loop.repo, job: { kind: 'card', id: job.id }, ended: loop.ended, releaseId }
  if (job?.kind === 'plan' && typeof job.id === 'number') return { repo: loop.repo, job: { kind: 'plan', id: job.id }, ended: loop.ended, releaseId }
  if (job?.kind === 'job' && typeof job.queue_item_id === 'number') return { repo: loop.repo, job: { kind: 'job', queue_item_id: job.queue_item_id }, ended: loop.ended, releaseId }
  if ((job?.kind === 'behavior_policy' || job?.kind === 'behavior_policy_group') && typeof job.id === 'string' && job.id !== '') return { repo: loop.repo, job: { kind: job.kind, id: job.id }, ended: loop.ended, releaseId }
  if (job?.kind === 'docs_merge' && Number.isInteger(job.accept_id)) return { repo: loop.repo, job: { kind: 'docs_merge', accept_id: job.accept_id }, ended: loop.ended, releaseId }
  throw bad('whose job is not a card, a plan, a queue job, a docs merge job, a behavior policy or a behavior policy group')
}

// What `POST /api/plan-sessions/me/cleared` answered: `rejoined` says whether the session holds a ready mark now, and `repo` is that mark (a repeated report after a lost reply answers the mark the session holds, so `rejoined: true` may
// follow a report that changed nothing). `rejoined: false` is not a failure: the release no longer stands (the job reopened), and the next look reads the session's loop. Anything unreadable is a failure, never a mark.
export type ClearedAnswer = { rejoined: true; repo: string } | { rejoined: false }
export function clearedAnswerOf(body: any): ClearedAnswer {
  const route = `POST ${CLEARED_PATH}`
  if (body?.rejoined === true) {
    if (typeof body.repo !== 'string' || body.repo === '') throw new Error(`bad_response: ${route} answered rejoined with no repo`)
    return { rejoined: true, repo: body.repo }
  }
  if (body?.rejoined === false) return { rejoined: false }
  throw new Error(`bad_response: ${route} answered a rejoined that is neither true nor false`)
}

// The clears the plugin has run, one record per session's dashboard id in $.store, so a release is run once however many looks and process restarts follow it.
export const CLEAR_SPENT_PREFIX = 'clear-spent-release:'
export const clearSpentKey = (sessionId: string): string => `${CLEAR_SPENT_PREFIX}${sessionId}`

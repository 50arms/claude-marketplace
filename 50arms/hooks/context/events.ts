import { ERROR_BODY_MAX } from '../plan/config'
import { mcpText } from '../plan/mcp'
import { detailFor } from '../update/session-update'

import type { SessionMoment } from '../../types'

// How a session start maps to the moment its texts are read at, and the restart notice a session that replaced a connected one is told.
// The wording of every text is the dashboard's; this file carries none.

// The `source` of the pending start a sign-in leaves: the conversation began without a usable key, so the session start's texts were not told then and are told now.
export const SIGN_IN_SOURCE = 'sign-in'

// The moment a start reads at. A conversation the plugin's own /clear opened is fresh: the ready loop's (`loopReset`) is told what a new session is told, and a compaction by clear (`compactionClear`) what a clear is told. Any other start
// goes by its SessionStart `source`: a session that signs in after its start reads at its start, and a `fork` (or any other source) at no moment, so it reads and tells nothing.
export function startMoment(start: { source: unknown; loopReset?: true; compactionClear?: true }): SessionMoment | null {
  if (start.compactionClear === true) return 'clear'
  if (start.loopReset === true) return 'start'
  switch (start.source) {
    case 'startup':
    case SIGN_IN_SOURCE:
      return 'start'
    case 'resume':
      return 'resume'
    case 'compact':
      return 'compaction'
    case 'clear':
      return 'clear'
    default:
      return null
  }
}

// A SessionStart `source` after which the conversation is another one, told nothing yet: a compaction, every clear (the ready loop's own too, whose start reads at the `start` moment) and a resume, which in a running process is a typed /resume. A
// startup opens the process's first conversation, and a fork goes on with a copy that holds what was told.
export const replacesConversation = (source: unknown): boolean => source === 'compact' || source === 'clear' || source === 'resume'

// What `restart_notice` is asked with, by how the session started (the server's contract: a transcript path finds the nearest ancestor in the
// transcript's copied prefix, a named predecessor asks only that record, neither scans the project). A resume (a desktop fork reports it too)
// names its transcript and a startup names neither; a start that lacks what its source needs is a failure, never a silent fall back to the project
// scan. A clear names the session that just ended and is asked from `clearNotice`; a compaction is the same session and asks nothing.
export type RestartAsk = { kind: 'ask'; args: Record<string, string> } | { kind: 'failed'; reason: string }
export function restartAsk(start: { source: string; transcriptPath: string | null }): RestartAsk {
  if (start.source !== 'resume') return { kind: 'ask', args: {} }
  return start.transcriptPath === null ? { kind: 'failed', reason: 'no_transcript_path: SessionStart resume carried no transcript_path' } : { kind: 'ask', args: { transcript_path: start.transcriptPath } }
}

/**
 * Whether a prompt is the desktop app's notice that a side session this session started ended a turn. The app words it two ways, both
 * measured in live transcripts: a `<system-reminder>` note that opens `The session "<title>" you started (local_<id>) finished a turn`
 * (with `and then reported that it was waiting on the user` after it when that is so), and, when the starter was idle, a
 * `<side-sessions-event>` message beside it. Either marks the event; a person's own prompt carries neither.
 */
export function isSideSessionNotice(text: unknown): boolean {
  return typeof text === 'string' && (text.includes('<side-sessions-event>') || /The session ".*" you started \(local_[\w-]+\) finished a turn/.test(text))
}

// The session's own dashboard server answers the restart notice itself, as a tool.
export const RESTART_NOTICE_TOOL = 'restart_notice'

// What a lookup came to: text to say, nothing to say, or a failure whose reason names why (one line, never silence).
export type Told = { kind: 'text'; text: string } | { kind: 'nothing' } | { kind: 'failed'; reason: string }

// The three answers of the server's `restart_notice` tool (JSON text): say the notice, say nothing, or the lookup could not answer. `fix`
// is the server's own remedy text (it tells the session to continue and to call session_connect).
export type RestartNoticeAnswer = { notice: string } | { notice: null } | { stopped: { reason: string; detail: string; fix: string } }

const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''

// The answer as the contract words it, or null for any other shape.
function asRestartNoticeAnswer(value: unknown): RestartNoticeAnswer | null {
  if (value === null || typeof value !== 'object') return null
  if ('stopped' in value) {
    const s = value.stopped
    if (s === null || typeof s !== 'object') return null
    const { reason, detail, fix } = s as Record<string, unknown>
    return isText(reason) && isText(detail) && isText(fix) ? { stopped: { reason, detail, fix } } : null
  }
  if (!('notice' in value)) return null
  // keys beyond the contract's are ignored on purpose: a newer server may add fields, and none changes what the model is told
  return value.notice === null || isText(value.notice) ? (value as RestartNoticeAnswer) : null
}

// What the model is told of one `restart_notice` result. A stop is a failure carrying the server's reason, detail and fix; an error result,
// text that is not JSON and an answer of no known shape are failures too, never quiet. `underWay`: the session's update in place is still to be applied, so no fix in it is a restart.
export function restartNoticeText(result: { content?: { type: string; text?: string }[]; isError?: boolean } | null | undefined, underWay: boolean): Told {
  const text = mcpText(result)
  if (result?.isError) return { kind: 'failed', reason: `error: ${text.slice(0, ERROR_BODY_MAX)}` }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'failed', reason: `bad_response: restart_notice answered no JSON: ${text.slice(0, ERROR_BODY_MAX)}` }
  }
  const answer = asRestartNoticeAnswer(parsed)
  if (answer === null) return { kind: 'failed', reason: 'bad_response: restart_notice answered neither a notice, null nor a stop' }
  if ('stopped' in answer) return { kind: 'failed', reason: `${answer.stopped.reason}: ${detailFor(underWay, answer.stopped.detail)}. ${answer.stopped.fix}` }
  return answer.notice === null ? { kind: 'nothing' } : { kind: 'text', text: answer.notice }
}

export const restartFailureLine = (reason: string) =>
  `⚠ Could not load the restart notice (${reason}). Tell the operator if this session should be plan-connected.`

// ONE deadline over the plugin's own work in a context lookup (the wait for the server, the plan read and the event text read of a
// session start, or the reads of a sub-agent start, together), as the bash hook's `timeout 8s` was: a hung dashboard answers the failure line
// below instead of holding the start. The restart notice is the server's own lookup and has its own 8 s deadline (`lookup_timeout`).
export const CONTEXT_DEADLINE_MS = 8_000
// The plugin's own server was not in the session's tool list by the deadline (said only for a session known to be on a plan).
export const SERVER_NOT_CONNECTED_REASON = `server_not_connected: the 50 Arms dashboard server was not connected within ${CONTEXT_DEADLINE_MS / 1000}s`
export const DEADLINE_REASON = `timeout: no response within ${CONTEXT_DEADLINE_MS / 1000}s`

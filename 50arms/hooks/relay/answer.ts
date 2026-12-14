import { SIGNED_OUT_PATTERN } from '../plan/config'
import { RELAY_TOOL, FAILURE_MAX, WAIT_MS } from './config'
import { NO_ACKS_DETAIL, NO_ACKS_FIX, NO_URGENT_DETAIL, NO_URGENT_FIX } from './text'
import { keyRevokedBy, mcpText } from '../plan/mcp'
import { classifierRefusal, refusedKeys } from './refusal'
import type { AckRef } from '../../types'

// What one `plan_events_wait` call came to. The tool answers:
//   {events: [{cursor: string, text: string, urgent: boolean, idleOnly: boolean, acks: {eventId, attempt}[]}]}   (events empty when the wait timed out)
//   {stopped: {reason, detail, fix}}             (the relay cannot go on: the server's own detail and fix; the reason is for the server's logs)
// as JSON text. Anything else is a failure shown as one, never an empty list (Core Principle 1).
// A record's `cursor` is an opaque string the server minted: what to send back, and store, once that record is delivered. The plugin
// never reads it, compares it or orders by it (ids can become visible out of order, so no rule over them is safe): it delivers the
// records in the order the server sent them and keeps the cursor of the last one delivered.
// `urgent` is the server's decision, by the record's kind, and is required on every record: a record
// without a boolean one is refused, never read as false.
// `acks` is required on every record too (empty for most): the events the record asks the session to acknowledge. A record without it comes from a
// server older than the release that adds it, which stops the relay with a remedy; a record whose `acks` is not a list of {eventId, attempt} is malformed.
// `idleOnly` is the server's decision by kind too: the record (a nudge to go on with held work) is meant only for a session with nothing running, so it is held and judged
// (delivery.ts, `idleOnlyStep`). A server older than the release that adds it sends none: its records are delivered as ordinary ones and the answer says so (`lacksIdleOnly`),
// for a plugin keeps working beside any older server. A value that is there and no boolean is malformed.
export type RelayEvent = { cursor: string; text: string; urgent: boolean; idleOnly: boolean; acks: AckRef[] }
export type WaitAnswer =
  | { kind: 'events'; events: RelayEvent[]; lacksIdleOnly: boolean }
  | { kind: 'stopped'; detail: string; fix: string }
  // the auto mode classifier refused the call: the relay keeps retrying (the refusal ends when the rule is allowed), telling the session once
  | { kind: 'refused'; detail: string; fix: string }
  // the session holds no dashboard key, or a person revoked it (the server's sign-in or revoked-key halt): the band already says
  // so (view phases); nothing more is told
  | { kind: 'signed-out' }
  // the session's dashboard server answered that it has no such tool (an older release, or a repo's own pinned copy)
  | { kind: 'old-server' }
  // the session's dashboard server refused `session_root`, so it is older than the release that takes it: the wait is made again without it
  | { kind: 'no-session-root' }
  | { kind: 'failed'; message: string }

// The arguments of one `plan_events_wait` call, built here and nowhere else: the plan the relay serves (the server starts clean
// whenever it changes), the cursor, how long the server may hold the call, the transcript path when one is known,
// and the folder the session stands in now (null for a server too old to take it): 50 Arms lists the session under that folder's repo, and only a session that names it is offered queued cards of other repos.
export function waitArgs(planId: number | null, cursor: string | null, transcriptPath: string | null, sessionRoot: string | null) {
  return { plan_id: planId, cursor, timeout_ms: WAIT_MS, ...(transcriptPath !== null ? { transcript_path: transcriptPath } : {}), ...(sessionRoot !== null ? { session_root: sessionRoot } : {}) }
}

// how much of a malformed answer's text one failure line quotes
const SNIPPET_MAX = 120
const cut = (text: string, max = FAILURE_MAX) => (text.length > max ? `${text.slice(0, max)}…` : text)

const isRecord = (x: any): boolean =>
  x !== null && typeof x === 'object' && typeof x.text === 'string' && x.text !== '' && typeof x.cursor === 'string' && x.cursor !== ''
export const isAckList = (x: any): x is AckRef[] =>
  Array.isArray(x) && x.every(a => a !== null && typeof a === 'object' && Number.isSafeInteger(a.eventId) && a.eventId > 0 && Number.isSafeInteger(a.attempt) && a.attempt >= 1)
const isEvent = (x: any): x is Omit<RelayEvent, 'idleOnly'> & { idleOnly?: boolean } =>
  isRecord(x) && typeof x.urgent === 'boolean' && (x.idleOnly === undefined || typeof x.idleOnly === 'boolean') && isAckList(x.acks)

// a malformed answer is a loud failure, never an empty list (Core Principle 1)
export function readWaitAnswer(r: any): WaitAnswer {
  if (r === null || r === undefined) return { kind: 'failed', message: `${RELAY_TOOL} answered no result` }
  const text = mcpText(r)
  if (r.isError) return classifyText(text)
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'failed', message: `${RELAY_TOOL} answered text that is not JSON: ${cut(text, SNIPPET_MAX)}` }
  }
  if (parsed !== null && typeof parsed === 'object' && parsed.stopped !== undefined) {
    const s = parsed.stopped
    if (s === null || typeof s !== 'object' || typeof s.detail !== 'string' || typeof s.fix !== 'string') {
      return { kind: 'failed', message: `${RELAY_TOOL} answered a stopped record that is not {detail, fix}: ${cut(text, SNIPPET_MAX)}` }
    }
    return { kind: 'stopped', detail: s.detail, fix: s.fix }
  }
  const list: any[] | null = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.events) ? parsed.events : null
  if (list !== null && list.every(isEvent)) {
    return {
      kind: 'events',
      events: list.map(x => ({ cursor: x.cursor, text: x.text, urgent: x.urgent, idleOnly: x.idleOnly === true, acks: x.acks })),
      lacksIdleOnly: list.some(x => x.idleOnly === undefined),
    }
  }
  if (list !== null && list.every(isRecord)) {
    // a record with NO `urgent` is a dashboard server older than the release that adds it: the relay cannot go on until the session is
    // restarted, so it stops with that remedy instead of retrying forever. A record whose `urgent` is there and not a boolean is a malformed answer.
    if (list.some(x => x.urgent === undefined)) return { kind: 'stopped', detail: NO_URGENT_DETAIL, fix: NO_URGENT_FIX }
    // the same for `acks`: a record with none is a dashboard server older than the release that adds it (a record whose `acks` is there and wrong is malformed)
    if (list.some(x => typeof x.urgent === 'boolean' && x.acks === undefined)) return { kind: 'stopped', detail: NO_ACKS_DETAIL, fix: NO_ACKS_FIX }
    return { kind: 'failed', message: `${RELAY_TOOL} answered a record whose urgent or idleOnly is not a boolean or whose acks is not a list of {eventId, attempt}: ${cut(text, SNIPPET_MAX)}` }
  }
  return { kind: 'failed', message: `${RELAY_TOOL} answered neither {events} nor {stopped}: ${cut(text, SNIPPET_MAX)}` }
}

// An error result's text, or the message a rejected `$.mcp.call` carries: the server's sign-in halt, its revoked-key halt, an unknown tool, or
// any other failure. The engine's "no connected MCP tool" (the plugin's server has not connected yet, or has gone) and its "no
// session is bound" are a server that is not there NOW: a failure the loop retries on its backoff, never the end of the plan's relay. Only an
// answer that names the tool as unknown is an old server.
export function classifyText(text: string): WaitAnswer {
  if (keyRevokedBy(text) !== null || SIGNED_OUT_PATTERN.test(text)) return { kind: 'signed-out' }
  if (/unknown tool|no such tool|not found/i.test(text) && text.includes(RELAY_TOOL)) return { kind: 'old-server' }
  if (refusedKeys(text).includes('session_root')) return { kind: 'no-session-root' }
  // the auto mode classifier refused the plugin's own call: the relay says why and keeps retrying, so it resumes by itself once the rule is added
  const refused = classifierRefusal(text)
  if (refused !== null) return { kind: 'refused', ...refused }
  return { kind: 'failed', message: cut(text) }
}

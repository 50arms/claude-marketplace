import { SIGNED_OUT_PATTERN } from '../plan/config'
import { RELAY_TOOL, FAILURE_MAX } from './config'
import { OUTDATED_SERVER_FIX, outdatedServerDetail } from './text'
import { keyRevokedBy, mcpText } from '../plan/mcp'
import { classifierRefusal, refusedKeys } from './refusal'
import { MCP_OUTDATED_REASON } from '../update/session-update'
import type { AckRef } from '../../types'

// What one `plan_events_wait` call came to. The tool answers:
//   {events: [{cursor: string, text: string, urgent: boolean, idleOnly: boolean, acks: {eventId, attempt}[], askCard?: string, shownReport?: string}]}   (events empty when the wait timed out)
//   {stopped: {reason, detail, fix}}             (the relay cannot go on: the server's own detail and fix; the reason is its key, `mcp_outdated` for a server below the event stream's floor)
// as JSON text. Anything else is a failure shown as one, never an empty list (Core Principle 1).
// A record's `cursor` is an opaque string the server minted: what to send back, and store, once that record is delivered. The plugin
// never reads it, compares it or orders by it (ids can become visible out of order, so no rule over them is safe): it delivers the
// records in the order the server sent them and keeps the cursor of the last one delivered.
// `urgent` and `idleOnly` are the server's decisions, by the record's kind, and `acks` the events the record asks the session to acknowledge (empty for most): all three are
// required on every record. A record that lacks one comes from a server older than this plugin, which stops the relay with the update step (never a default); one whose
// value is there and of the wrong type is malformed. An `idleOnly` record (a nudge to go on with held work) is meant only for a session with nothing running, so it is
// held and judged (the shared core's `idleOnlyStep` in hooks/worker-core.ts; register.tsx `lookAtHeldNudge` says why).
// `askCard` is the card a record of the dispatch queue asks the session to hold or take; the ask is soon over. One that is not urgent is the ask to a ready agent, held and judged too (relay/ask.ts); an urgent
// one is a note in the running turn, and an unread one wakes the session only while it stands (relay/delivery.ts).
// `shownReport` is the dashboard path to POST (no body) once the session has been shown the record: 50 Arms holds a sub-agent slot for the session until then (reports/shown.ts).
export type RelayEvent = { cursor: string; text: string; urgent: boolean; idleOnly: boolean; acks: AckRef[]; askCard?: string; shownReport?: string }
export type WaitAnswer =
  | { kind: 'events'; events: RelayEvent[] }
  // `reason` is the server's own key for why it stopped (the one its logs use): `mcp_outdated` too when the plugin itself judged the server too old; null when the answer names none
  | { kind: 'stopped'; detail: string; fix: string; reason: string | null }
  // the auto mode classifier refused the call: the relay keeps retrying (the refusal ends when the rule is allowed), telling the session once
  | { kind: 'refused'; detail: string; fix: string }
  // the session holds no dashboard key, or a person revoked it (the server's sign-in or revoked-key halt): the band already says
  // so (view phases); nothing more is told
  | { kind: 'signed-out' }
  | { kind: 'failed'; message: string }

// The arguments of one `plan_events_wait` call, built here and nowhere else: the plan the relay serves (the server starts clean
// whenever it changes), the cursor, how long the server may hold the call (WAIT_MS, or TURN_END_WAIT_MS as a turn ends), the transcript path when one is known,
// and the folder the session stands in now: 50 Arms lists the session under that folder's repo, and only a session that names it is offered queued cards of other repos.
export function waitArgs(planId: number | null, cursor: string | null, transcriptPath: string | null, sessionRoot: string, timeoutMs: number) {
  return { plan_id: planId, cursor, timeout_ms: timeoutMs, ...(transcriptPath !== null ? { transcript_path: transcriptPath } : {}), session_root: sessionRoot }
}

// how much of a malformed answer's text one failure line quotes
const SNIPPET_MAX = 120
const cut = (text: string, max = FAILURE_MAX) => (text.length > max ? `${text.slice(0, max)}…` : text)

const isRecord = (x: any): boolean =>
  x !== null && typeof x === 'object' && typeof x.text === 'string' && x.text !== '' && typeof x.cursor === 'string' && x.cursor !== ''
export const isAckList = (x: any): x is AckRef[] =>
  Array.isArray(x) && x.every(a => a !== null && typeof a === 'object' && Number.isSafeInteger(a.eventId) && a.eventId > 0 && Number.isSafeInteger(a.attempt) && a.attempt >= 1)
export const isAskCard = (x: unknown): x is string | undefined => x === undefined || (typeof x === 'string' && x !== '')
export const isShownReport = (x: unknown): x is string | undefined => x === undefined || (typeof x === 'string' && x.startsWith('/api/'))
const isEvent = (x: any): x is RelayEvent => isRecord(x) && typeof x.urgent === 'boolean' && typeof x.idleOnly === 'boolean' && isAckList(x.acks) && isAskCard(x.askCard) && isShownReport(x.shownReport)
// the fields every record must carry
const REQUIRED_FIELDS = ['urgent', 'idleOnly', 'acks'] as const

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
    return { kind: 'stopped', detail: s.detail, fix: s.fix, reason: typeof s.reason === 'string' ? s.reason : null }
  }
  const list: any[] | null = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.events) ? parsed.events : null
  if (list !== null && list.every(isEvent)) return { kind: 'events', events: list.map(x => ({ cursor: x.cursor, text: x.text, urgent: x.urgent, idleOnly: x.idleOnly, acks: x.acks, ...(x.askCard === undefined ? {} : { askCard: x.askCard }), ...(x.shownReport === undefined ? {} : { shownReport: x.shownReport }) })) }
  if (list !== null && list.every(isRecord)) {
    const missing = REQUIRED_FIELDS.filter(field => list.some(x => x[field] === undefined))
    if (missing.length > 0) return { kind: 'stopped', detail: outdatedServerDetail(`its events carry no ${missing.join(', ')}`), fix: OUTDATED_SERVER_FIX, reason: MCP_OUTDATED_REASON }
    return { kind: 'failed', message: `${RELAY_TOOL} answered a record whose urgent or idleOnly is not a boolean, whose acks is not a list of {eventId, attempt}, whose askCard is not a card id or whose shownReport is not a dashboard path: ${cut(text, SNIPPET_MAX)}` }
  }
  return { kind: 'failed', message: `${RELAY_TOOL} answered neither {events} nor {stopped}: ${cut(text, SNIPPET_MAX)}` }
}

// An error result's text, or the message a rejected `$.mcp.call` carries: the server's sign-in halt, its revoked-key halt, an argument it refused, or
// any other failure. The engine's "no connected MCP tool" (the plugin's server has not connected yet, or has gone) and its "no
// session is bound" are a server that is not there NOW: a failure the loop retries on its backoff, never the end of the plan's relay. A server that
// refuses an argument the plugin sends is older than the plugin: the relay stops with the update step and never waits without the argument.
export function classifyText(text: string): WaitAnswer {
  if (keyRevokedBy(text) !== null || SIGNED_OUT_PATTERN.test(text)) return { kind: 'signed-out' }
  const unknownKeys = refusedKeys(text)
  if (unknownKeys.length > 0) return { kind: 'stopped', detail: outdatedServerDetail(`it refused ${unknownKeys.join(', ')}`), fix: OUTDATED_SERVER_FIX, reason: MCP_OUTDATED_REASON }
  // the auto mode classifier refused the plugin's own call: the relay says why and keeps retrying, so it resumes by itself once the rule is added
  const refused = classifierRefusal(text)
  if (refused !== null) return { kind: 'refused', ...refused }
  return { kind: 'failed', message: cut(text) }
}

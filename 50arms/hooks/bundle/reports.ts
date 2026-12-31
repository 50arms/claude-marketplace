// What the plugin reports to 50 Arms about the bundle, and how a report that fails is kept and retried. Pure: register.tsx sends the requests and applies the verdicts.
//
// Five kinds go out: a delivery (what an agent was told), a hold (an agent context the plugin held), a floor send (the plugin's own floor lines), a `text_sizes` (the sizes of the
// repo's instruction files and of the plugin's own texts) and a `report_failed` (a report that failed loudly). Each is sent in the background, never awaited by a hook. A failed one is kept (in `$.state`, so a reload of
// the module keeps it) and sent again at most 3 times, 1, 2 and 4 minutes after the failure; a refusal that retrying cannot change (a 400, a 428) is not retried.
// When the retries are spent the report fails loudly: it is dropped, the agent context it concerned is told once, the band shows the failure until a
// later report is sent, and a `report_failed` goes to 50 Arms in a request of its own. A hold or `report_failed` report that fails loudly reports nothing further.

import type { Delivery } from './bundle'
import { reportAgentId } from '../context/conversation'
import type { Entry, Item, Queue, ReportWhat } from '../../types'

export type { Entry, Item, Queue, ReportWhat }

export const RETRY_DELAYS_MS = [60_000, 120_000, 240_000] as const
// the most reports one request carries (50 Arms refuses a longer list whole)
export const MAX_PER_REQUEST = 100





export const EMPTY_QUEUE: Queue = { next: 1, entries: [], failed: null, told: [] }

function add(q: Queue, what: ReportWhat, route: Entry['route'], item: Item, context: string | null, now: number): Queue {
  const entry: Entry = { id: q.next, what, route, item, context, failures: 0, nextAt: now }
  return { ...q, next: q.next + 1, entries: [...q.entries, entry] }
}

// What the bundle named for a delivery, as the route's `delivery` item words it.
export function deliveryItem(version: string, d: Delivery, deliveredAt: string): Item {
  return { kind: 'delivery', version, event: d.event, attachment_ids: d.attachmentIds, mechanism: d.mechanism, rules: d.rules.map(r => ({ ref: r.ref, content_hash: r.content_hash })), chars: d.chars, delivered_at: deliveredAt }
}

export const enqueueDelivery = (q: Queue, item: Item, context: string | null, now: number): Queue => add(q, 'delivery report', 'reports', item, context, now)

export const enqueueHold = (q: Queue, item: Item, context: string | null, now: number): Queue => add(q, 'hold report', 'reports', item, context, now)

export function enqueueFailed(q: Queue, reason: string, pluginVersion: string, at: string, now: number): Queue {
  return add(q, 'report_failed report', 'reports', { kind: 'report_failed', reason, plugin_version: pluginVersion, at }, null, now)
}

// Only the newest sizes are kept pending: 50 Arms keeps only the newest of a repo.
export function enqueueTextSizes(q: Queue, item: Item, now: number): Queue {
  const kept = { ...q, entries: q.entries.filter(e => e.what !== 'text_sizes report') }
  return add(kept, 'text_sizes report', 'reports', item, null, now)
}

// Only the newest floor set is kept pending: a newer send replaces one still waiting.
export function enqueueFloor(q: Queue, body: Item, now: number): Queue {
  const kept = { ...q, entries: q.entries.filter(e => e.route !== 'floor') }
  return add(kept, 'floor send', 'floor', body, null, now)
}

export const hasFloorPending = (q: Queue): boolean => q.entries.some(e => e.route === 'floor')

// One request to send: deliveries are batched; a hold, a `report_failed`, a `text_sizes` and a floor send each go in a request of their own, so one refusal never takes another with it.
export type Request = { route: Entry['route']; path: 'reports' | 'floor'; ids: number[]; body: Record<string, unknown> }

// Each delivery names the conversation it was told to as its `agent_id` (null: the main conversation), as every call names its conversation (hooks/context/conversation.ts).
export function dueRequests(q: Queue, now: number): Request[] {
  const due = q.entries.filter(e => e.nextAt <= now)
  const requests: Request[] = []
  const deliveries = due.filter(e => e.what === 'delivery report')
  const itemOf = (e: Entry): Item => {
    const agentId = reportAgentId(e.context)
    return agentId === undefined ? e.item : { ...e.item, agent_id: agentId }
  }
  for (let i = 0; i < deliveries.length; i += MAX_PER_REQUEST) {
    const batch = deliveries.slice(i, i + MAX_PER_REQUEST)
    requests.push({ route: 'reports', path: 'reports', ids: batch.map(e => e.id), body: { reports: batch.map(itemOf) } })
  }
  for (const e of due.filter(e => e.route === 'reports' && e.what !== 'delivery report')) requests.push({ route: 'reports', path: 'reports', ids: [e.id], body: { reports: [e.item] } })
  for (const e of due.filter(e => e.route === 'floor')) requests.push({ route: 'floor', path: 'floor', ids: [e.id], body: e.item })
  return requests
}

// A report sent ends a loud failure: the band stops showing it, and a later one tells its contexts again. A sent `report_failed` ends none, since it only records the failure.
export function settleOk(q: Queue, ids: number[]): Queue {
  const sent = q.entries.filter(e => ids.includes(e.id))
  const entries = q.entries.filter(e => !ids.includes(e.id))
  return sent.some(e => e.what !== 'report_failed report') ? { ...q, entries, failed: null, told: [] } : { ...q, entries }
}

// A refusal that sending again cannot change: a contract mismatch, or a write that needed a sign-off the plugin never gives.
export const isFinalRefusal = (status: number): boolean => status === 400 || status === 428

// Whether 50 Arms refused a report because it does not know its kind yet.
export const isUnknownKind = (body: any): boolean => body?.error === 'plugin_report_invalid' && String(body.message_values?.why).startsWith('kind is not ')

// What 50 Arms hears of the last try of a send that failed: its status alone. The words of such a failure can be this machine's (Claude Code's refusal of the call, or the platform MCP server's own answer
// for a dashboard it cannot reach, which has a status too), so they stay in the session. Only a final refusal is always 50 Arms' own answer, and is quoted.
const reportedTry = (status: number): string => (status === 0 ? 'no answer' : `status ${status}`)

export type Loud = { what: ReportWhat; reason: string; contexts: string[]; count: number }

export type Settled = { queue: Queue; loud: Loud[] }

// The ids' request failed with `status` (0: no answer) and `error`. Entries with retries left wait their delay; the rest fail loudly. Loud failures of one kind are one `Loud`.
// `unknownKind`: a 50 Arms that does not list text sizes yet refuses their report at every session's start. That is no fault, so the report is dropped and nobody is told; any other kind is one every 50 Arms knows.
export function settleFailure(q: Queue, ids: number[], status: number, error: string, now: number, pluginVersion: string, unknownKind = false): Settled {
  const entries: Entry[] = []
  const lost: Entry[] = []
  for (const e of q.entries) {
    if (!ids.includes(e.id)) {
      entries.push(e)
      continue
    }
    if (unknownKind && e.what === 'text_sizes report') continue
    const failures = e.failures + 1
    if (isFinalRefusal(status) || failures > RETRY_DELAYS_MS.length) lost.push(e)
    else entries.push({ ...e, failures, nextAt: now + (RETRY_DELAYS_MS[failures - 1] as number) })
  }
  let queue: Queue = { ...q, entries }
  const loud: Loud[] = []
  for (const what of ['delivery report', 'hold report', 'report_failed report', 'text_sizes report', 'floor send'] as ReportWhat[]) {
    const kind = lost.filter(e => e.what === what)
    if (kind.length === 0) continue
    const reasonWith = (said: string): string => `${what} failed: ${isFinalRefusal(status) ? `50 Arms refused it (${status}): ${said}` : `the send and its ${RETRY_DELAYS_MS.length} retries failed, the last with ${said}`}`
    const reason = reasonWith(error)
    const contexts = [...new Set(kind.flatMap(e => (e.context === null ? [] : [e.context])))]
    loud.push({ what, reason, contexts, count: kind.length })
    queue = { ...queue, failed: reason }
    // a hold or a `report_failed` that fails loudly reports nothing further; any other tells 50 Arms in a request of its own
    if (what !== 'hold report' && what !== 'report_failed report') queue = enqueueFailed(queue, reasonWith(isFinalRefusal(status) ? error : reportedTry(status)), pluginVersion, new Date(now).toISOString(), now)
  }
  return { queue, loud }
}

// The contexts of a loud failure that were not yet told of one, and the queue with them marked told.
export function toTell(q: Queue, loud: Loud[]): { queue: Queue; contexts: string[] } {
  const fresh = [...new Set(loud.flatMap(l => l.contexts))].filter(c => !q.told.includes(c))
  return { queue: { ...q, told: [...q.told, ...fresh] }, contexts: fresh }
}

// What a context is told of a loud failure of a report that concerned it.
export const failureLine = (reason: string): string => `⚠ 50 Arms could not record what this session was told (${reason}). Tell the person that a 50 Arms report failed.`

// The line the band shows while a loud failure stands.
export const bandLine = (q: Queue): string | null => (q.failed === null ? null : `50 Arms report failed: ${q.failed}`)

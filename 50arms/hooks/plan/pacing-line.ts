import { errText } from './load'
import type { Api } from './load'
import { isSignedOut } from './mcp'
import { policyWords } from './sign-in'
import type { UsageBody } from '../worker-core'
import type { WorkflowPart } from '../bundle/floor'

// the ONE pacing cache. 50 Arms serves the calling session's own account's verdict, and the one-sentence line
// a new sub-agent is handed, at GET /api/pacing/line (the account is placed server-side from the x-danx-session-id header the dashboard
// MCP sends). The SubagentStart pacing line (register.tsx) reads this cache; the `agent.spawn` guard
// (pacing-guard.ts) reads nothing from it: it claims a slot (claimSlot below), and that claim's answer writes the cache. No account
// matching happens in the plugin.
//
// Unknown is explicit on the wire (`reason` set, every other field null: no session, no usage report, no verdict, pacing off) and means
// no line is handed.
//
// A failed read is never silent: one toast per distinct text. It DROPS the cached verdict (an answer whose freshness is unknown is
// no answer, so the sub-agent line is withheld), and the unforced reads (the sub-agent line) do not retry it for PACING_REFRESH_MS, so each
// sub-agent start does not re-hit a dead route. A read decides no spawn (the spawn claim below does). The one exception is an unreachable
// dashboard MCP server (a session whose dashboard server has not connected, as in reportUsage): that is silent and not backed off,
// the next read simply looks again, until a read has succeeded in this session. After a success it is a failure like any other.

import type { PacingLevel, PacingVerdict } from '../../types'

const LEVELS: readonly PacingLevel[] = ['on_pace', 'over_pace', 'critical']

// The verdict as the guard reads it (`PacingVerdict`, types/index.d.ts, shared with the usage pacing) and 50 Arms' one-sentence line.
export type Pacing = { verdict: PacingVerdict; line: string }

export type PacingCall = (method: string, path: string, body?: object, query?: object) => Promise<Api>
// The engine calls pacing makes, as closures built in register.tsx (the engine follows `$` only into a function in that file).
// `within` is the plugin's one deadline helper (register.tsx `withinDeadline`): `work`'s answer, or `late()` when `ms` pass first.
export type PacingEnv = {
  now: () => Promise<number>
  within: <T>(ms: number, work: Promise<T>, late: () => T) => Promise<T>
  call: PacingCall
  // the session's latest usage reading as the usage report's body, or null when it has none (a session off a subscription, a reading that
  // fails). The spawn claim carries it. Never rejects.
  reading: () => Promise<UsageBody | null>
  // whether this session is KNOWN to be signed in: a loaded plan view, or any dashboard call that succeeded in this session. Never rejects.
  signedIn: () => Promise<boolean>
  // whether the session has just completed a sign-in and its 50 Arms tools are not listed yet (the refusal then says so); a host that cannot tell leaves it out. Never rejects.
  signInDue?: () => Promise<boolean>
  // the wait between looks for a server that has not connected yet; rejects when the plugin is unloaded
  sleep: (ms: number) => Promise<void>
  // the reason of a refused start, told to the loop that asked for it (undefined: the main conversation): the words of these events in order, each the bundle's text or its floor line. Never rejects.
  refusalWords: (parts: readonly WorkflowPart[], agentId: string | undefined) => Promise<string>
  toast: (text: string) => void
  // called when the slot-refused state (slotWaiting) changes, so the session title is redrawn at once; a host that draws no title leaves it out
  onSlotChange?: () => void
}

export const LINE_PATH = '/api/pacing/line'
// 50 Arms changes the verdict only at its 10-minute tick; the plugin cannot hear `pacing-verdicts:updated` (a hooks module has no
// dashboard event source), so the cache is read on session start, by the usage pacing poll every minute, by the sub-agent line when it is a minute
// old, and by the spawn guard before every decision (`refreshPacing`).
export const PACING_REFRESH_MS = 60_000
export const PACING_EXPIRY_MS = 30 * 60_000
// every `refreshPacing` has ONE deadline, covering its wait for a read already out AND its own read (two sequential bounds could
// outrun the engine's hook budget). A read that has not answered by then is a failed read (toasted, the cached verdict dropped) and frees
// the next read: a hung dashboard call can neither hold `inflight` for ever nor stall the spawn that is waiting on it.
export const PACING_READ_DEADLINE_MS = 5_000
const ERROR_MAX = 200

// `body` of GET /api/pacing/line: a known answer, null for the explicit unknown, an error for anything else.
export function parsePacing(body: any): Pacing | null | { error: string } {
  if (body === null || typeof body !== 'object') return { error: 'the pacing line answer is not an object' }
  if (body.level === null && body.line === null) return typeof body.reason === 'string' ? null : { error: 'the pacing line answer has no verdict and no reason' }
  if (!LEVELS.includes(body.level)) return { error: 'the pacing line answer has no valid level' }
  if (body.budget !== null && !(Number.isInteger(body.budget) && body.budget >= 0)) return { error: 'the pacing line answer has no valid budget' }
  // main agents are counted and shown, never compared with the budget; the budget counts sub-agents only
  if (!Number.isInteger(body.main_agents) || body.main_agents < 0) return { error: 'the pacing line answer has no main_agents' }
  if (!Number.isInteger(body.sub_agents) || body.sub_agents < 0) return { error: 'the pacing line answer has no sub_agents' }
  // the slots that belong to queue tickets ahead of the spawn, other sessions' only: part of the one canonical shape, so absent is an error
  if (!Number.isInteger(body.reserved_agents) || body.reserved_agents < 0) return { error: 'the pacing line answer has no reserved_agents' }
  if (typeof body.line !== 'string' || body.line.trim() === '') return { error: 'the pacing line answer has no readable line' }
  return {
    verdict: { level: body.level, budget: body.budget, resetsAt: typeof body.resets_at === 'string' ? body.resets_at : null, mainAgents: body.main_agents, subAgents: body.sub_agents, reservedAgents: body.reserved_agents },
    line: body.line,
  }
}

// `pacing` null = 50 Arms answered unknown. A module-state cache, reset at every session start (resetPacing).
type Cache = { pacing: Pacing | null; fetchedAt: number }
let cache: Cache | null = null
// when the last read was ATTEMPTED and the server was reachable (success or failure): the back-off clock
let lastReadAt: number | null = null
// a read has succeeded in this session: from then on an unreachable server is worth a toast
let hasSucceeded = false
let lastError: string | null = null
// the same for the spawn claim's refusals, told in their own words (B2)
let lastClaimError: string | null = null
// and for the give-back's failures, in a slot of their own: a successful claim clears lastClaimError, and every give-back follows one
let lastReleaseError: string | null = null
let inflight: Promise<void> | null = null
// the slot-refused state: the last claim was refused by usage pacing, and no claim since was admitted and no read showed a free slot. It is
// the title's hourglass (slotWaiting); it is set and cleared only by the claim's answer and the pacing read, never by a failed one.
let slotRefused = false
// bumped by every reset: a read that was in flight across one must not write the new session's state
let generation = 0

export function resetPacing(): void {
  generation++
  cache = null
  lastReadAt = null
  hasSucceeded = false
  lastError = null
  lastClaimError = null
  lastReleaseError = null
  inflight = null
  slotRefused = false
}

// whether the session's last sub-agent spawn was refused by usage pacing and no spawn has been admitted since (the title's hourglass)
export function slotWaiting(): boolean {
  return slotRefused
}

// sets the slot-refused state, telling the host once per change so the title is redrawn
function setSlotRefused(env: PacingEnv, next: boolean): void {
  if (slotRefused === next) return
  slotRefused = next
  env.onSlotChange?.()
}

// a verdict with a slot free for a sub-agent: on pace, and a budget that is null (no cap) or above the sub-agents running plus the slots that belong to tickets ahead
function slotFree(v: PacingVerdict): boolean {
  return v.level === 'on_pace' && (v.budget === null || v.budget > v.subAgents + v.reservedAgents)
}

// One toast per distinct failure text, for every failure pacing has (a read, the clock, a hook error).
export function report(env: PacingEnv, failure: string): void {
  failure = failure.slice(0, ERROR_MAX)
  if (failure === lastError) return
  lastError = failure
  env.toast(`Usage pacing could not be read (sub-agents get no pacing line until it can): ${failure}`)
}

// The read's outcome when the deadline passes first. The loser is never read: a late answer of a timed-out call is dropped.
const TIMED_OUT = Symbol('timed out')

// A failed read: told once per text, and the cached verdict dropped (no verdict: no sub-agent line).
function failRead(env: PacingEnv, failure: string): void {
  cache = null
  report(env, failure)
}

async function fetchPacing(env: PacingEnv, ms: number): Promise<void> {
  const gen = generation
  try {
    const at = await env.now()
    const r = await env.within<Api | typeof TIMED_OUT>(ms, env.call('GET', LINE_PATH), () => TIMED_OUT)
    // a session start came while this read was out: its answer is the previous session's
    if (gen !== generation) return
    if (r === TIMED_OUT) {
      lastReadAt = at
      return failRead(env, `the pacing line read took longer than its ${PACING_READ_DEADLINE_MS} ms deadline`)
    }
    if (r.unreachable) {
      // silent and not backed off until a read has succeeded (see the header)
      cache = null
      if (hasSucceeded) report(env, 'the dashboard MCP server is not reachable from this session')
      return
    }
    lastReadAt = at
    // signed out: outside pacing, as for a claim; the session start's sign-in invitation is what tells the person
    if (isSignedOut(r)) {
      cache = null
      return
    }
    // a call auto mode refused (errText: the sentence and fix) or that never reached the server says why, never `answered 0`
    if (!r.ok) return failRead(env, r.status === 0 ? errText(r) : `the pacing line read answered ${r.status}`)
    const parsed = parsePacing(r.body)
    if (parsed !== null && 'error' in parsed) return failRead(env, parsed.error)
    cache = { pacing: parsed, fetchedAt: at }
    hasSucceeded = true
    // a good read clears the failure, so the same failure is told again if it comes back
    lastError = null
    // a read that shows a free slot ends the wait, whatever the last refusal said
    if (parsed !== null && slotFree(parsed.verdict)) setSlotRefused(env, false)
  } catch (err: any) {
    if (gen === generation) failRead(env, String(err?.message ?? err))
  }
}

// Read now when `force`, else when the last reachable read attempt is a minute old; concurrent unforced callers share one read. A forced
// read never shares one that is already out: that read was asked before whatever forces this one, so its answer may predate it; it waits for
// that read (which settles within its own deadline: `fetchPacing` always does) and then asks again with what is left of THIS call's one
// deadline. Never rejects: a clock that fails is a failed read like any other.
export async function refreshPacing(env: PacingEnv, force = false): Promise<void> {
  try {
    const startedAt = await env.now()
    if (!force && lastReadAt !== null && startedAt - lastReadAt < PACING_REFRESH_MS) return
    if (force && inflight !== null) await inflight
    const left = PACING_READ_DEADLINE_MS - ((await env.now()) - startedAt)
    if (left <= 0) {
      lastReadAt = startedAt
      return failRead(env, `the pacing line read took longer than its ${PACING_READ_DEADLINE_MS} ms deadline`)
    }
    inflight ??= fetchPacing(env, left).finally(() => void (inflight = null))
    await inflight
  } catch (err: any) {
    report(env, String(err?.message ?? err))
  }
}

// SYNCHRONOUS: the session's pacing at `nowMs` (null when unknown or expired), as last read. A failed read dropped the answer (no verdict).
// the count in it is 50 Arms' live count; the plugin keeps no count of its own (no reservations, no local agent list).
function peekPacing(nowMs: number): Pacing | null {
  if (cache === null || cache.pacing === null || nowMs - cache.fetchedAt > PACING_EXPIRY_MS) return null
  return cache.pacing
}

// the spawn claim. The budget is a STRICT cap and the one count lives in 50 Arms, so a spawn takes its slot there, atomically
// (POST /api/pacing/agents/claim: the same body as the line plus the claim's answer: granted with a claim_id, or queued with a ticket);the plugin decides nothing from a count it holds.
// `unknown`: 50 Arms sees no account to cap, or the session is signed out: allow, nothing claimed, because 50 Arms counts no agent of a session
// it does not know. `failed`: the claim could not be made (deadline, error answer, malformed answer, a server of a session KNOWN to be signed in
// that is unreachable, or a server that never connected at all) and the spawn is REFUSED: an allowed
// spawn there would be an agent nobody counted. Whether a session is outside pacing is a fact about the session, never
// about the connection: a session that was signed in stays inside pacing when its server drops.
// The claim route: POST takes a claim (the body carries the client token), DELETE gives one back by that token in the query.
export const CLAIM_PATH = '/api/pacing/agents/claim'
// how often a server that has not connected yet is looked for again, inside the claim's one PACING_READ_DEADLINE_MS
export const CONNECT_POLL_MS = 500
// why 50 Arms refused the claim (its `refusalOf`): the server's judgment, worded as it is, never re-derived from figures that may have moved since
export type RefusalCause = 'level' | 'budget' | 'reserved'
const REFUSAL_CAUSES: readonly string[] = ['level', 'budget', 'reserved']
// The queue ticket a refused claim answers: its id, its place among the account's waiting tickets (1 is the front), or state
// `ready` for a ready ticket whose hold cannot be used now, and how many minutes 50 Arms holds a slot for it once it is ready. Null when the answer names none (nothing queued).
export type ClaimTicket = { id: string; place: number; state: 'waiting' | 'ready'; holdMinutes: number }
export type Claim =
  // `pacing` is null for a granted ready ticket, whose answer reads no account figures (DEC-3533 v4)
  | { kind: 'claimed'; pacing: Pacing | null; clientToken: string }
  // `pacing` is null for a refusal whose answer reads no figures (a ready ticket)
  | { kind: 'refused'; pacing: Pacing | null; why: RefusalCause; ticket: ClaimTicket | null }
  | { kind: 'unknown' }
  // `nextStep`: what 50 Arms' own refusal says to do, in its words; absent when the answer carries none
  | { kind: 'failed'; failure: string; nextStep?: string }

// An answer carrying no account figures at all: every pacing-line key null and `reason` null (the granted ready-ticket answer, DEC-3533 v4).
function figuresAbsent(body: any): boolean {
  return body.level === null && body.line === null && body.reason === null
}

// A ticket's id as the plugin keeps it, always text. 50 Arms types the id as text, but it is a database BIGINT that its server reads back as a JSON NUMBER, so the
// wire carries `150`, not `"150"`: a claim answer naming a queued ticket was refused as malformed because of it. A positive whole number or a non-empty text is an id; anything else is not.
function ticketIdOf(id: unknown): string | null {
  if (typeof id === 'number') return Number.isSafeInteger(id) && id > 0 ? String(id) : null
  return typeof id === 'string' && id !== '' ? id : null
}

// The ticket an answer names: null when it names none (the route always answers the key, `null` for none), 'invalid' when the key is missing or the ticket is malformed.
function ticketOf(body: any): ClaimTicket | null | 'invalid' {
  const t = body.ticket
  if (t === null) return null
  if (typeof t !== 'object') return 'invalid'
  const id = ticketIdOf(t.id)
  if (id === null) return 'invalid'
  if (!Number.isInteger(t.place) || t.place < 0) return 'invalid'
  if (t.state !== 'waiting' && t.state !== 'ready') return 'invalid'
  if (!Number.isInteger(t.hold_minutes) || t.hold_minutes <= 0) return 'invalid'
  return { id, place: t.place, state: t.state, holdMinutes: t.hold_minutes }
}

// A client claim token, one per claim: a claim the deadline cut off is released by it (DEC-3533), so it never holds a phantom slot. Unique enough per
// session; it names nothing secret.
function newClaimToken(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
}

// A refused claim: its cause must be one 50 Arms names, else the claim fails closed.
function refusedBy(body: any, pacing: Pacing | null, ticket: ClaimTicket | null): Claim {
  return REFUSAL_CAUSES.includes(body.refusal)
    ? { kind: 'refused', pacing, why: body.refusal, ticket }
    : { kind: 'failed', failure: 'the claim answer refuses without naming a valid cause' }
}

export function parseClaim(body: any, clientToken: string): Claim {
  if (body === null || typeof body !== 'object') return { kind: 'failed', failure: 'the claim answer is not an object' }
  const ticket = ticketOf(body)
  if (ticket === 'invalid') return { kind: 'failed', failure: 'the claim answer has a malformed ticket' }
  if (body.claimed === true) {
    if (typeof body.claim_id !== 'string' || body.claim_id === '') return { kind: 'failed', failure: 'the claim answer has no valid outcome' }
    if (figuresAbsent(body)) return { kind: 'claimed', pacing: null, clientToken }
    const pacing = parsePacing(body)
    if (pacing === null || 'error' in pacing) return { kind: 'failed', failure: pacing === null ? 'the claim answer has no valid outcome' : pacing.error }
    return { kind: 'claimed', pacing, clientToken }
  }
  if (body.claimed === false && body.claim_id === null) {
    if (figuresAbsent(body)) return refusedBy(body, null, ticket)
    const pacing = parsePacing(body)
    // pacing does not see the account (`reason` set): nothing to cap, nothing claimed
    if (pacing === null) return { kind: 'unknown' }
    if ('error' in pacing) return { kind: 'failed', failure: pacing.error }
    return refusedBy(body, pacing, ticket)
  }
  return { kind: 'failed', failure: 'the claim answer has no valid outcome' }
}

// One deadline-bound dashboard call that waits for a server still connecting (the claim's rule). `late` is the failure
// when the deadline passes. `answered` is any answer but the server being unreachable; `unloaded` is the plugin unloading while it waited.
type Reached = { kind: 'answered'; r: Api } | { kind: 'failed'; failure: string } | { kind: 'unloaded' }
async function reachDashboard(env: PacingEnv, startedAt: number, late: string, call: () => Promise<Api>): Promise<Reached> {
  for (;;) {
    const left = PACING_READ_DEADLINE_MS - ((await env.now()) - startedAt)
    if (left <= 0) return { kind: 'failed', failure: late }
    const r = await env.within<Api | typeof TIMED_OUT>(left, call(), () => TIMED_OUT)
    if (r === TIMED_OUT) return { kind: 'failed', failure: late }
    if (!r.unreachable) return { kind: 'answered', r }
    // a session KNOWN to be signed in whose server cannot be reached is inside pacing and its spawn is refused (strict cap)
    if (hasSucceeded || (await env.signedIn())) return { kind: 'failed', failure: 'the dashboard MCP server is not reachable from this session' }
    // not known to be signed in yet: the server may still be connecting, so it is looked for again until the deadline
    if (PACING_READ_DEADLINE_MS - ((await env.now()) - startedAt) <= CONNECT_POLL_MS) {
      // no connection means no claim, and no claim means no spawn, whether or not the
      // session was ever signed in. A spawn allowed here would be an agent the strict cap never counted.
      if (env.signInDue !== undefined && (await env.signInDue())) return { kind: 'failed', failure: 'the session has just signed in and its 50 Arms tools are not listed yet: try again in a few seconds' }
      return { kind: 'failed', failure: 'the dashboard MCP server never connected in this session' }
    }
    try {
      await env.sleep(CONNECT_POLL_MS)
    } catch {
      return { kind: 'unloaded' } // the plugin was unloaded while waiting: nothing to hold
    }
  }
}

const wordsOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)

// A claim 50 Arms answered with an error status: the status with the refusal's code and message, and what it says to do. An answer with no
// body is told by its status alone.
function claimRefusedByStatus(r: Api): Claim {
  const body = r.body !== null && typeof r.body === 'object' ? r.body : {}
  const code = wordsOf(body.error)
  const message = wordsOf(body.message) ?? wordsOf(body.display_message)
  const failure = `the spawn claim answered ${r.status}${code === null ? '' : ` ${code}`}${message === null ? '' : `: ${message}`}`
  const nextStep = policyWords(body) ?? wordsOf(body.instruction) ?? wordsOf(body.next_step)
  return nextStep === null ? { kind: 'failed', failure } : { kind: 'failed', failure, nextStep }
}

// One deadline-bound claim. Never rejects. A good answer also replaces the cache, so the sub-agent's pacing line is the one the claim saw.
export async function claimSlot(env: PacingEnv): Promise<Claim> {
  // a claim still in flight across resetPacing (a new session start) must not write the new session's state
  const gen = generation
  // This claim's client token; a claim the call gave up on is released by it
  const clientToken = newClaimToken()
  let sent = false
  try {
    const startedAt = await env.now()
    // the claim carries the session's latest reading, the body of the usage report, and 50 Arms stores it under the claim's own lock before
    // judging the claim. The first report goes out fire-and-forget (and not at all while the plan view loads), so a new session's first spawns would
    // otherwise meet a session 50 Arms has not placed on its account: unknown, allowed, nothing claimed. One request, no ordering against the report.
    let usage: UsageBody | null = null
    try {
      usage = await env.reading()
    } catch {
      /* a reading that cannot be taken is sent without: the claim is judged on what 50 Arms already holds */
    }
    const giveBack = (): void => {
      void releaseClaim(env, clientToken)
    }
    const late = `the spawn claim took longer than its ${PACING_READ_DEADLINE_MS} ms deadline`
    const reached = await reachDashboard(env, startedAt, late, () => {
      // sent while the call is pending (a deadline cut-off leaves it sent); an unreachable server took no claim
      sent = true
      return env.call('POST', CLAIM_PATH, usage === null ? { client_token: clientToken } : { usage, client_token: clientToken }).then(a => {
        if (a.unreachable) sent = false
        return a
      })
    })
    if (reached.kind === 'failed') {
      // the claim was sent and its answer never came: 50 Arms may have taken the slot, so the claim is given back by its token
      if (sent) giveBack()
      return { kind: 'failed', failure: reached.failure }
    }
    if (reached.kind === 'unloaded') return { kind: 'unknown' }
    const r = reached.r
    // signed out: outside pacing (50 Arms counts none of this session's agents, so there is no cap to hold its spawns to)
    if (isSignedOut(r)) return { kind: 'unknown' }
    if (!r.ok) return r.status === 0 ? { kind: 'failed', failure: errText(r) } : claimRefusedByStatus(r)
    const claim = parseClaim(r.body, clientToken)
    // a claimed answer too malformed to use: 50 Arms took the slot, so it is given back by its token like a cut-off claim
    if (claim.kind === 'failed' && r.body?.claimed === true) giveBack()
    if ((claim.kind === 'claimed' || claim.kind === 'refused') && gen === generation) {
      cache = claim.pacing === null ? null : { pacing: claim.pacing, fetchedAt: startedAt }
      hasSucceeded = true
      lastError = null
      lastClaimError = null
      // a refused claim waits for a slot; an admitted one is the spawn that takes it
      setSlotRefused(env, claim.kind === 'refused')
    }
    return claim
  } catch (err: any) {
    if (sent) giveBack()
    return { kind: 'failed', failure: String(err?.message ?? err) }
  }
}

// one toast per distinct text in `slot` (the refused spawn's or the give-back's), the refused-spawn and the give-back toasts' one rule.
function toastOnce(env: PacingEnv, slot: 'claim' | 'release', prefix: string, text: string): void {
  text = text.slice(0, ERROR_MAX)
  if (text === (slot === 'claim' ? lastClaimError : lastReleaseError)) return
  if (slot === 'claim') lastClaimError = text
  else lastReleaseError = text
  env.toast(`${prefix}: ${text}`)
}

// a refused spawn's toast, once per distinct text. It says the spawn was refused, never that spawns are not paced.
export function reportClaimFailure(env: PacingEnv, failure: string): void {
  toastOnce(env, 'claim', 'Usage pacing could not claim a slot, so the spawn was refused (the budget is a strict cap)', failure)
}

// The claim given back: a spawn the host refused after its slot was taken, or a claim the deadline cut off before its answer came (50 Arms may have taken the slot). Never rejects; a claim not given back lapses in 50 Arms
// (AGENT_CLAIM_LAPSE_MS, 60 s), which stays the recovery. a give-back that fails is told once per distinct text (the same rule as
// reportClaimFailure), never silently: an error answer, an unreachable server, a timeout or a throw. A signed-out answer and `{released:false}`
// (a 200, normal) stay silent; a good give-back clears the slot, so the same failure after it is told again.
export async function releaseClaim(env: PacingEnv, clientToken: string): Promise<void> {
  // A give-back is for a claim that was granted but never used: one whose spawn the host refused, one the deadline cut off before its answer came,
  // or one whose claimed answer was malformed. It does not always follow a claim that set hasSucceeded: a claim in flight across a session start
  // (resetPacing) comes back `claimed` without writing the new session's state. Its give-back is harmless (50 Arms scopes deleteAgentClaim to the
  // session and answers released:false). One that crosses resetPacing itself writes and tells nothing, and its claim lapses in 50 Arms.
  const gen = generation
  try {
    let failure: string | null = null
    try {
      const r = await env.within<Api | undefined>(PACING_READ_DEADLINE_MS, env.call('DELETE', `${CLAIM_PATH}?client_token=${encodeURIComponent(clientToken)}`), () => undefined)
      if (r === undefined) failure = `the give-back timed out after ${PACING_READ_DEADLINE_MS}ms`
      else if (r.unreachable) failure = 'the dashboard MCP server is not reachable from this session'
      else if (!r.ok && !isSignedOut(r)) failure = r.status === 0 ? errText(r) : `the claim give-back answered ${r.status}`
    } catch (err: any) {
      failure = `the give-back failed (${String(err?.message ?? err)})`
    }
    if (gen !== generation) return
    if (failure === null) {
      lastReleaseError = null
      return
    }
    toastOnce(env, 'release', 'Usage pacing could not give back a claimed slot, so a slot it took stays held until it lapses (60 s)', failure)
  } catch {
    /* the claim lapses in 50 Arms */
  }
}

// The sub-agent's pacing line, null when 50 Arms has none for this session. Never rejects.
export async function pacingLine(env: PacingEnv): Promise<string | null> {
  try {
    await refreshPacing(env)
    return peekPacing(await env.now())?.line ?? null
  } catch (err: any) {
    report(env, String(err?.message ?? err))
    return null
  }
}

// The level of the session's current pacing verdict (the `pacing_level` slot of a sub-agent's start), null while 50 Arms has none.
export function pacingLevel(nowMs: number): string | null {
  return peekPacing(nowMs)?.verdict.level ?? null
}

// `result` of the SubagentStart chain with the line appended to its additionalContext (one entry per hook).
export function withLine<R extends { additionalContext?: string[] }>(result: R, line: string | null): R {
  return line === null ? result : { ...result, additionalContext: [...(result.additionalContext ?? []), line] }
}

// the plugin's half of an operator session's compaction handshake. Pure: no `$`, no clock, no files. register.tsx reads the
// file and the engine's answers, hands them here, and does what comes back.
//
// What the handshake is. 50 Arms decides when a session is worth compacting (cost saved against time lost), asks the session's agent to prepare, and only
// after the agent says ready does a compaction run. Nothing compacts by itself. This module decides the things the plugin owns:
//   - THE START: when the agent's ready is accepted, the control file carries a release (`releaseId`, `releaseUntilMs`). At the next main-loop turn end the
//     plugin runs Claude Code's own /compact (`$.command.run({ command: 'compact' })`, verified live on 2.1.299); `readyRelease` says
//     whether one is waiting. The compaction reaches PreCompact and `session.compact` as trigger `manual`. The plugin sets NO early-proposal variable for the
//     main agent, so the main loop proposes only at Claude Code's own threshold.
//   - THE GATE: a `classic.PreCompact` hook refuses an automatic proposal while the session is under the handshake. A person's own /compact (trigger `manual`,
//     which the plugin's own start also is) always passes, and so does a proposal at the size where refusing would end the session (the SAFETY VALVE,
//     `passAtTokens`): a refused proposal there ends the turn with "Context limit reached" until a manual /compact (verified live, Haiku 4.5).
//
// SUB-AGENTS: a sub-agent is gated by its own `agents[id]` entry on Claude Code's `session.compact` event, which names the proposing `agentId`. Its context
// size is NOT in the event and `$.session.usage()` is the main conversation's, so register.tsx records each sub-agent's last model response (`turn.step`'s usage and
// model) and hands it here as `AgentSize`. `agentVerdict` decides one automatic proposal. A sub-agent with no entry is measured against the valve of ITS exact model id
// (`valves`, keyed by exact model id, one entry per version Anthropic still serves, active or deprecated; the dashboard writes it from its model-version catalog: the same per-version limits a dispatched worker gets), never a guessed model.
//
// The control is a local file the session's dashboard MCP relay writes (`~/.config/danxbot/compaction/<sessionId>.json`, shape below): the gate
// never asks the network, because Claude Code proposes before every model request. A function hook that THROWS lets the compaction through (verified
// live), so every decision here returns a verdict.
//
// FAIL OPEN, with ONE exception. Holding is a courtesy of 50 Arms' cost policy, never worth ending a session for: a session that refuses every proposal ends with "Context
// limit reached" (verified live), and the only escape, the safety valve's size, lives in the very file the gate may be unable to read. So whatever the gate
// cannot establish (a control file it cannot read, a read that throws, the MAIN agent's context size) lets Claude Code's own compaction apply and holds nothing.
// The person is told once that the control is unreadable (register.tsx). The exception is a SUB-AGENT whose context size or model the plugin never saw
// (`agentVerdict`): that proposal is refused and told, never guessed; the agent's next model response (`turn.step`) fills its size, and the next
// proposal is judged on it.
//
// The shapes mirror the `CompactionFile` the relay (the dashboard MCP server) writes: a plugin cannot import it.
// A file this module cannot read is `bad`, never a guess.

// The safety valve's size is NOT computed here. 50 Arms computes it once, from the session's model (the model's window less Claude Code's blocking margin
// less the largest single step seen), and the relay writes it into the file as `passAtTokens`: the gate reads that number and holds no copy of the margin,
// so a change to the margin moves every gate. Pinned by the same literal in this plugin's tests and in the relay's own tests.

import type { ReadyRelease } from '../../types'

// Refusal (section 565 "Refusals" of the event-system plan): a PreCompact refusal the compaction handshake decides (the control file), and it fails open with no dashboard, so it stays code.
export const HELD_REASON = '[50 ARMS] automatic compaction is held: your agent compacts the session when it says ready'

// `windowTokens` is the context window 50 Arms assumed for the session's model (its table lists a window per exact model version); the floor and
// the valve were computed from it, so a session whose real window is smaller must not be held (`windowFits`).
export type GateControl = {
  floorTokens: number
  passAtTokens: number
  windowTokens: number
  releaseUntilMs: number | null
  releaseId: string | null
  // what the plugin does once the agent says ready: `compact` runs Claude Code's /compact, `clear` clears the conversation when nothing runs in the session (the main agent's own choice, `clear: true` on its ready, which the dashboard sends and the relay writes).
  mode: CompactionMode
  subagents: SubagentControl
}

export type CompactionMode = 'compact' | 'clear'

export type SubagentControl = {
  // each sub-agent's own control by agent id; `{}` while none has been recommended
  agents: Record<string, AgentControl>
  // the safety-valve size of each active model version, keyed by exact model id: the valve of a sub-agent that has no `agents` entry
  valves: ModelValves
}

// the notice for an engine release the plugin could not read; register.tsx shows it once per process, when the handshake would arm the sub-agents.
export const ENGINE_VERSION_NOTICE =
  'The Claude Code release could not be read, so sub-agent compaction stays off until this session has compacted once (the main agent still compacts when it says ready).'

// one sub-agent's control as the relay writes it: its own safety valve and nothing else. A sub-agent is never released in place: 50 Arms proposes its
// handover to the orchestrator, which asks the sub-agent, so the relay writes no request or release for a sub-agent. Extra keys are ignored, not rejected.
export type AgentControl = { passAtTokens: number }

// the safety-valve size by exact model id (`claude-<line>-...`, e.g. `claude-haiku-5-5`); a version not active is absent
export type ModelValves = Record<string, number>
const MODEL_ID = /^claude-[a-z]+-\S+$/

// `absent`: no file (the relay has not written one yet). `control: null`: the session is not under the handshake.
export type ControlFile = { kind: 'absent' } | { kind: 'control'; control: GateControl | null } | { kind: 'bad'; reason: string }

// The spent main-agent releases are kept in $.store, one record per RELEASE, never keyed by the engine id: a clear that ends the process leaves a new process with a new engine id and an empty $.state, and the relay's file may
// still hold the same release (the dashboard re-sends it until it expires), which must read as spent. The key is `<host id>:<release id>` when the session has a host id (`CLAUDE_CODE_HOST_SESSION_ID`: the desktop's own session
// id, which every process of that session sees, so two sessions never share a record even for a release id minted in the same millisecond), else just the release id (a terminal host's clear keeps its process). A release
// id is a timestamp and holds ':' itself, so a key is never split at one: the newest USED_RELEASE_KEEP records stay (staleReleaseKeys), so the store does not grow with every release ever spent.
export const USED_RELEASE_PREFIX = 'compaction-used-release:'
export const USED_RELEASE_KEEP = 40
export type UsedRelease = { releaseId: string; at: number }
export const usedReleaseKey = (hostId: string | null, releaseId: string): string => `${USED_RELEASE_PREFIX}${hostId === null ? '' : `${hostId}:`}${releaseId}`

// The mark of a compaction clear in progress, kept in $.store because the clear can end the process and everything in $.state with it. It is the desktop session's (key `<host id>`: every process of one desktop session sees the
// same host id and no other session does), written before the clear runs, taken once by the start of the conversation that follows (the clear's own start, or the new process's first start of any source) and
// dropped with it. It names the release it was written for and when it expires, so a mark the new process never found cannot resume a much later start. A host with no host id (a terminal) writes none.
export const CLEAR_MARK_PREFIX = 'compaction-clear-mark:'
export const CLEAR_MARK_TTL_MS = 10 * 60_000
// `holds`: the targets (`PLAN-n`, a card id) the session held when the clear began, which the new conversation is reconnected to if the clear left it unconnected
export type ClearMark = { releaseId: string; at: number; until: number; holds: string[] }
export const compactionClearMarkKey = (hostId: string): string => `${CLEAR_MARK_PREFIX}${hostId}`
// the mark a stored record is, null for anything else
export function clearMarkOf(record: unknown): ClearMark | null {
  const r = record as Partial<ClearMark> | null | undefined
  return r !== null && r !== undefined && typeof r === 'object' && typeof r.releaseId === 'string' && typeof r.at === 'number' && typeof r.until === 'number' && Array.isArray(r.holds) && r.holds.every(h => typeof h === 'string') ? (r as ClearMark) : null
}
// The session a per-session record key belongs to (a session id holds no ':').
const sessionOfKey = (key: string, prefix: string): string => key.slice(prefix.length).split(':')[0]
export function staleSessionKeys(entries: { key: string; at: number }[], prefix: string): string[] {
  const newest = new Map<string, number>()
  for (const e of entries) {
    const session = sessionOfKey(e.key, prefix)
    newest.set(session, Math.max(newest.get(session) ?? 0, e.at))
  }
  const stale = new Set([...newest].sort((a, b) => b[1] - a[1]).slice(USED_RELEASE_KEEP).map(([session]) => session))
  return entries.filter(e => stale.has(sessionOfKey(e.key, prefix))).map(e => e.key)
}
// the records past the newest USED_RELEASE_KEEP, oldest first
export const staleReleaseKeys = (entries: { key: string; at: number }[]): string[] =>
  [...entries]
    .sort((a, b) => b.at - a.at)
    .slice(USED_RELEASE_KEEP)
    .sort((a, b) => a.at - b.at)
    .map(e => e.key)
// The release a stored record spent, null for none or a record that is not one.
export const spentReleaseId = (record: unknown): string | null => {
  const r = record as Partial<UsedRelease> | null | undefined
  return r !== null && r !== undefined && typeof r === 'object' && typeof r.releaseId === 'string' ? r.releaseId : null
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

// The file's text (`null`: no file) as a control, for session `sessionId`. Anything the relay would not have written is `bad` with the reason, and so is a file
// written for another session (the relay names the session in the file: a leftover must not hold a different one). A control that lacks a field this plugin requires
// was written by a platform MCP server older than this plugin: `bad`, naming the update step, never read with a default.
export function parseControlFile(text: string | null, sessionId: string): ControlFile {
  if (text === null) return { kind: 'absent' }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'bad', reason: 'not JSON' }
  }
  if (!isRecord(parsed) || parsed.v !== 1 || typeof parsed.sessionId !== 'string' || !('control' in parsed)) return { kind: 'bad', reason: 'not a compaction file' }
  if (parsed.sessionId !== sessionId) return { kind: 'bad', reason: 'written for another session' }
  const c = parsed.control
  if (c === null) return { kind: 'control', control: null }
  if (!isRecord(c) || !isCount(c.floorTokens) || !isCount(c.passAtTokens) || !isCount(c.windowTokens)) return { kind: 'bad', reason: 'floorTokens, passAtTokens and windowTokens must be whole numbers' }
  if (c.passAtTokens <= c.floorTokens) return { kind: 'bad', reason: 'passAtTokens must be above floorTokens' }
  if (c.windowTokens <= c.passAtTokens) return { kind: 'bad', reason: 'windowTokens must be above passAtTokens' }
  const release = releaseProblem(c)
  if (release !== null) return { kind: 'bad', reason: release }
  const missing = (['mode', 'agents', 'valves'] as const).filter(field => c[field] === undefined)
  if (missing.length > 0) return { kind: 'bad', reason: `${missing.join(', ')} missing: this session's platform MCP server is older than this plugin; restart the session to load the current platform MCP` }
  if (c.mode !== 'compact' && c.mode !== 'clear') return { kind: 'bad', reason: 'mode must be "compact" or "clear"' }
  const agents = parseAgents(c.agents)
  if (typeof agents === 'string') return { kind: 'bad', reason: agents }
  const valves = parseValves(c.valves)
  if (typeof valves === 'string') return { kind: 'bad', reason: valves }
  return {
    kind: 'control',
    control: {
      floorTokens: c.floorTokens,
      passAtTokens: c.passAtTokens,
      windowTokens: c.windowTokens,
      releaseUntilMs: c.releaseUntilMs as number | null,
      releaseId: c.releaseId as string | null,
      mode: c.mode as CompactionMode,
      subagents: { agents, valves },
    },
  }
}

// Why a release pair (the main agent's or a sub-agent's) cannot be read, or null when it can.
function releaseProblem(c: Record<string, unknown>): string | null {
  if ((c.releaseUntilMs === null) !== (c.releaseId === null)) return 'releaseUntilMs and releaseId are both set or both null'
  if (c.releaseUntilMs !== null && !(typeof c.releaseUntilMs === 'number' && Number.isFinite(c.releaseUntilMs))) return 'releaseUntilMs must be a number or null'
  if (c.releaseId !== null && (typeof c.releaseId !== 'string' || c.releaseId === '')) return 'releaseId must be a string or null'
  return null
}

// the `agents` map, or (a string) why it cannot be read.
function parseAgents(value: unknown): Record<string, AgentControl> | string {
  if (!isRecord(value)) return 'agents must be an object keyed by agent id'
  const agents: Record<string, AgentControl> = {}
  for (const [id, a] of Object.entries(value)) {
    if (id === '') return 'agents has an empty agent id'
    if (!isRecord(a)) return `agents.${id} is not an object`
    if (!isCount(a.passAtTokens)) return `agents.${id}.passAtTokens must be a whole number`
    agents[id] = { passAtTokens: a.passAtTokens }
  }
  return agents
}

// the per-version valves, or (a string) why they cannot be read: exact model ids only (`claude-<line>-...`), each a positive whole number.
function parseValves(value: unknown): ModelValves | string {
  if (!isRecord(value)) return 'valves must be an object keyed by model id'
  const valves: ModelValves = {}
  for (const [model, tokens] of Object.entries(value)) {
    if (!MODEL_ID.test(model)) return `valves names ${JSON.stringify(model)}, which is not an exact model id`
    if (!isCount(tokens) || tokens === 0) return `valves.${model} must be a positive whole number`
    valves[model] = tokens
  }
  return valves
}

// Whether the control's floor and valve can be reached in this session. 50 Arms computed them from the window it assumed for the model; when the session's
// real window (`$.session.usage().context.window`, null when the engine cannot say yet) is smaller, a proposal could come before the floor and the valve would
// never be reached. Held only when the real window is not known to be smaller.
export const windowFits = (control: GateControl, realWindow: number | null): boolean => realWindow === null || realWindow >= control.windowTokens

// the session is under the handshake exactly when its file carries a control; only such a session can be given a ready.
export const underHandshake = (file: ControlFile): boolean => file.kind === 'control' && file.control !== null

// A release the plugin acts on: the go-ahead for one compaction (or the clear the agent chose), valid until `untilMs`.
export type { ReadyRelease }

// The release waiting to be acted on, and where the plugin got it: the control file's (the dashboard's stream frame, written by the session's own platform MCP server) when it has an
// unexpired one the plugin has not spent (`spentIds`: the ids it spent), else the one kept from the answer to the agent's own ready call (`held`), which is how a release reaches a session whose server the
// event stream refused. A release is acted on once: whichever carries a spent id gives none.
export function waitingRelease(file: ControlFile, held: ReadyRelease | null, spentIds: ReadonlySet<string>, nowMs: number): ReadyRelease | null {
  const open = (r: ReadyRelease): boolean => r.untilMs > nowMs && !spentIds.has(r.releaseId)
  if (file.kind === 'control' && file.control !== null) {
    const c = file.control
    if (c.releaseUntilMs !== null && c.releaseId !== null && open({ releaseId: c.releaseId, untilMs: c.releaseUntilMs, mode: c.mode })) return { releaseId: c.releaseId, untilMs: c.releaseUntilMs, mode: c.mode }
  }
  return held !== null && open(held) ? held : null
}

// The releases a file or the held one names: the ids whose spent record the plugin must read before judging.
export function candidateReleaseIds(file: ControlFile, held: ReadyRelease | null): string[] {
  const ids = file.kind === 'control' && file.control !== null && file.control.releaseId !== null ? [file.control.releaseId] : []
  return held !== null && !ids.includes(held.releaseId) ? [...ids, held.releaseId] : ids
}

// The control file's own release waiting to be acted on (see waitingRelease).
export const readyRelease = (file: ControlFile, usedReleaseId: string | null, nowMs: number): string | null => waitingRelease(file, null, new Set(usedReleaseId === null ? [] : [usedReleaseId]), nowMs)?.releaseId ?? null

// The agent's ready call: `POST /api/plan-sessions/me/compaction-ready`. Its answer carries the release the dashboard issued for the compaction (`release_id`, with `release_mode` and
// `release_expires_at`), null for a sub-agent's ready.
export const COMPACTION_READY_PATH = '/api/plan-sessions/me/compaction-ready'
export type ReadyAnswerRelease = { kind: 'none' } | { kind: 'release'; release: ReadyRelease } | { kind: 'bad'; why: string }

export function releaseOfReadyAnswer(method: string, path: string, ok: boolean, body: unknown): ReadyAnswerRelease {
  if (!ok || method.toUpperCase() !== 'POST' || path !== COMPACTION_READY_PATH) return { kind: 'none' }
  const b = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : null
  if (b === null || b.release_id === null || b.release_id === undefined) return { kind: 'none' }
  const until = typeof b.release_expires_at === 'number' ? b.release_expires_at : typeof b.release_expires_at === 'string' ? Date.parse(b.release_expires_at) : NaN
  if (typeof b.release_id !== 'string' || b.release_id === '') return { kind: 'bad', why: `release_id is ${JSON.stringify(b.release_id)}` }
  if (b.release_mode !== 'compact' && b.release_mode !== 'clear') return { kind: 'bad', why: `release_mode is ${JSON.stringify(b.release_mode)}` }
  if (!Number.isFinite(until)) return { kind: 'bad', why: `release_expires_at is ${JSON.stringify(b.release_expires_at)}` }
  return { kind: 'release', release: { releaseId: b.release_id, untilMs: until, mode: b.release_mode } }
}

export type GateInput = {
  trigger: unknown
  // the context size now (`$.session.usage().context.tokens`) and the session's real window (`.context.window`); null when the engine could not say
  tokens: number | null
  window: number | null
  file: ControlFile
}

export type Verdict = { pass: true; why: 'manual' | 'no-control' | 'unreadable' | 'unknown-size' | 'valve' } | { pass: false; reason: string }

// The decision, in order:
//   a person's own /compact (and the plugin's own start of a ready compaction) always passes; anything that is not exactly `auto` (or `precompute`, judged the same) is refused;
//   a file with no control (the switch went off, or the file is gone - a week's pruning by the relay) holds nothing: there is no handshake to wait for;
//   a file the gate cannot read, a window smaller than the one the control assumed, and an unknown context size hold nothing either (fail open, above);
//   at the safety valve's size (the file's `passAtTokens`) the proposal passes whatever the handshake says;
//   otherwise it is refused: a ready agent is compacted by the plugin's own /compact, never by releasing a proposal.
export function verdict(input: GateInput): Verdict {
  if (input.trigger === 'manual') return { pass: true, why: 'manual' }
  // a `precompute` (a compaction computed ahead of time, installed by nothing) is judged exactly like an automatic proposal
  if (input.trigger !== 'auto' && input.trigger !== 'precompute') return { pass: false, reason: `${HELD_REASON} (unexpected PreCompact trigger ${JSON.stringify(input.trigger)})` }
  if (input.file.kind === 'bad') return { pass: true, why: 'unreadable' }
  if (input.file.kind === 'absent' || input.file.control === null) return { pass: true, why: 'no-control' }
  if (!windowFits(input.file.control, input.window)) return { pass: true, why: 'no-control' }
  if (input.tokens === null) return { pass: true, why: 'unknown-size' }
  if (input.tokens >= input.file.control.passAtTokens) return { pass: true, why: 'valve' }
  return { pass: false, reason: HELD_REASON }
}

// ---- the sub-agents -----------------------------------------------------------------------------------------------------------------------------------

// The percent of `windowTokens` that `floorTokens` is, rounded DOWN to two decimals: the value of CLAUDE_AUTOCOMPACT_PCT_OVERRIDE that makes Claude Code propose from the floor
// (the same rule the dashboard applies: a proposal a little below the floor is held and costs a hook call, one above it could leave an
// agent that said ready with no proposal to release). Integer arithmetic, so 250000 of 1000000 is exactly 25.
export const floorPercent = (floorTokens: number, windowTokens: number): number => Math.floor((floorTokens * 100 * 100) / windowTokens) / 100

// the engine release whose `session.compact` is known to judge each sub-agent's automatic proposal by agent (verified live, Claude Code 2.1.299). The types of every
// release from 2.1.286 declare the event, but none tells whether an engine serves it per agent, and the runtime exposes no capability flag, so this floor is a verified fact, not a
// guess: a later release can lower it once an older engine is tried. `base` is `$.session.version()`'s release (`2.1.299`, or `2.1.299-dev` for a development build of it); no `base` is no release.
export const SESSION_COMPACT_FLOOR = [2, 1, 299] as const
export function runsSessionCompact(base: string | undefined): boolean {
  const m = base === undefined ? null : /^(\d+)\.(\d+)\.(\d+)(?:-|$)/.exec(base)
  if (m === null) return false
  for (let i = 0; i < 3; i++) {
    const part = Number(m[i + 1])
    if (part !== SESSION_COMPACT_FLOOR[i]) return part > SESSION_COMPACT_FLOOR[i]
  }
  return true
}

// The percent the plugin arms the sub-agents with, null when the session is not under the handshake (nothing is armed, and an armed value is taken back).
export const armedPercentOf = (file: ControlFile): number | null => (file.kind === 'control' && file.control !== null ? floorPercent(file.control.floorTokens, file.control.windowTokens) : null)

// A sub-agent's context as its last model response reported it: the whole prompt it was answered over (uncached, cache-read and cache-written input) and the model that answered.
export type AgentSize = { tokens: number; model: string }
export const sizeOfUsage = (usage: { input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number; model: string }): AgentSize | null => {
  const tokens = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
  // a failed turn ("Prompt is too long") reports no usage at all; it says nothing about the context
  return tokens > 0 ? { tokens, model: usage.model } : null
}

// how many sub-agents' last responses the plugin keeps (the oldest goes first)
export const AGENT_SIZES_KEEP = 256
// how many distinct sub-agent faults the told-once memory holds; the oldest is forgotten past it
export const AGENT_FAULT_TOLD_KEEP = 256
// the told-once memory keeps this many characters of a fault, since the text can embed an id of any length
export const AGENT_FAULT_KEY_MAX = 200

export const AGENT_HELD_REASON = '[50 ARMS] automatic compaction is held: this sub-agent compacts when it says ready'

export type AgentGateInput = {
  agentId: string
  file: ControlFile
  // the sub-agent's last model response; null when the plugin has seen none from it
  size: AgentSize | null
}

// `told: true` is a refusal the person should hear once (the gate cannot establish something it needs), unlike the ordinary hold.
export type AgentVerdict = { pass: true; why: 'no-control' | 'unreadable' | 'valve' } | { pass: false; reason: string; told: boolean }

// The decision for one AUTOMATIC proposal of the sub-agent `agentId` (a person's own /compact is the main agent's and never reaches this), in order:
//   a file with no control holds nothing, and neither does one the gate cannot read (fail open, above): there is no handshake to wait for, or none that can be kept;
//   a context size the plugin never saw is refused and told: a size it cannot read is never guessed;
//   a sub-agent with an entry passes at ITS valve (`passAtTokens`) and is otherwise held: a sub-agent is never compacted in place, only at its valve or by a person's /compact;
//   a sub-agent with no entry (not placed yet, or one the dashboard cannot place) passes at the valve of ITS exact model id, read from its own responses; a model
//   the control has no valve for is refused and told, never given a line's valve, a guessed model or a default valve.
export function agentVerdict(input: AgentGateInput): AgentVerdict {
  const { file, size, agentId } = input
  if (file.kind === 'bad') return { pass: true, why: 'unreadable' }
  if (file.kind === 'absent' || file.control === null) return { pass: true, why: 'no-control' }
  const refuse = (why: string): AgentVerdict => ({ pass: false, reason: `${AGENT_HELD_REASON} (sub-agent ${agentId}: ${why})`, told: true })
  const subagents = file.control.subagents
  if (size === null) return refuse('its context size is not known')
  const entry = subagents.agents[agentId]
  if (entry !== undefined) {
    if (size.tokens >= entry.passAtTokens) return { pass: true, why: 'valve' }
    return { pass: false, reason: AGENT_HELD_REASON, told: false }
  }
  const valve = subagents.valves[size.model]
  if (valve === undefined) return refuse(`it has no compaction control yet and the control has no valve for its model ${JSON.stringify(size.model)}`)
  if (size.tokens >= valve) return { pass: true, why: 'valve' }
  return { pass: false, reason: AGENT_HELD_REASON, told: false }
}

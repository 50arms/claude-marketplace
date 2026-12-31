import type { AgentSpawnInput, AgentSpawnResult } from 'claude-code'

import type { PacingVerdict } from '../../types'
import type { WorkflowPart } from '../bundle/floor'
import { briefOf } from '../builder/card-type'
import { claimSlot, releaseClaim, reportClaimFailure, type ClaimTicket, type RefusalCause } from './pacing-line'
import type { PacingEnv } from './pacing-line'

// The usage-pacing guard on sub-agent spawns. The budget is a STRICT cap on SUB-AGENTS: N means exactly N sub-agents at all times; main threads are never paced.
// So a spawn does not read a count and decide for itself: it CLAIMS its slot from 50 Arms (POST /api/pacing/agents/claim, which places the
// session on its account itself and, under one lock, reads the live count and budget and takes the slot or refuses), and the plugin acts on the
// answer. `pacing-line.ts` makes the claim (one deadline-bound call); this module decides which events word a refusal and fills their slots, picks the haiku downgrade for a claimed spawn
// (`decideSpawn`, pure) and wires the handler (`spawnGuard`); register.tsx only wires the handler in with its dashboard call.
//
// A SCREEN DESIGNER is an Agent call whose brief names the designer profile (`designerStartOf`): a structured brief whose `profile` is it (`briefOf`, the one reader of that brief;
// the retired plain-text brief is refused by the Agent call's own hook, and is no designer here). A design is always drawn by Opus or a better model, whatever the
// board says, so its floor is the higher of Opus and the model the designer's instruction for the card names, at the effort it names: the `hints` of
// `GET /api/agent-profiles/gate-designer/instruction`. The floor is judged on the model's own Agent call (`designerCallCheck`), in the Agent call's
// `tool.call` hook (`CardTypes.onAgentCall`, on the instruction it reads for the start anyway, before the start's type is registered; the engine's check of the plugin's own start after it carries no effort and is not judged), and in
// the `tool.check` hook for a call no such hook answers (a fork), because the start hook is never given the call's `effort` but the call holds it all: its `model`, its `effort` and its brief. A designer call below the floor
// on model or effort, or naming no model or no effort, is refused there before anything starts, with a reason naming the model and effort to pass; hints that cannot be read, or that name
// no model or no effort, refuse it too (`designerGradeFailedReason`): no default floor stands in for them. This module's start guard (`spawnGuard`) only claims the slot and picks the haiku downgrade,
// and `decideSpawn` never downgrades a designer. A designer refusal is not a pacing refusal (it does not start with the prefix below).
//
// The Agent tool's name, as the tool check sees it: `Agent`, and `Task` for an engine that still names it so.
export const isAgentTool = (tool: string): boolean => tool === 'Agent' || tool === 'Task'

// BEHAVIOUR GUARD ONLY: it hooks `agent.spawn` and nothing else, never `tool.call`, so an agent can always save its work (commits, pushes, card
// writes) however tight the budget. It FAILS CLOSED for a signed-in session: a claim that cannot be made (the deadline passed, an error or malformed
// answer) REFUSES the spawn, because an allowed spawn there would be an agent nobody counted (the failure is toasted once per text). The allows
// without a claim are 50 Arms' own answer that it sees no account to cap (no usage report, no verdict, pacing off) and a signed-out session:
// 50 Arms counts none of its agents. A dashboard MCP server that never connected is refused like any failed claim.
//
// The orchestrator profile recognises a paced refusal by its first words, `Usage pacing:`. The cause events' policies open with them (50 Arms keeps those locked), and so does every pacing
// refusal worded here or in the floor.

export type SpawnDecision = { kind: 'allow' } | { kind: 'downgrade'; model: 'haiku' }

// ---- the decision ---------------------------------------------------------------------------------------------------------------

// Model tiers, cheapest first. A spawn is only ever moved DOWN this list, never up.
const TIERS = ['haiku', 'sonnet', 'opus', 'fable'] as const
type Tier = (typeof TIERS)[number]

export function tierOf(model: string | undefined): Tier | null {
  if (model === undefined) return null
  const lower = model.toLowerCase()
  return TIERS.find(t => lower.includes(t)) ?? null
}

// "Tight": the spawn would take the last free slot under a budget (at most TIGHT_FREE_SLOTS slots free). One rule, documented here and tested.
export const TIGHT_FREE_SLOTS = 1
// a slot that belongs to a queue ticket ahead of the spawn is not free (`reserved`).
export function isTight(budget: number | null, running: number, reserved: number): boolean {
  return budget !== null && budget - running - reserved <= TIGHT_FREE_SLOTS
}

// The first words of every pacing refusal (see the header).
export const REFUSAL_PREFIX = 'Usage pacing:'

// The event of each cause 50 Arms' own claim answer names (its `refusalOf`), never re-derived here.
const CAUSE_EVENTS = { level: 'subagent.refused.pacing_level', budget: 'subagent.refused.pacing_budget', reserved: 'subagent.refused.pacing_queue' } as const

// What a pacing refusal tells, in order, each event fired only while its case holds; the words of each are its policy's (`env.refusalWords`). First the cause. Then the account's figures, when the answer carries them (one for a
// ready ticket carries none). Then the queue place, when the answer names a ticket: the refused spawn waits on it and 50 Arms messages this session when it is ready.
// No text the plugin writes names the ticket's number, because no screen shows it and an agent repeats it to people: the floor lines of the two ticket events carry the place and the hold only. The slot `pacing_ticket` is still
// filled, because the dashboard's own wording of those two events names it until that wording drops it; a slot a text does not name is never told, so the value is harmless once it does, and withheld it would be told as an unavailable slot.
export function pacingRefusal(v: PacingVerdict | null, why: RefusalCause, ticket: ClaimTicket | null): WorkflowPart[] {
  const parts: WorkflowPart[] = [{ event: CAUSE_EVENTS[why], slots: {} }]
  if (v !== null) {
    parts.push({ event: 'subagent.refused.pacing_figures', slots: { pacing_level: v.level.replace('_', ' '), running_sub_agents: String(v.subAgents), pacing_budget_text: budgetOf(v), pacing_reset_text: resetOf(v) } })
  }
  if (ticket?.state === 'waiting') {
    parts.push({ event: 'subagent.refused.pacing_ticket_waiting', slots: { pacing_ticket: ticket.id, pacing_ticket_place: String(ticket.place), pacing_hold_minutes: String(ticket.holdMinutes) } })
  }
  if (ticket?.state === 'ready') parts.push({ event: 'subagent.refused.pacing_ticket_ready', slots: { pacing_ticket: ticket.id } })
  return parts
}

function budgetOf(v: PacingVerdict): string {
  return v.budget === null ? 'no cap' : v.budget === 0 ? 'budget 0 (start no sub-agent)' : `budget ${v.budget} at once`
}

function resetOf(v: PacingVerdict): string {
  return v.resetsAt === null ? 'its reset time is unknown' : `usage resets at ${v.resetsAt}`
}

// The budget's unit is the ACCOUNT's running sub-agents (main threads and worker dispatches are counted as `mainAgents` but never compared), which the claim's
// answer carries as `subAgents` (the count before this claim). `requested` is the model the call names (a fork: the parent's), or undefined when the call
// names none: the start then runs on the parent's model, and haiku is the lowest tier, so it is moved to haiku whatever that model is. A refusal never reaches here (50 Arms refuses the claim itself); this picks the haiku downgrade for a claimed spawn taking the last free slot,
// unless the spawn is a designer (never moved).
export function decideSpawn(verdict: PacingVerdict | null, requested: string | undefined, designer: boolean): SpawnDecision {
  if (verdict === null || designer) return { kind: 'allow' }
  if (isTight(verdict.budget, verdict.subAgents, verdict.reservedAgents)) {
    if (requested === undefined) return { kind: 'downgrade', model: 'haiku' }
    const tier = tierOf(requested)
    // an unknown model name is left alone: it cannot be placed on the tier list, so "below it" is not knowable
    if (tier !== null && tier !== 'haiku') return { kind: 'downgrade', model: 'haiku' }
  }
  return { kind: 'allow' }
}

// The designer profile's name: a start whose structured brief's `profile` is it.
export const DESIGNER_PROFILE = 'gate-designer'

// A designer start: the card it names (null when its target is no card). Null for any other start: a structured brief of another profile, one that cannot be read or a
// brief that is not structured (its own Agent call hook refuses or passes it) is no designer whatever it says.
export type DesignerStart = { card: string | null }
export function designerStartOf(prompt: unknown): DesignerStart | null {
  const read = briefOf(prompt)
  if (read === null || !('brief' in read) || read.brief.profile !== DESIGNER_PROFILE) return null
  return { card: read.brief.target.kind === 'card' ? read.brief.target.id : null }
}

// Effort levels, lowest first.
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
type Effort = (typeof EFFORTS)[number]
const effortOf = (v: unknown): Effort | null => EFFORTS.find(x => x === String(v).toLowerCase()) ?? null

// The designer's grade: the model tier and the effort its instruction for the card names.
export type DesignerGrade = { model: Tier; effort: Effort }

// The designer's floor: the higher of Opus and the grade's model, at the grade's effort.
export function designerFloor(grade: DesignerGrade): DesignerGrade {
  return { model: TIERS.indexOf(grade.model) < TIERS.indexOf('opus') ? 'opus' : grade.model, effort: grade.effort }
}

// Why a designer start is refused when its grade cannot be read (fail closed: no default floor stands in for it).
export function designerGradeFailedReason(card: string, failure: string): string {
  return `The model and effort the designer of ${card} must run on could not be read from its instruction (${failure}), so this designer start cannot be judged against them and is refused. Start it again once 50 Arms answers them.`
}

// The grade the hints of the designer's instruction name, or the refusal of a start whose hints cannot be read or name no known model or effort. Never rejects.
async function designerGradeOf(card: string, hintsOf: (card: string) => Promise<unknown>): Promise<{ grade: DesignerGrade } | { deny: string }> {
  try {
    const hints = ((await hintsOf(card)) ?? {}) as Record<string, unknown>
    const model = tierOf(typeof hints.model === 'string' ? hints.model : undefined)
    const effort = effortOf(hints.effort)
    if (model !== null && effort !== null) return { grade: { model, effort } }
    return { deny: designerGradeFailedReason(card, `its hints name model ${JSON.stringify(hints.model)} and effort ${JSON.stringify(hints.effort)}`) }
  } catch (err) {
    return { deny: designerGradeFailedReason(card, err instanceof Error ? err.message : String(err)) }
  }
}

// A designer whose spawn runs below the floor (`designerFloor` of its grade), on model or effort: the event saying how with its slots, or null when it does not. An
// unknown model name is not on the tier list, so it is left alone. A call naming no model (it would inherit the session's, which the check cannot see) or no effort (null) is refused: the plugin cannot tell it.
export function designerShortfall(grade: DesignerGrade, requestedModel: string | undefined, requestedEffort: string | null, subagentType: string): WorkflowPart | null {
  const floor = designerFloor(grade)
  const tier = tierOf(requestedModel)
  const effort = effortOf(requestedEffort)
  const slots = { design_grade_model: grade.model, design_grade_effort: grade.effort, design_floor_model: floor.model, design_floor_effort: floor.effort }
  if (effort === null) return { event: 'subagent.refused.designer_effort_unknown', slots: { ...slots, agent_type: subagentType } }
  const modelBelow = requestedModel === undefined || (tier !== null && TIERS.indexOf(tier) < TIERS.indexOf(floor.model))
  const effortBelow = EFFORTS.indexOf(effort) < EFFORTS.indexOf(floor.effort)
  if (!modelBelow && !effortBelow) return null
  return { event: 'subagent.refused.designer_below_floor', slots: { ...slots, requested_model: requestedModel ?? 'no model named (it inherits the session model)', requested_effort: effort } }
}

// What follows a designer shortfall: the model and effort to pass in the Agent call.
export function designerFix(grade: DesignerGrade): WorkflowPart {
  const floor = designerFloor(grade)
  return { event: 'subagent.refused.designer_fix_call', slots: { design_floor_model: floor.model, design_floor_effort: floor.effort } }
}

// Why a spawn is refused when its claim could not be made (fail closed).
// Refusal (section 565 "Refusals" of the event-system plan): the spawn guard is fail-closed when the claim cannot be made, so this refusal stays code.
// `nextStep` is what 50 Arms' refusal of the claim says to do, passed on in its own words.
export function claimFailedReason(failure: string, nextStep?: string): string {
  const again = nextStep === undefined ? 'once the dashboard answers.' : `once you have done what 50 Arms says:\n\n${nextStep}`
  return (
    `${REFUSAL_PREFIX} the spawn could not claim its slot from 50 Arms (${failure}). The budget is a strict cap, so no sub-agent starts until the ` +
    'claim can be made. This refusal names no ticket to wait on, so do not pause on pacing: record any unrecorded state on the card it ' +
    `concerns and start the spawn again ${again}`
  )
}

// The designer floor, judged on the Agent call itself. `input` is the call's whole input (`prompt`, `model`, `effort`, `subagent_type`); `hintsOf` gives the `hints` of the designer's instruction
// for the card, and is asked only for a designer start. Null when the call may go on (not a designer, or at or above the floor); otherwise the verdict that refuses it, worded by the bundle's texts (`refusalWords`).
export type DesignerVerdict = { decision: 'deny'; reason: string }
export async function designerCallCheck(env: Pick<PacingEnv, 'refusalWords'>, input: unknown, hintsOf: (card: string) => Promise<unknown>, agentId?: string): Promise<DesignerVerdict | null> {
  const call = (input !== null && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const designer = designerStartOf(call.prompt)
  if (designer === null) return null
  const card = designer.card
  if (card === null) return { decision: 'deny', reason: 'A designer brief names its card ("card": "<card id>"); this one names none, so the model and effort it must run on cannot be read and the start is refused.' }
  const graded = await designerGradeOf(card, hintsOf)
  if ('deny' in graded) return { decision: 'deny', reason: graded.deny }
  const shortfall = designerShortfall(graded.grade, typeof call.model === 'string' ? call.model : undefined, typeof call.effort === 'string' ? call.effort : null, typeof call.subagent_type === 'string' ? call.subagent_type : 'the built-in agent')
  if (shortfall === null) return null
  return { decision: 'deny', reason: await env.refusalWords([shortfall, designerFix(graded.grade)], agentId) }
}

// A start the guard moved: the model it was asked for (null: the call named none) and the model it runs on, as the engine answered it.
export type ModelMove = { asked: string | null; runsOn: string }

// `onMoved` hears of each start that began on another model than it asked for, before the start is answered.
export function spawnGuard(env: PacingEnv, onMoved: (e: AgentSpawnInput, move: ModelMove) => void) {
  return async (e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> => {
    const designer = designerStartOf(e.prompt)
    const claim = await claimSlot(env)
    if (claim.kind === 'failed') {
      reportClaimFailure(env, claim.failure)
      return { deny: claimFailedReason(claim.failure, claim.nextStep) }
    }
    // 50 Arms refused the claim, so the spawn is refused, worded from 50 Arms' own cause whatever the plugin's reading of the verdict says
    if (claim.kind === 'refused') return { deny: await env.refusalWords(pacingRefusal(claim.pacing?.verdict ?? null, claim.why, claim.ticket), e.parentAgentId) }
    let decision: SpawnDecision = { kind: 'allow' }
    if (claim.kind === 'claimed') decision = decideSpawn(claim.pacing?.verdict ?? null, e.fork ? e.parentModel : e.model, designer !== null)
    try {
      // a fork ignores `model`, so there is nothing to rewrite
      const movedTo = decision.kind === 'downgrade' && !e.fork ? decision.model : null
      const started = await next(movedTo === null ? e : { ...e, model: movedTo })
      if (movedTo !== null && started.deny === undefined) onMoved(e, { asked: e.model ?? null, runsOn: started.model })
      // The host's refusal gives the claim back by its client token
      if (claim.kind === 'claimed' && started.deny !== undefined) await releaseClaim(env, claim.clientToken)
      return started
    } catch (err) {
      if (claim.kind === 'claimed') await releaseClaim(env, claim.clientToken)
      throw err
    }
  }
}

import type { AgentSpawnInput, AgentSpawnResult } from 'claude-code'

import type { PacingVerdict } from '../../types'
import { briefOf } from '../builder/card-type'
import { claimSlot, releaseClaim, reportClaimFailure, type ClaimTicket } from './pacing-line'
import { PACING_READ_DEADLINE_MS, reachDashboard } from './pacing-line'
import type { PacingEnv } from './pacing-line'

// The usage-pacing guard on sub-agent spawns. The budget is a STRICT cap on SUB-AGENTS: N means exactly N sub-agents at all times; main threads are never paced.
// So a spawn does not read a count and decide for itself: it CLAIMS its slot from 50 Arms (POST /api/pacing/agents/claim, which places the
// session on its account itself and, under one lock, reads the live count and budget and takes the slot or refuses), and the plugin acts on the
// answer. `pacing-line.ts` makes the claim (one deadline-bound call); this module words a refusal, picks the haiku downgrade for a claimed spawn
// (`decideSpawn`, pure) and wires the handler (`spawnGuard`); register.tsx only wires the handler in with its dashboard call.
//
// A SCREEN DESIGNER is a spawn whose brief names the designer profile (`designerStartOf`): a structured brief whose `profile` is it (`briefOf`, the one reader of that brief), or a
// brief whose first line does (`isDesignerBrief`). A design is always drawn by Opus or a better model, whatever the
// board says, so its floor is the higher of Opus and the model of the board's plan-design review grade, at that grade's effort: the model and effort that
// `GET /api/issues/<card>/quality-gates/plan-design/instruction` answers. A designer is never moved to a smaller model: `decideSpawn` never downgrades it,
// and a designer whose spawn runs below the floor on model or effort is refused before any claim (`designerShortfall`, `designerRefusal`), with a reason that is not a pacing
// refusal (it does not start with the prefix below). A grade that cannot be read refuses the start too (`designerGradeFailedReason`): no default floor
// stands in for it. The model a spawn runs on is read as the engine resolves it (`requestedModelOf`): the call's `model`, else the agent type's own model
// from its agent file (`agentFileModel`), else the parent's. Its effort is the agent type's own (`agentFileEffort`): the Agent tool's own `effort`
// argument is not in the spawn hook's input, so a lower one cannot be seen here. A structured brief's start runs as its own agent type, which carries no model and no effort: its
// model is the call's `model` and its effort the call's `effort`, which the Agent call's own hook holds for its spawn (`callEffort`).
//
// BEHAVIOUR GUARD ONLY: it hooks `agent.spawn` and nothing else, never `tool.call`, so an agent can always save its work (commits, pushes, card
// writes) however tight the budget. It FAILS CLOSED for a signed-in session: a claim that cannot be made (the deadline passed, an error or malformed
// answer) REFUSES the spawn, because an allowed spawn there would be an agent nobody counted (the failure is toasted once per text). The allows
// without a claim are 50 Arms' own answer that it sees no account to cap (no usage report, no verdict, pacing off) and a signed-out session:
// 50 Arms counts none of its agents. A dashboard MCP server that never connected is refused like any failed claim.
//
// These are the prefixes the plan-workflow skill quotes (`Usage pacing:` on a refused spawn): a change to the refusal text must update
// 50arms/skills/plan-workflow/SKILL.md in the same change.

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

// What the plan-workflow skill quotes (see the header): the refusal the model reads starts with this.
export const REFUSAL_PREFIX = 'Usage pacing:'

// How long 50 Arms holds a slot for a queued ticket once it is ready; the refusal's ready-ticket wording names it.
const TICKET_HOLD_MINUTES = 10

// What a paced session does: record its state on its card, pause on `pacing`, and wait; no work of its own. 50 Arms messages it when its queue ticket is ready.
export const PACED_STOP = 'Record any unrecorded state on the card it concerns, pause with PUT /api/plan-sessions/me/pause {waits_on: "pacing"}, do not do the work yourself, and wait until you are told to continue.'

// The refusal the model reads, worded from the cause 50 Arms' own claim answer names (`refusal`, from its `refusalOf`), never re-derived here. Refusal (section
// 565 "Refusals" of the event-system plan): a refusal the pacing check decides, so its words stay code. `v` is the verdict of the claim's answer, null when the
// answer carries no figures (a ready ticket). `ticket` is the queue ticket the answer names (DEC-3538): the refused spawn waits on it, and 50 Arms messages
// this session when it is ready, so the refusal never tells the session to wait for a pacing message or to retry.
export function denyReason(v: PacingVerdict | null, why: 'level' | 'budget' | 'reserved', ticket: ClaimTicket | null): string {
  const cause = causeOf(v, why)
  const figures = v === null ? '' : ` (level ${v.level.replace('_', ' ')}, ${budgetOf(v)}; ${resetOf(v)})`
  const head = `${REFUSAL_PREFIX} ${cause}${figures}.`
  if (ticket === null) return `${head} ${PACED_STOP}`
  const queue =
    ticket.state === 'ready'
      ? `Your ticket ${ticket.id} is ready, but its hold cannot be used now: 50 Arms returns it to the queue and messages this session when it is ready again.`
      : `Your spawn is queued as ticket ${ticket.id}, place ${ticket.place} in the queue for this account. 50 Arms messages this session when the ticket is ready, ` +
        `and holds the slot for it for ${TICKET_HOLD_MINUTES} minutes once it is ready.`
  return `${head} ${queue} ${PACED_STOP}`
}

// the cause of a refusal in words; a null verdict names the cause without its figures
function causeOf(v: PacingVerdict | null, why: 'level' | 'budget' | 'reserved'): string {
  if (why === 'level') return v === null ? 'this account is not on pace' : `this account is ${v.level.replace('_', ' ')}`
  if (why === 'budget') return v === null ? 'no sub-agent slot is free on this account' : `${v.subAgents} sub-agent(s) already run on this account against ${budgetOf(v)}`
  return v === null
    ? 'tickets wait ahead of this spawn for a free slot'
    : `${v.subAgents} sub-agent(s) run on this account and tickets wait ahead of this spawn for a free slot, against ${budgetOf(v)}`
}

function budgetOf(v: PacingVerdict): string {
  return v.budget === null ? 'no cap' : v.budget === 0 ? 'budget 0 (start no sub-agent)' : `budget ${v.budget} at once`
}

function resetOf(v: PacingVerdict): string {
  return v.resetsAt === null ? 'its reset time is unknown' : `usage resets at ${v.resetsAt}`
}

// The budget's unit is the ACCOUNT's running sub-agents (main threads and worker dispatches are counted as `mainAgents` but never compared), which the claim's
// answer carries as `subAgents` (the count before this claim). `requested` is the model the call names (a fork: the parent's), or undefined when the call
// names none: the start then runs on its agent type's model, and haiku is the lowest tier, so it is moved to haiku whatever that model is (no agent file is
// read). A refusal never reaches here (50 Arms refuses the claim itself); this picks the haiku downgrade for a claimed spawn taking the last free slot,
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

// The designer profile's name: a spawn whose brief's first non-empty line starts with it followed by a space (`gate-designer <card id>`).
const DESIGNER_PROFILE = 'gate-designer'
// The brief's first non-empty line, or null for a brief that is not a string or has none.
export function firstLine(prompt: unknown): string | null {
  if (typeof prompt !== 'string') return null
  return prompt.split(/\r?\n/).map(line => line.trim()).find(line => line !== '') ?? null
}
export function isDesignerBrief(prompt: unknown): boolean {
  return firstLine(prompt)?.startsWith(`${DESIGNER_PROFILE} `) ?? false
}

// A designer start: the card it names (null when it names none) and whether its brief is the structured one (CP-200), whose effort is its Agent call's. Null for any other start: a
// structured brief of another profile, or one that cannot be read (its own Agent call hook has refused it), is no designer whatever its first line says.
export type DesignerStart = { card: string | null; structured: boolean }
export function designerStartOf(prompt: unknown): DesignerStart | null {
  const read = briefOf(prompt)
  if (read !== null) return 'brief' in read && read.brief.profile === DESIGNER_PROFILE ? { card: read.brief.card, structured: true } : null
  return isDesignerBrief(prompt) ? { card: designerCardOf(prompt), structured: false } : null
}

// Effort levels, lowest first.
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
type Effort = (typeof EFFORTS)[number]
const effortOf = (v: unknown): Effort | null => EFFORTS.find(x => x === String(v).toLowerCase()) ?? null

// The board's plan-design review grade: a model tier and an effort.
export type DesignerGrade = { model: Tier; effort: Effort }

// The designer's floor: the higher of Opus and the grade's model, at the grade's effort.
export function designerFloor(grade: DesignerGrade): DesignerGrade {
  return { model: TIERS.indexOf(grade.model) < TIERS.indexOf('opus') ? 'opus' : grade.model, effort: grade.effort }
}

// The card a designer brief names: the word after the profile on its first line (`gate-designer ABC-12`), or null when there is none.
export function designerCardOf(prompt: unknown): string | null {
  const first = firstLine(prompt)
  if (first === null || !first.startsWith(`${DESIGNER_PROFILE} `)) return null
  return first.slice(DESIGNER_PROFILE.length).trim().split(/\s+/)[0] || null
}

// What a structured designer brief below the floor changes: the model and the effort it names in its Agent call, since its type carries neither.
export function designerCallFix(grade: DesignerGrade): string {
  const floor = designerFloor(grade)
  return `Start the designer again naming ${floor.model} or better and ${floor.effort} effort or higher in its Agent call.`
}

// Why a designer start is refused when the board's grade cannot be read (fail closed: no default floor stands in for it).
export function designerGradeFailedReason(card: string, failure: string): string {
  return `The plan-design review grade of the board of ${card} could not be read (${failure}), so this designer start cannot be judged against it and is refused. Start it again once the dashboard answers.`
}

// Reads the grade of the board the card lives on: one dashboard call under the one pacing deadline, waiting for a server still connecting as the slot
// claim does. Never rejects.
async function readDesignerGrade(env: PacingEnv, card: string): Promise<{ grade: DesignerGrade } | { deny: string }> {
  const failed = (why: string) => ({ deny: designerGradeFailedReason(card, why) })
  try {
    const reached = await reachDashboard(env, await env.now(), `the grade read took longer than its ${PACING_READ_DEADLINE_MS} ms deadline`, () =>
      env.call('GET', `/api/issues/${encodeURIComponent(card)}/quality-gates/plan-design/instruction`),
    )
    if (reached.kind === 'failed') return failed(reached.failure)
    if (reached.kind === 'unloaded') return failed('the plugin was unloaded while waiting')
    const gate = reached.r
    if (!gate.ok) return failed(`the gate instruction was not answered: status ${gate.status}`)
    const model = tierOf(typeof gate.body?.model === 'string' ? gate.body.model : undefined)
    const effort = effortOf(gate.body?.effort)
    if (model === null || effort === null) return failed(`the grade names model ${JSON.stringify(gate.body?.model)} and effort ${JSON.stringify(gate.body?.effort)}`)
    return { grade: { model, effort } }
  } catch (err) {
    return failed(err instanceof Error ? err.message : String(err))
  }
}

// A designer whose spawn runs below the floor (`designerFloor` of the board's grade), on model or effort: the sentence saying how, or null when it does not. An
// unknown model name is not on the tier list, so it is left alone. An effort that is not known (null) is below: the plugin cannot tell it.
export function designerShortfall(grade: DesignerGrade, requestedModel: string | undefined, requestedEffort: string | null, subagentType: string): string | null {
  const floor = designerFloor(grade)
  const tier = tierOf(requestedModel)
  const effort = effortOf(requestedEffort)
  const head = `The board's plan-design review grade is ${grade.model} at ${grade.effort} effort, so a screen design runs on ${floor.model} or better at ${floor.effort} effort or higher`
  if (effort === null) return `${head}, and the plugin cannot tell which effort the agent type ${subagentType} runs on.`
  const modelBelow = tier !== null && TIERS.indexOf(tier) < TIERS.indexOf(floor.model)
  const effortBelow = EFFORTS.indexOf(effort) < EFFORTS.indexOf(floor.effort)
  if (!modelBelow && !effortBelow) return null
  return `${head}, and this designer start runs on ${requestedModel ?? 'an unknown model'} at ${effort} effort.`
}

// What the plugin's own agent types run on, as listed from the agent files when a refusal is worded.
export type OwnAgentType = { type: string; model: string | null; effort: string | null }

// The refusal the model reads: the shortfall, then the cheapest of the plugin's own agent types that meets the floor (lowest model, then lowest effort), or that
// none does. It is not a pacing refusal, so it does not start with REFUSAL_PREFIX.
export function designerRefusal(grade: DesignerGrade, shortfall: string, types: OwnAgentType[]): string {
  const floor = designerFloor(grade)
  const rank = (t: OwnAgentType): [number, number] | null => {
    const tier = tierOf(t.model ?? undefined)
    const effort = effortOf(t.effort)
    return tier === null || effort === null ? null : [TIERS.indexOf(tier), EFFORTS.indexOf(effort)]
  }
  const meets = types
    .flatMap(t => { const k = rank(t); return k !== null && k[0] >= TIERS.indexOf(floor.model) && k[1] >= EFFORTS.indexOf(floor.effort) ? [{ t, k }] : [] })
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1])[0]
  const fix = meets === undefined
    ? "None of the plugin's agent types runs at that floor, so no designer can start on this board until one does."
    : `Start the designer again on ${meets.t.type} (the cheapest of the plugin's agent types that meets it), and drop or change any model parameter so it is not below ${floor.model}.`
  return `${shortfall} ${fix}`
}

// Why a refusal cannot name an agent type: the agent files could not be listed. The start is still refused.
export function ownAgentsFailedReason(shortfall: string, failure: string): string {
  return `${shortfall} The plugin's agent types could not be listed (${failure}), so the start is refused without naming one: use one of the plugin's worker agent types at the floor above.`
}

// The model a spawn runs on if left alone: a fork always inherits the parent's; else the call's `model` (the Agent tool's parameter, which outranks the
// agent type's own model); else the agent type's own model (`ownModel`, null for a type whose model the plugin does not read); else the parent's.
export function requestedModelOf(e: { fork: boolean; parentModel: string; model?: string }, ownModel: string | null): string {
  if (e.fork) return e.parentModel
  return e.model ?? ownModel ?? e.parentModel
}

// The agent file of a plugin's own agent type: `<plugin>:<name>` is `<root>/agents/<name>.md` (a nested folder is a `:` in the type). Null for a type
// another plugin or the engine defines, whose file this plugin does not read.
export function ownAgentFile(pluginName: string, pluginRoot: string, subagentType: string): string | null {
  const prefix = `${pluginName}:`
  if (!subagentType.startsWith(prefix)) return null
  return `${pluginRoot}/agents/${subagentType.slice(prefix.length).split(':').join('/')}.md`
}

// The value an agent file's frontmatter names for `key` (`model: sonnet`). Undefined when it names none or `inherit` (the parent's), or when the file has no
// frontmatter.
function frontmatterValue(text: string, key: 'model' | 'effort'): string | undefined {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  const line = frontmatter === null ? null : new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(frontmatter[1])
  if (line === null) return undefined
  const value = line[1].replace(/^(['"])(.*)\1$/, '$2')
  return value === '' || value === 'inherit' ? undefined : value
}
export const agentFileModel = (text: string): string | undefined => frontmatterValue(text, 'model')
export const agentFileEffort = (text: string): string | undefined => frontmatterValue(text, 'effort')

// Why a spawn is refused when the model its agent type runs on cannot be read from the agent file (fail closed: the spawn cannot be judged).
export function agentModelFailedReason(subagentType: string, failure: string): string {
  return `The model the agent type ${subagentType} runs on could not be read from its agent file (${failure}), so this spawn cannot be judged against the budget and is refused.`
}

// Why a spawn is refused when its claim could not be made (fail closed).
// Refusal (section 565 "Refusals" of the event-system plan): the spawn guard is fail-closed when the claim cannot be made, so this refusal stays code.
export function claimFailedReason(failure: string): string {
  return (
    `${REFUSAL_PREFIX} the spawn could not claim its slot from 50 Arms (${failure}). The budget is a strict cap, so no sub-agent starts until the ` +
    'claim can be made. This refusal names no ticket to wait on, so do not pause on pacing: record any unrecorded state on the card it ' +
    'concerns and start the spawn again once the dashboard answers.'
  )
}

// The `agent.spawn` hook.
// What a plugin agent type runs on, read from its agent file (`agentGrade`) for a designer start. A failed read refuses the spawn (fail closed): what it
// would run on cannot be judged. An undefined answer is a type that is not the plugin's own: its model and effort cannot be told.
type Own = { model: string | null; effort: string | null }
async function readOwnGrade(env: PacingEnv, e: AgentSpawnInput): Promise<{ own: Own | undefined } | { deny: string }> {
  try {
    return { own: await env.agentGrade(e.subagentType) }
  } catch (err) {
    return { deny: agentModelFailedReason(e.subagentType, err instanceof Error ? err.message : String(err)) }
  }
}

export function spawnGuard(env: PacingEnv) {
  return async (e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> => {
    const designer = designerStartOf(e.prompt)
    // a designer below the board's grade is refused before any slot is claimed: nothing is counted, nothing is started
    if (designer !== null) {
      const card = designer.card
      if (card === null) return { deny: "A designer brief names its card on its first line (gate-designer <card id>); this one names none, so its board's grade cannot be read and the start is refused." }
      const graded = await readDesignerGrade(env, card)
      if ('deny' in graded) return { deny: graded.deny }
      // a structured brief's start runs as its own type, which names no model or effort: the call's own stand. A fork inherits the parent's model and runs on no agent file of its own:
      // its effort cannot be told
      let own: Own | undefined = { model: null, effort: designer.structured ? env.callEffort(e.tool_use_id) : null }
      if (!designer.structured && !e.fork) {
        const read = await readOwnGrade(env, e)
        if ('deny' in read) return { deny: read.deny }
        own = read.own
      }
      const shortfall = designerShortfall(graded.grade, requestedModelOf(e, own?.model ?? null), own?.effort ?? null, e.subagentType)
      if (shortfall !== null && designer.structured) return { deny: `${shortfall} ${designerCallFix(graded.grade)}` }
      if (shortfall !== null) {
        try {
          return { deny: designerRefusal(graded.grade, shortfall, await env.ownAgentTypes()) }
        } catch (err) {
          return { deny: ownAgentsFailedReason(shortfall, err instanceof Error ? err.message : String(err)) }
        }
      }
    }
    const claim = await claimSlot(env)
    if (claim.kind === 'failed') {
      reportClaimFailure(env, claim.failure)
      return { deny: claimFailedReason(claim.failure) }
    }
    // 50 Arms refused the claim, so the spawn is refused, worded from 50 Arms' own cause whatever the plugin's reading of the verdict says
    if (claim.kind === 'refused') return { deny: denyReason(claim.pacing?.verdict ?? null, claim.why, claim.ticket) }
    let decision: SpawnDecision = { kind: 'allow' }
    if (claim.kind === 'claimed') decision = decideSpawn(claim.pacing?.verdict ?? null, e.fork ? e.parentModel : e.model, designer !== null)
    try {
      // a fork ignores `model`, so there is nothing to rewrite
      const started = await next(decision.kind === 'downgrade' && !e.fork ? { ...e, model: decision.model } : e)
      // The host's refusal gives the claim back by its client token
      if (claim.kind === 'claimed' && started.deny !== undefined) await releaseClaim(env, claim.clientToken)
      return started
    } catch (err) {
      if (claim.kind === 'claimed') await releaseClaim(env, claim.clientToken)
      throw err
    }
  }
}

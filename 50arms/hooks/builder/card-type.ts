import type { AgentSpawnInput, AgentSpawnResult } from 'claude-code'

import { buildStartCardOf } from './start'

// A build sub-agent holds its agent role and its card's behavior policies in its system prompt, where its own compaction cannot remove them and nothing has to fetch them.
// For each card a card orchestrator builds, the plugin registers one agent type in the engine's memory (no file on disk): its system prompt is the plugin's base text, then the
// agent profile instruction of the `work` profile for that card, as the dashboard answers it to the orchestrator's own key (one text for every caller: the plugin only places it).
// A build start (the one recognition, `buildStartCardOf`) is started as that type: the orchestrator's Agent call names a worker type, and the `agent.spawn` hook rewrites the
// start to the card's type. The model and the effort come from the call, never from the type, which carries neither.
//
// Hidden yet startable. The engine works out which types a main-conversation Agent call may start when the call begins, by asking `agent.offer`, before any `agent.spawn` hook
// runs, and the model's list of types is asked on its own requests. So a card's type answers the offer only from the `tool.call` hook of that build start's own Agent call until the
// spawn it becomes has started (or, for a call that never reaches its spawn, until the call ends): a type never offered cannot be the target of a rewrite, and a type always offered
// joins the orchestrator's list (measured on the desktop build). A foreground start's call lasts the sub-agent's whole run, which the offer does not.
//
// Its registration is made in that same `tool.call` hook, before the call goes on: every build start reads the instruction again and replaces the card's type, so a card
// never holds two and each sub-agent is given the card's policies as they are at its start. Each registration also removes the types of Done or Cancelled cards; every type
// ends with the session. The pure part is here; every `$` call is in the hooks module, which hands each call of this one its calls (`CardTypeEnv`).

export type Registered = { agent: string; dispose: () => Promise<void> }

export type CardTypeEnv = {
  // the role key the session holds now (`card:<id>` for a card)
  roleKey: () => Promise<string>
  // the agent profile instruction of the `work` profile for the card, whole; throws with the reason when it cannot be read
  instruction: (card: string) => Promise<string>
  // the plugin's base text that opens the type's system prompt
  baseText: () => string
  // registers (or replaces) the agent type; throws with the engine's reason
  register: (spec: CardTypeSpec) => Promise<Registered>
  // the card's derived status; throws when it cannot be read
  statusOf: (card: string) => Promise<string>
  // a fault that refuses nothing (a type of a finished card that could not be checked stays until the session ends)
  warn: (text: string) => void
}

export type CardTypeSpec = { name: string; description: string; prompt: string }

// The short name of a card's type: the plugin names it `<plugin>:card-<id>`. Lowercase, so it holds only the letters, digits and `-` a type name takes.
export const cardTypeName = (card: string): string => `card-${card.toLowerCase()}`

export function cardTypeSpec(card: string, base: string, instruction: string): CardTypeSpec {
  return { name: cardTypeName(card), description: `A build sub-agent of card ${card}, started by the plugin for its card orchestrator.`, prompt: `${base}\n\n${instruction}` }
}

const FINISHED = ['Done', 'Cancelled']

// The Agent tool call as the start it becomes, for the one recognition: the same fields `agent.spawn` hands it, read from the call, `tool_use_id` included (the engine gives a call's
// every event, and the spawn it becomes, the one id). A fork is the call's `fork` type; a resume, a teammate and a workflow agent never come through an Agent tool call of the model's.
export function startOfCall(e: { tool_use_id?: unknown; agentId?: unknown; subagent_type?: unknown; prompt?: unknown; description?: unknown; run_in_background?: unknown }): AgentSpawnInput {
  const subagentType = typeof e.subagent_type === 'string' && e.subagent_type !== '' ? e.subagent_type : 'general-purpose'
  return {
    tool_use_id: typeof e.tool_use_id === 'string' ? e.tool_use_id : '',
    prompt: typeof e.prompt === 'string' ? e.prompt : '',
    description: typeof e.description === 'string' ? e.description : '',
    subagentType,
    background: e.run_in_background === true,
    fork: subagentType === 'fork',
    ...(typeof e.agentId === 'string' && e.agentId !== '' ? { parentAgentId: e.agentId } : {}),
  } as AgentSpawnInput
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

// Refusal (section 565 "Refusals" of the event-system plan): a build start names its model and its effort in its own call, since the card's type carries neither; stays code.
export const modelAndEffortReason = (card: string, missing: string[]) =>
  `This build start of ${card} is refused: it names no ${missing.join(' and no ')} in its own call. A build sub-agent runs as the card's own agent type, which carries no model and no effort, so pass both in the Agent call (the model and effort the card's build grade maps to) and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the role and policies could not be read, so the sub-agent would start without them; stays code.
export const instructionFailedReason = (card: string, failure: string) =>
  `This build start of ${card} is refused: its agent role and behavior policies could not be read (${failure}), and a build sub-agent never starts without them or with them left for it to fetch. Fix the cause and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the engine refused the card's type; stays code.
export const registerFailedReason = (card: string, failure: string) =>
  `This build start of ${card} is refused: its agent type could not be registered (${failure}), and a build sub-agent never starts without it. Start it again; if it keeps failing, tell the person.`
// Refusal (section 565 "Refusals" of the event-system plan): a build start reached its spawn with no type made for it (its call was not prepared); stays code.
export const notPreparedReason = (card: string) =>
  `This build start of ${card} is refused: no agent type was made for it when its Agent call began, so it would start without its role and behavior policies. Start it again with the Agent tool.`

// Refusal (section 565 "Refusals" of the event-system plan): the Agent call's own hook, which makes the card's type, threw or ran past its budget; the cause is named so the orchestrator
// does not start it again blind; stays code.
export const cardTypeCallFailedReason = (card: string, failure: string) =>
  `This build start of ${card} is refused: the check that makes its agent type failed (${failure}), so it is not started without its role and behavior policies. Start it again; if it keeps failing, tell the person.`

// Refusal (section 565 "Refusals" of the event-system plan): the hook that starts a build sub-agent as its card's type failed or ran past its budget; stays code.
export const cardTypeFailedReason = (card: string) =>
  `This build start of ${card} is refused: the check that starts it as the card's own agent type failed or ran past its budget, so it is not started without its role and behavior policies. Start it again; if it keeps failing, tell the person.`

export class CardTypes {
  // the type registered for each card, by card id
  private readonly types = new Map<string, Registered>()
  // the offers held open now, by the id of the Agent call that holds each (the engine gives the call's every event, and the spawn it becomes, that one id): the card type's full
  // name, from the build start's `tool.call` hook until its own spawn has answered or its call has ended. While any is open, every agent listing can name the type.
  private readonly holds = new Map<string, string>()

  // `agent.offer`: a card's type is offered only to a build start still before its spawn, and to a resume of an agent of it. Null for a type that is no card's.
  offered(agent: string, resuming: boolean): boolean | null {
    if (![...this.types.values()].some(t => t.agent === agent)) return null
    return resuming || [...this.holds.values()].includes(agent)
  }

  // `tool.call` of the Agent tool: a build start is checked, its card's type registered again, and the type offered until the spawn it becomes has started.
  async onAgentCall(env: CardTypeEnv, e: Record<string, unknown>, next: (e: any) => Promise<any>): Promise<any> {
    const start = startOfCall(e)
    const card = buildStartCardOf(start, await env.roleKey())
    if (card === null) return next(e)
    // the engine gives every tool call its id; a build start without one has nothing to key its hold by, so it throws here and the hook's `.catch` refuses it naming this cause
    if (start.tool_use_id === '') throw new Error('the Agent call carries no tool_use_id')
    const missing = [isText(e.model) ? null : 'model', isText(e.effort) ? null : 'effort'].filter((x): x is string => x !== null)
    if (missing.length > 0) return { deny: modelAndEffortReason(card, missing) }
    const made = await this.prepare(env, card)
    if ('deny' in made) return made
    this.holds.set(start.tool_use_id, made.agent)
    try {
      return await next(e)
    } finally {
      // already gone when its own spawn answered
      this.holds.delete(start.tool_use_id)
    }
  }

  // `tool.call` of the Agent tool, failed (threw, or ran past its budget): a build start is refused with the cause, never left to its spawn, which could only say that no type was made.
  async onAgentCallFailed(env: CardTypeEnv, e: Record<string, unknown>, failure: HookFailure, next: (e: any) => Promise<any>): Promise<any> {
    const card = buildStartCardOf(startOfCall(e), await env.roleKey())
    return card === null ? next(e) : { deny: cardTypeCallFailedReason(card, failureText(failure)) }
  }

  // `agent.spawn`: a build start runs as its card's type; any other start goes on unchanged. Once the start is answered, its call no longer holds the type offered.
  async onSpawn(env: CardTypeEnv, e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> {
    const card = buildStartCardOf(e, await env.roleKey())
    if (card === null) return next(e)
    const type = this.types.get(card)
    if (type === undefined || this.holds.get(e.tool_use_id) !== type.agent) return { deny: notPreparedReason(card) }
    try {
      return await next({ ...e, subagentType: type.agent })
    } finally {
      this.holds.delete(e.tool_use_id)
    }
  }

  // every type ends with the session. A type the engine fails to drop is gone with the session anyway, so a failed drop is no fault of the session's end.
  async endAll(): Promise<void> {
    const all = [...this.types.values()]
    this.types.clear()
    this.holds.clear()
    await Promise.allSettled(all.map(t => t.dispose()))
  }

  // reads the card's instruction, removes the types of finished cards and registers (replacing) the card's type
  private async prepare(env: CardTypeEnv, card: string): Promise<Registered | { deny: string }> {
    let instruction: string
    try {
      instruction = await env.instruction(card)
    } catch (err) {
      return { deny: instructionFailedReason(card, messageOf(err)) }
    }
    await this.removeFinished(env, card)
    try {
      const registered = await env.register(cardTypeSpec(card, env.baseText(), instruction))
      this.types.set(card, registered)
      return registered
    } catch (err) {
      return { deny: registerFailedReason(card, messageOf(err)) }
    }
  }

  private async removeFinished(env: CardTypeEnv, except: string): Promise<void> {
    for (const [card, type] of [...this.types.entries()]) {
      if (card === except) continue
      let status: string
      try {
        status = await env.statusOf(card)
      } catch (err) {
        env.warn(`The agent type of card ${card} was kept: its status could not be read (${messageOf(err)}).`)
        continue
      }
      if (!FINISHED.includes(status)) continue
      // a type the engine fails to drop stays registered and hidden, and is dropped again by the next registration: its failure is never this card's start
      try {
        await type.dispose()
      } catch (err) {
        env.warn(`The agent type of finished card ${card} was kept: the engine could not drop it (${messageOf(err)}).`)
        continue
      }
      this.types.delete(card)
    }
  }
}

// why a hook failed, as its `.catch` handler reads it on `next.error`
export type HookFailure = { readonly kind: 'throw' | 'timeout'; readonly message?: string }
const failureText = (failure: HookFailure): string => failure.message ?? (failure.kind === 'timeout' ? 'it ran past its budget' : 'it threw')

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

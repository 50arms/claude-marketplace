import type { AgentSpawnInput, AgentSpawnResult } from 'claude-code'

// A sub-agent holds its agent role and its card's behavior policies in its system prompt, where its own compaction cannot remove them and nothing has to fetch them.
// The orchestrator states what it wants in the Agent call's brief, a JSON object (DEC-4621 v5): `{"profile": "<agent profile>", "card": "<card id>", "system_message": "...", "message": "..."}`,
// the last two optional. The plugin reads the profile's instruction for the card from the dashboard, as the dashboard answers it to the orchestrator's own key (one text for every
// caller: the plugin only places it), registers one agent type for that profile and card in the engine's memory (no file on disk) whose system prompt is the plugin's base text, that
// instruction and `system_message`, and starts the sub-agent as that type with `message` as its first message. A brief that is no such object starts an ordinary sub-agent, untouched.
// The model and the effort come from the call, never from the type, which carries neither.
//
// Hidden yet startable. The engine works out which types a main-conversation Agent call may start when the call begins, by asking `agent.offer`, before any `agent.spawn` hook
// runs, and the model's list of types is asked on its own requests. So a type answers the offer only from the `tool.call` hook of the start's own Agent call until the spawn it
// becomes has started (or, for a call that never reaches its spawn, until the call ends): a type never offered cannot be the target of a rewrite, and a type always offered
// joins the orchestrator's list (measured on the desktop build). A foreground start's call lasts the sub-agent's whole run, which the offer does not.
//
// Its registration is made in that same `tool.call` hook, before the call goes on: every start reads the instruction again and replaces the type of its profile and card, so a
// profile and card never hold two types and each sub-agent is given the card's policies as they are at its start. Two starts of one type take turns from their registration to
// their spawn, since the type's prompt carries each start's own `system_message`. Each registration also removes the types of Done or Cancelled cards; every type ends with the
// session. The pure part is here; every `$` call is in the hooks module, which hands each call of this one its calls (`CardTypeEnv`).

export type Registered = { agent: string; dispose: () => Promise<void> }

export type CardTypeEnv = {
  // the agent profile instruction of the profile for the card, whole; throws with the reason when it cannot be read (an unknown profile or card is one)
  instruction: (profile: string, card: string) => Promise<string>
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

export type Brief = { profile: string; card: string; systemMessage?: string; message?: string }

const PROFILE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const CARD = /^[A-Z][A-Z0-9]*-[0-9]+$/
const BRIEF_KEYS = ['profile', 'card', 'system_message', 'message']

// What a brief is: a JSON object holding a `profile` key is a structured brief and is read whole or refused with its reason; text that is no such object (plain words, JSON with no
// `profile`) is an ordinary brief, null. A brief that is written as YAML cannot be told from plain words by what it says, so a `profile:` first line is refused, never started bare.
export function briefOf(prompt: unknown): { brief: Brief } | { refuse: string } | null {
  if (typeof prompt !== 'string') return null
  const text = prompt.trim()
  if (/^profile\s*:/.test(text)) return { refuse: 'the brief is written as YAML, and the plugin reads a JSON object' }
  if (!text.startsWith('{')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return /"profile"\s*:/.test(text) ? { refuse: `the brief is not valid JSON (${messageOf(err)})` } : null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || !('profile' in parsed)) return null
  const o = parsed as Record<string, unknown>
  const unknown = Object.keys(o).filter(k => !BRIEF_KEYS.includes(k))
  if (unknown.length > 0) return { refuse: `the brief has no field ${unknown.map(k => `"${k}"`).join(', ')}: its fields are ${BRIEF_KEYS.join(', ')}` }
  if (typeof o.profile !== 'string' || !PROFILE.test(o.profile)) return { refuse: '"profile" is not the name of an agent profile' }
  if (typeof o.card !== 'string' || !CARD.test(o.card)) return { refuse: '"card" is not a card id (for example CP-200)' }
  for (const key of ['system_message', 'message']) if (o[key] !== undefined && typeof o[key] !== 'string') return { refuse: `"${key}" is not text` }
  return { brief: { profile: o.profile, card: o.card, systemMessage: o.system_message as string | undefined, message: o.message as string | undefined } }
}

// The short name of a type: the plugin names it `<plugin>:<profile>-<card id>`. Lowercase, so it holds only the letters, digits and `-` a type name takes.
export const cardTypeName = (profile: string, card: string): string => `${profile}-${card.toLowerCase()}`

export function cardTypeSpec(brief: Brief, base: string, instruction: string): CardTypeSpec {
  const parts = [base, instruction, ...(brief.systemMessage === undefined || brief.systemMessage.trim() === '' ? [] : [brief.systemMessage])]
  return { name: cardTypeName(brief.profile, brief.card), description: `A ${brief.profile} sub-agent of card ${brief.card}, started by the plugin for its orchestrator.`, prompt: parts.join('\n\n') }
}

// The first message of a sub-agent whose brief carries no `message`: the Agent call needs one, and everything the sub-agent has to do is in its system prompt.
export const START_MESSAGE = 'Your role, your card and your task are in your system prompt. Begin.'

const FINISHED = ['Done', 'Cancelled']

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

const what = (b: Brief) => `${b.profile} start of ${b.card}`

// Refusal (section 565 "Refusals" of the event-system plan): a structured brief that cannot be read, so the sub-agent is never started on a guess; stays code.
export const briefRefusedReason = (why: string) =>
  `This sub-agent start is refused: ${why}. Write the brief as one JSON object, {"profile": "<agent profile>", "card": "<card id>", "system_message": "<kept in its system prompt, optional>", "message": "<its first message, optional>"}, or as plain text for an ordinary sub-agent, and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): a start names its model and its effort in its own call, since the type carries neither; stays code.
export const modelAndEffortReason = (brief: Brief, missing: string[]) =>
  `This ${what(brief)} is refused: it names no ${missing.join(' and no ')} in its own call. A sub-agent of a brief's profile runs as that profile and card's own agent type, which carries no model and no effort, so pass both in the Agent call and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the role and policies could not be read (an unknown profile or card among the causes), so the sub-agent would start without them; stays code.
export const instructionFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: its agent role and behavior policies could not be read (${failure}), and a sub-agent never starts without them or with them left for it to fetch. Fix the profile or the card in the brief, or the cause named, and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the engine refused the type; stays code.
export const registerFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: its agent type could not be registered (${failure}), and a sub-agent never starts without it. Start it again; if it keeps failing, tell the person.`
// Refusal (section 565 "Refusals" of the event-system plan): a structured brief reached its spawn with no type made for it (its call was not prepared); stays code.
export const notPreparedReason = () =>
  `This sub-agent start is refused: its brief names an agent profile and a card, but no agent type was made for it when its Agent call began, so it would start without its role and behavior policies. Start it again with the Agent tool.`
// Refusal (section 565 "Refusals" of the event-system plan): the Agent call's own hook, which makes the type, threw or ran past its budget; the cause is named so the orchestrator
// does not start it again blind; stays code.
export const typeCallFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: the check that makes its agent type failed (${failure}), so it is not started without its role and behavior policies. Start it again; if it keeps failing, tell the person.`
// Refusal (section 565 "Refusals" of the event-system plan): the hook that starts a sub-agent as its type failed or ran past its budget; stays code.
export const typeFailedReason = (brief: Brief) =>
  `This ${what(brief)} is refused: the check that starts it as its own agent type failed or ran past its budget, so it is not started without its role and behavior policies. Start it again; if it keeps failing, tell the person.`

type Hold = { agent: string; message: string; release: () => void }

export class CardTypes {
  // the type registered for each profile and card, by its short name
  private readonly types = new Map<string, Registered & { card: string }>()
  // the offers held open now, by the id of the Agent call that holds each (the engine gives the call's every event, and the spawn it becomes, that one id): the type's full name and
  // the sub-agent's first message, from the start's `tool.call` hook until its own spawn has answered or its call has ended. While any is open, every agent listing can name the type.
  private readonly holds = new Map<string, Hold>()
  // the turn of each type's starts: the end of the last start that took it
  private readonly turns = new Map<string, Promise<void>>()

  // `agent.offer`: a type is offered only to a start still before its spawn, and to a resume of an agent of it. Null for a type that is no one's.
  offered(agent: string, resuming: boolean): boolean | null {
    if (![...this.types.values()].some(t => t.agent === agent)) return null
    return resuming || [...this.holds.values()].some(h => h.agent === agent)
  }

  // `tool.call` of the Agent tool: a structured brief is read, its type registered again, and the type offered until the spawn the call becomes has started. Any other call goes on.
  async onAgentCall(env: CardTypeEnv, e: Record<string, unknown>, next: (e: any) => Promise<any>): Promise<any> {
    if (e.subagent_type === 'fork') return next(e)
    const read = briefOf(e.prompt)
    if (read === null) return next(e)
    if ('refuse' in read) return { deny: briefRefusedReason(read.refuse) }
    const { brief } = read
    // the engine gives every tool call its id; a start without one has nothing to key its hold by, so it throws here and the hook's `.catch` refuses it naming this cause
    if (typeof e.tool_use_id !== 'string' || e.tool_use_id === '') throw new Error('the Agent call carries no tool_use_id')
    const missing = [isText(e.model) ? null : 'model', isText(e.effort) ? null : 'effort'].filter((x): x is string => x !== null)
    if (missing.length > 0) return { deny: modelAndEffortReason(brief, missing) }
    const release = await this.takeTurn(cardTypeName(brief.profile, brief.card))
    const id = e.tool_use_id
    try {
      const made = await this.prepare(env, brief)
      if ('deny' in made) return made
      this.holds.set(id, { agent: made.agent, message: isText(brief.message) ? brief.message : START_MESSAGE, release })
      return await next(e)
    } finally {
      // already gone when its own spawn answered
      this.holds.delete(id)
      release()
    }
  }

  // `tool.call` of the Agent tool, failed (threw, or ran past its budget): a structured brief is refused with the cause, never left to its spawn, which could only say that no type was made.
  async onAgentCallFailed(e: Record<string, unknown>, failure: HookFailure, next: (e: any) => Promise<any>): Promise<any> {
    const read = e.subagent_type === 'fork' ? null : briefOf(e.prompt)
    if (read === null) return next(e)
    return { deny: 'refuse' in read ? briefRefusedReason(read.refuse) : typeCallFailedReason(read.brief, failureText(failure)) }
  }

  // `agent.spawn`: a start whose call made a type runs as that type with its brief's message; any other start goes on unchanged. Once the start is answered, its call no longer holds the type offered.
  async onSpawn(e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> {
    const hold = this.holds.get(e.tool_use_id)
    if (hold === undefined) return briefOf(e.prompt) === null ? next(e) : { deny: notPreparedReason() }
    try {
      return await next({ ...e, subagentType: hold.agent, prompt: hold.message })
    } finally {
      this.holds.delete(e.tool_use_id)
      hold.release()
    }
  }

  // `agent.spawn`, failed: a structured brief is refused, never started as the worker type.
  onSpawnFailed(e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> | AgentSpawnResult {
    const read = briefOf(e.prompt)
    if (read === null) return next(e)
    return { deny: 'refuse' in read ? briefRefusedReason(read.refuse) : typeFailedReason(read.brief) }
  }

  // every type ends with the session. A type the engine fails to drop is gone with the session anyway, so a failed drop is no fault of the session's end.
  async endAll(): Promise<void> {
    const all = [...this.types.values()]
    this.types.clear()
    this.holds.clear()
    await Promise.allSettled(all.map(t => t.dispose()))
  }

  // waits for the type's earlier starts to have spawned or ended; the release it answers is safe to call again
  private async takeTurn(name: string): Promise<() => void> {
    const before = this.turns.get(name) ?? Promise.resolve()
    let done!: () => void
    this.turns.set(name, new Promise<void>(r => (done = r)).then(() => undefined))
    await before
    return done
  }

  // reads the instruction, removes the types of finished cards and registers (replacing) the brief's type
  private async prepare(env: CardTypeEnv, brief: Brief): Promise<Registered | { deny: string }> {
    let instruction: string
    try {
      instruction = await env.instruction(brief.profile, brief.card)
    } catch (err) {
      return { deny: instructionFailedReason(brief, messageOf(err)) }
    }
    await this.removeFinished(env, brief.card)
    try {
      const spec = cardTypeSpec(brief, env.baseText(), instruction)
      const registered = await env.register(spec)
      this.types.set(spec.name, { ...registered, card: brief.card })
      return registered
    } catch (err) {
      return { deny: registerFailedReason(brief, messageOf(err)) }
    }
  }

  private async removeFinished(env: CardTypeEnv, except: string): Promise<void> {
    const status = new Map<string, boolean>()
    for (const [name, type] of [...this.types.entries()]) {
      if (type.card === except) continue
      let finished = status.get(type.card)
      if (finished === undefined) {
        try {
          finished = FINISHED.includes(await env.statusOf(type.card))
        } catch (err) {
          env.warn(`The agent type of card ${type.card} was kept: its status could not be read (${messageOf(err)}).`)
          continue
        }
        status.set(type.card, finished)
      }
      if (!finished) continue
      // a type the engine fails to drop stays registered and hidden, and is dropped again by the next registration: its failure is never this start's
      try {
        await type.dispose()
      } catch (err) {
        env.warn(`The agent type of finished card ${type.card} was kept: the engine could not drop it (${messageOf(err)}).`)
        continue
      }
      this.types.delete(name)
    }
  }
}

// why a hook failed, as its `.catch` handler reads it on `next.error`
export type HookFailure = { readonly kind: 'throw' | 'timeout'; readonly message?: string }
const failureText = (failure: HookFailure): string => failure.message ?? (failure.kind === 'timeout' ? 'it ran past its budget' : 'it threw')

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

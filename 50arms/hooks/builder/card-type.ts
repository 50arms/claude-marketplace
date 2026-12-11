import type { AgentSpawnInput, AgentSpawnResult, BuiltinToolResults } from 'claude-code'

// A sub-agent holds its agent role and its card's behavior policies in its system prompt, where its own compaction cannot remove them and nothing has to fetch them.
// The orchestrator states what it wants in the Agent call's brief, a JSON object: `{"profile": "<agent profile>", "card": "<card id>", "gate": "...", "system_message": "...",
// "message": "..."}`, the last three optional (`gate` names the quality gate of a gate reviewer's start, which the profile's instruction route needs). The plugin reads the profile's
// instruction for the card (and gate) from the dashboard, as the dashboard answers it to the orchestrator's own key (one text for every caller: the plugin only places it), registers
// one agent type for that start in the engine's memory (no file on disk) whose system prompt is the plugin's base text, that instruction and `system_message`, and whose effort is the
// call's, and starts the sub-agent as that type with `message` as its first message. A brief that is no such object starts an ordinary sub-agent, untouched.
//
// The Agent call's own hook starts the sub-agent itself. The engine fixes the list of types an Agent call may start before that call's hook runs, and a type registered inside the hook is
// never in it, so a start left to the engine is denied as naming no agent it can dispatch (a type registered in an earlier turn is in the list). The plugin's own start of a type is checked against
// no list, so the hook registers the type, starts the sub-agent with it and answers the model's call itself, with a result of the Agent tool's own shape (the engine refuses any other).
// Two things the engine does not do for such a start, and the hook does: it gives the orchestrator no task for it, so a background start's final text is delivered by the plugin
// when the sub-agent ends (kept in `$.state` from the start until it is delivered, `OwnStartReports`), and a call whose sub-agent runs in the foreground (background tasks off) is answered
// with the final text when it ends. The Agent call's `name` is carried to the start; its `isolation` cannot be (a start of the plugin takes none), so a call that names one is refused.
//
// Hidden from the model, resumable. The registered type never joins the orchestrator's list: `agent.offer` answers false for it, but for the resume of an agent of it (a SendMessage),
// which the engine does give a task of its own.
//
// A type is one start's own (its prompt carries that start's `system_message`, and the engine resumes a finished sub-agent under its type): each start reads the instruction again and
// registers a type of its own, so each sub-agent is given the card's policies as they are at its start, and a later start of the same profile and card never changes the system prompt
// an earlier sub-agent runs, or is resumed, under. Each registration also removes the types of Done or Cancelled cards; every type ends with the session. The pure part is here; every
// `$` call is in the hooks module, which hands each call of this one its calls (`CardTypeEnv`).

export type Registered = { agent: string; dispose: () => Promise<void> }

export type CardTypeEnv = {
  // the agent profile instruction of the profile for the card (and the gate a gate reviewer's names), whole; throws with the reason when it cannot be read (an unknown profile, card or
  // gate is one)
  instruction: (profile: string, card: string, gate: string | undefined) => Promise<string>
  // the plugin's base text that opens the type's system prompt
  baseText: () => string
  // registers the agent type; throws with the engine's reason
  register: (spec: CardTypeSpec) => Promise<Registered>
  // the card's derived status; throws when it cannot be read
  statusOf: (card: string) => Promise<string>
  // a fault that refuses nothing (a type of a finished card that could not be checked stays until the session ends)
  warn: (text: string) => void
  // the plugin's own start of a sub-agent (`$.agent.spawn`): it raises the `agent.spawn` hooks, then answers once the sub-agent has started, or with the refusal. Throws with the engine's reason.
  start: (input: StartInput) => Promise<Started>
  // whether the engine runs a sub-agent in the background (background tasks on): what an ordinary start of this session does
  isBackground: () => Promise<boolean>
  // waits for a report without spending the calling hook's own budget
  wait: <T>(run: Promise<T>) => Promise<T>
  now: () => Promise<number>
}

export type StartInput = { subagentType: string; prompt: string; description: string; model: string; parentAgentId?: string; name?: string }
// the start's answer: nothing, or the refusal. The new sub-agent's id is read where the spawn hooks see the engine's answer (`CardTypes.onSpawn`), the one place it is known.
export type Started = { deny?: string }

// what a sub-agent's report is: how its run ended and its final text
export type Report = { agentId: string; subagentType: string; status: 'completed' | 'failed' | 'stopped'; text: string }

export type CardTypeSpec = { name: string; description: string; prompt: string; effort: string }

export type Brief = { profile: string; card: string; gate?: string; systemMessage?: string; message?: string }

// a profile's or a gate's name
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const CARD = /^[A-Z][A-Z0-9]*-[0-9]+$/
const BRIEF_KEYS = ['profile', 'card', 'gate', 'system_message', 'message']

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
  if (typeof o.profile !== 'string' || !NAME.test(o.profile)) return { refuse: '"profile" is not the name of an agent profile' }
  if (typeof o.card !== 'string' || !CARD.test(o.card)) return { refuse: '"card" is not a card id (for example ABC-12)' }
  if (o.gate !== undefined && (typeof o.gate !== 'string' || !NAME.test(o.gate))) return { refuse: '"gate" is not the name of a quality gate (for example code-architecture)' }
  for (const key of ['system_message', 'message']) if (o[key] !== undefined && typeof o[key] !== 'string') return { refuse: `"${key}" is not text` }
  return { brief: { profile: o.profile, card: o.card, gate: o.gate as string | undefined, systemMessage: o.system_message as string | undefined, message: o.message as string | undefined } }
}

// The short name of a start's type: the plugin names it `<plugin>:<profile>-<card id>[-<gate>]-<start>`, `start` the start's own mark (`<load>-<n>`: the tag of this load of the plugin
// and the start's number in it), so no two starts share one, across a reload too. Lowercase, so it holds only the letters, digits and `-` a type name takes.
export const cardTypeName = (brief: Brief, start: string): string => [brief.profile, brief.card.toLowerCase(), ...(brief.gate === undefined ? [] : [brief.gate]), start].join('-')

export function cardTypeSpec(brief: Brief, start: string, base: string, instruction: string, effort: string): CardTypeSpec {
  const parts = [base, instruction, ...(brief.systemMessage === undefined || brief.systemMessage.trim() === '' ? [] : [brief.systemMessage])]
  const gate = brief.gate === undefined ? '' : ` for its ${brief.gate} gate`
  return { name: cardTypeName(brief, start), description: `A ${brief.profile} sub-agent of card ${brief.card}${gate}, started by the plugin for its orchestrator.`, prompt: parts.join('\n\n'), effort }
}

// The first message of a sub-agent whose brief carries no `message`: the Agent call needs one, and everything the sub-agent has to do is in its system prompt.
export const START_MESSAGE = 'Your role, your card and your task are in your system prompt. Begin.'

const FINISHED = ['Done', 'Cancelled']

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

const what = (b: Brief) => `${b.profile} start of ${b.card}${b.gate === undefined ? '' : ` (${b.gate})`}`

// Refusal (section 565 "Refusals" of the event-system plan): a structured brief that cannot be read, so the sub-agent is never started on a guess; stays code.
export const briefRefusedReason = (why: string) =>
  `This sub-agent start is refused: ${why}. Write the brief as one JSON object, {"profile": "<agent profile>", "card": "<card id>", "gate": "<a gate reviewer's quality gate, optional>", "system_message": "<kept in its system prompt, optional>", "message": "<its first message, optional>"}, or as plain text for an ordinary sub-agent, and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): a start names its model and its effort in its own call, since its own agent type takes them from the call; stays code.
export const modelAndEffortReason = (brief: Brief, missing: string[]) =>
  `This ${what(brief)} is refused: it names no ${missing.join(' and no ')} in its own call. A sub-agent of a brief's profile runs as its start's own agent type, which takes its model and effort from the call, so pass both in the Agent call and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the role and policies could not be read (an unknown profile or card among the causes), so the sub-agent would start without them; stays code.
export const instructionFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: its agent role and behavior policies could not be read (${failure}), and a sub-agent never starts without them or with them left for it to fetch. Fix the profile, the card or the gate in the brief, or the cause named, and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the engine refused the type; stays code.
export const registerFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: its agent type could not be registered (${failure}), and a sub-agent never starts without it. Start it again; if it keeps failing, tell the person.`
// Refusal (section 565 "Refusals" of the event-system plan): the Agent call's own hook, which makes the type, threw or ran past its budget; the cause is named so the orchestrator
// does not start it again blind; stays code.
export const typeCallFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: the check that makes its agent type failed (${failure}), so it is not started without its role and behavior policies. Start it again; if it keeps failing, tell the person.`
// Refusal (section 565 "Refusals" of the event-system plan): the hook that starts a sub-agent as its type failed or ran past its budget; stays code.
export const typeFailedReason = (brief: Brief) =>
  `This ${what(brief)} is refused: the check that starts it as its own agent type failed or ran past its budget, so it is not started without its role and behavior policies. Start it again; if it keeps failing, tell the person.`


// Refusal (section 565 "Refusals" of the event-system plan): the call names an isolation, which the plugin's own start cannot give (its spawn input has none), so the sub-agent is never started without it; stays code.
export const isolationRefusedReason = (brief: Brief, isolation: string) =>
  `This ${what(brief)} is refused: it names isolation "${isolation}", which a sub-agent started from a brief cannot take. Start it again without "isolation" (a card's work has its own worktree), or as an ordinary sub-agent with plain text as its brief.`

// Refusal (section 565 "Refusals" of the event-system plan): the engine could not start the sub-agent as its type; the cause is named; stays code.
export const startFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: its sub-agent could not be started as its own agent type (${failure}). Start it again; if it keeps failing, tell the person.`
// Refusal (section 565 "Refusals" of the event-system plan): a foreground start whose sub-agent did not end well; stays code.
export const subAgentFailedReason = (agentId: string, status: Report['status'], text: string) =>
  `The sub-agent ${agentId} ${status === 'stopped' ? 'was stopped' : 'failed'}${text.trim() === '' ? '.' : `; what it had written: ${text}`}`

// What the plugin tells the loop that started a background sub-agent when it ends (the engine gives such a start no task, so it tells nothing): the report as the sub-agent wrote it, under a line naming it.
export const reportNotice = (description: string, agentId: string, status: Report['status'], text: string) =>
  `[50 Arms sub-agent report] "${description}" (agent ${agentId}) ${status === 'completed' ? 'finished' : status === 'stopped' ? 'was stopped' : 'failed'}.${text.trim() === '' ? '' : `\n\n${text}`}`

// What the model reads for a background start, in the Agent tool's own output shape (the engine refuses any other). The plugin's start has no output file to read.
export type AgentToolResult = BuiltinToolResults['Agent']
export const launchedAnswer = (agentId: string, description: string, prompt: string): Extract<AgentToolResult, { status: 'async_launched' }> => ({ status: 'async_launched', isAsync: true, agentId, description, prompt, outputFile: '', canReadOutputFile: false })

// What the model reads for a foreground start, in the Agent tool's own output shape: the sub-agent's final text. The counts the plugin cannot see (tool uses, tokens) are 0.
export const completedAnswer = (agentId: string, text: string, prompt: string, durationMs: number): Extract<AgentToolResult, { status: 'completed' }> => ({
  status: 'completed',
  agentId,
  content: [{ type: 'text', text }],
  totalToolUseCount: 0,
  totalDurationMs: durationMs,
  totalTokens: 0,
  usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: null, cache_read_input_tokens: null, server_tool_use: null, service_tier: null, cache_creation: null },
  prompt,
})

// What the plugin owes the loop that made a start of its own, kept in `$.state` (`ownStartReports`) so a reload of the plugin loses none of it: written when the engine starts the sub-agent, given its notice
// when the sub-agent's first report arrives, and removed only by the one step that delivers it (or finds its caller gone), never by anything else.
// `to`: the sub-agent that made the call (null: the main conversation). `deliver`: false for a start whose call is answered with the report (the foreground), so nothing is told.
export type OwnStartReport = { to: string | null; description: string; deliver: boolean; notice: string | null }
export type OwnStartReports = Record<string, OwnStartReport>

// the record after the engine started a sub-agent of the plugin's own start. Every entry is owed something until its report is told, so none is ever evicted: the engine reports a run that ends or is stopped, which ends the entry.
export function ownStartRecorded(cur: OwnStartReports, agentId: string, entry: Omit<OwnStartReport, 'notice'>): OwnStartReports {
  // a sub-agent that ended at once can have reported before this: its entry, notice and all, is left as it is
  return cur[agentId] !== undefined ? cur : { ...cur, [agentId]: { ...entry, notice: null } }
}

// the record after a refused delivery: the notice is owed again, after the ones now owed (a record keeps no place for what left it)
export function ownReportPutBack(cur: OwnStartReports, agentId: string, entry: OwnStartReport): OwnStartReports {
  return { ...cur, [agentId]: entry }
}

// What the main conversation is told of a report whose caller, a sub-agent, has ended: a message to that sub-agent would resume it, so the report comes whole to the conversation that can read it.
export const endedCallerNotice = (caller: string, notice: string) => `The sub-agent ${caller} that started this one has ended, so its report comes to you.\n\n${notice}`

// the record after a sub-agent's report: the first report of a start the record holds is its finish (`first`); a start that is told gets its notice (`owed`), any other is no longer owed anything. A later report (a resume's) changes nothing.
export function ownReportReceived(cur: OwnStartReports, r: Report): { next: OwnStartReports; first: boolean } {
  const entry = cur[r.agentId]
  if (entry === undefined || entry.notice !== null) return { next: cur, first: false }
  if (!entry.deliver) {
    const { [r.agentId]: _answered, ...rest } = cur
    return { next: rest, first: true }
  }
  return { next: { ...cur, [r.agentId]: { ...entry, notice: reportNotice(entry.description, r.agentId, r.status, r.text) } }, first: true }
}

// the record after a notice was delivered (or its caller was found gone): the one place an owed notice is removed
export function ownReportSettled(cur: OwnStartReports, agentId: string): OwnStartReports {
  const { [agentId]: _settled, ...rest } = cur
  return rest
}

// the notices owed now, oldest first
export type OwedReport = { agentId: string; entry: OwnStartReport; notice: string }
export const ownReportsOwed = (cur: OwnStartReports): OwedReport[] => Object.entries(cur).flatMap(([agentId, entry]) => (entry.notice === null ? [] : [{ agentId, entry, notice: entry.notice }]))

// one start's own record in memory: what its spawn and its foreground answer need. A reload of the plugin drops it with the hook that waits on it; whether the engine then ends that waiting call is not measured, and what the plugin owes is in `$.state`.
type Start = { brief: Brief; message: string; effort: string; description: string; parent: string | null; background: boolean; agentId: string | null; reported: boolean; ended: (r: Report) => void; end: Promise<Report> }

export class CardTypes {
  // the type registered for each start, by its short name
  private readonly types = new Map<string, Registered & { card: string }>()
  // the starts the plugin made itself, by the type's full name (one start's own type)
  private readonly starts = new Map<string, Start>()
  // the number of this load's last start, which names its type with the load's tag
  private startCount = 0

  // `load`: a tag no other load of the plugin in the session has (lowercase letters and digits). A reload numbers its starts from 1 again, and the engine's resume of a sub-agent
  // started before it asks for that sub-agent's type by name: the tag keeps a new start's type from taking that name, so the resume never runs under another start's prompt.
  constructor(private readonly load: string) {}

  // `agent.offer`: the model is never offered a registered type; a resume of an agent of it is (the engine gives that resume a task of its own). Null for a type that is no one's.
  offered(agent: string, resuming: boolean): boolean | null {
    return [...this.types.values()].some(t => t.agent === agent) ? resuming : null
  }

  // the effort the Agent call of a structured brief names, by its start's type (the spawn hook's input carries no effort, so the usage-pacing guard reads it here); null for any other type
  effortOf(subagentType: string): string | null {
    return this.starts.get(subagentType)?.effort ?? null
  }

  // `tool.call` of the Agent tool: a structured brief is read, its start's own type registered, the sub-agent started by the plugin and the model's call answered here. Any other call goes on.
  async onAgentCall(env: CardTypeEnv, e: Record<string, unknown>, next: (e: any) => Promise<any>): Promise<any> {
    const read = e.subagent_type === 'fork' ? null : briefOf(e.prompt)
    if (read === null) return next(e)
    if ('refuse' in read) return { deny: briefRefusedReason(read.refuse) }
    const { brief } = read
    const missing = [isText(e.model) ? null : 'model', isText(e.effort) ? null : 'effort'].filter((x): x is string => x !== null)
    if (missing.length > 0) return { deny: modelAndEffortReason(brief, missing) }
    if (e.isolation !== undefined) return { deny: isolationRefusedReason(brief, String(e.isolation)) }
    const effort = e.effort as string
    const made = await this.prepare(env, brief, effort)
    if ('deny' in made) return made
    const type = made.agent
    const description = typeof e.description === 'string' ? e.description : ''
    const parent = isText(e.agentId) ? e.agentId : undefined
    let ended!: (r: Report) => void
    const end = new Promise<Report>(resolve => (ended = resolve))
    const start: Start = { brief, message: isText(brief.message) ? brief.message : START_MESSAGE, effort, description, parent: parent ?? null, background: await env.isBackground(), agentId: null, reported: false, ended, end }
    this.starts.set(type, start)
    const began = await env.now()
    let started: Started
    try {
      started = await env.start({ subagentType: type, prompt: e.prompt as string, description, model: e.model as string, ...(parent === undefined ? {} : { parentAgentId: parent }), ...(isText(e.name) ? { name: e.name } : {}) })
    } catch (err) {
      this.starts.delete(type)
      return { deny: startFailedReason(brief, messageOf(err)) }
    }
    if (started.deny !== undefined) {
      this.starts.delete(type)
      return { deny: started.deny }
    }
    const agentId = start.agentId
    if (agentId === null) {
      this.starts.delete(type)
      return { deny: startFailedReason(brief, 'the engine answered no agent id') }
    }
    if (start.background) return { result: launchedAnswer(agentId, description, e.prompt as string) }
    const report = await env.wait(end)
    if (report.status !== 'completed') return { deny: subAgentFailedReason(agentId, report.status, report.text) }
    return { result: completedAnswer(agentId, report.text, e.prompt as string, (await env.now()) - began) }
  }

  // `tool.call` of the Agent tool, failed (threw, or ran past its budget): a structured brief is refused with the cause, never left to the engine, which could only deny its type.
  onAgentCallFailed(e: Record<string, unknown>, failure: HookFailure, next: (e: any) => Promise<any>): Promise<any> | any {
    const read = e.subagent_type === 'fork' ? null : briefOf(e.prompt)
    if (read === null) return next(e)
    return { deny: 'refuse' in read ? briefRefusedReason(read.refuse) : typeCallFailedReason(read.brief, failureText(failure)) }
  }

  // `agent.spawn`: the plugin's own start of a type runs with its brief's message as its first message (its spawn carries the brief itself, which the usage-pacing guard and the brief records
  // read); any other start, a resume included, goes on unchanged.
  async onSpawn(e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> {
    const start = e.fork || e.resume !== undefined ? undefined : this.starts.get(e.subagentType)
    const started = await next(start === undefined ? e : { ...e, prompt: start.message })
    if (start !== undefined && started.deny === undefined && isText(started.agentId)) start.agentId = started.agentId
    return started
  }

  // `agent.spawn`, failed: the plugin's own start is refused, never started on the brief as its first message.
  onSpawnFailed(e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> | AgentSpawnResult {
    const start = e.fork || e.resume !== undefined ? undefined : this.starts.get(e.subagentType)
    return start === undefined ? next(e) : { deny: typeFailedReason(start.brief) }
  }

  // `agent.spawn`, answered: whether the sub-agent just started is a start of the plugin's own, and whether its report is told by the plugin (a background start) or is the answer of its call (a foreground one); null for any other start
  // A start that has already reported owes nothing more from its spawn: its report wrote (and may have settled) the owed record, so a record written now would turn a resume's report into a first one.
  ownStart(e: AgentSpawnInput): Omit<OwnStartReport, 'notice'> | null {
    const start = e.fork || e.resume !== undefined ? undefined : this.starts.get(e.subagentType)
    return start === undefined || start.reported ? null : { to: start.parent, description: start.description, deliver: start.background }
  }

  // `agent.report`: the report of a start the plugin made answers the call of a foreground start, which waits for it. A background start's is told by the plugin from `$.state`. A report is matched by its type alone, which belongs to one start,
  // so one that comes before the spawn's answer is kept. The first report of a start returns its record, so a report that arrives before the spawn hook has written the owed record (a sub-agent that ends at once) writes it from here; a later report (a resume's) returns none.
  onReport(r: Report): Omit<OwnStartReport, 'notice'> | null {
    const start = this.starts.get(r.subagentType)
    if (start === undefined) return null
    if (!start.background) start.ended(r)
    if (start.reported) return null
    start.reported = true
    return { to: start.parent, description: start.description, deliver: start.background }
  }

  // every type ends with the session. A type the engine fails to drop is gone with the session anyway, so a failed drop is no fault of the session's end.
  async endAll(): Promise<void> {
    const all = [...this.types.values()]
    this.types.clear()
    this.starts.clear()
    await Promise.allSettled(all.map(t => t.dispose()))
  }

  // reads the instruction, removes the types of finished cards and registers the start's own type
  private async prepare(env: CardTypeEnv, brief: Brief, effort: string): Promise<Registered | { deny: string }> {
    let instruction: string
    try {
      instruction = await env.instruction(brief.profile, brief.card, brief.gate)
    } catch (err) {
      return { deny: instructionFailedReason(brief, messageOf(err)) }
    }
    await this.removeFinished(env, brief.card)
    try {
      this.startCount += 1
      const spec = cardTypeSpec(brief, `${this.load}-${this.startCount}`, env.baseText(), instruction, effort)
      const registered = await env.register(spec)
      this.types.set(spec.name, { ...registered, card: brief.card })
      return registered
    } catch (err) {
      return { deny: registerFailedReason(brief, messageOf(err)) }
    }
  }

  private async removeFinished(env: CardTypeEnv, except: string): Promise<void> {
    const cards = [...new Set([...this.types.values()].map(t => t.card))].filter(c => c !== except)
    const finished = new Set<string>()
    await Promise.all(cards.map(async card => {
      try {
        if (FINISHED.includes(await env.statusOf(card))) finished.add(card)
      } catch (err) {
        env.warn(`The agent type of card ${card} was kept: its status could not be read (${messageOf(err)}).`)
      }
    }))
    for (const [name, type] of [...this.types.entries()]) {
      if (!finished.has(type.card)) continue
      // a type the engine fails to drop stays registered and hidden, and is dropped again by the next registration: its failure is never this start's
      try {
        await type.dispose()
      } catch (err) {
        env.warn(`The agent type of finished card ${type.card} was kept: the engine could not drop it (${messageOf(err)}).`)
        continue
      }
      this.types.delete(name)
      this.starts.delete(type.agent)
    }
  }
}

// why a hook failed, as its `.catch` handler reads it on `next.error`
export type HookFailure = { readonly kind: 'throw' | 'timeout'; readonly message?: string }
const failureText = (failure: HookFailure): string => failure.message ?? (failure.kind === 'timeout' ? 'it ran past its budget' : 'it threw')

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

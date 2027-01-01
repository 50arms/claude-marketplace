import type { AgentSpawnInput, AgentSpawnResult, BuiltinToolResults } from 'claude-code'

import { startNameOf } from '../context/conversation'
import { CARD_ID } from '../plan/card-ref'
import { serverToolName } from '../plan/config'
import { BROWSER_SERVER } from '../relay/browser'

// A sub-agent holds its agent role and its job's behavior policies in its system prompt, where its own compaction cannot remove them and nothing has to fetch them.
// The orchestrator states what it wants in the Agent call's brief, a JSON object: `{"profile": "<agent profile>", <one target>, "gate": "...", "system_message": "...", "message": "..."}`,
// the last three optional. The target is exactly one of `"card": "<card id>"`, `"plan": "PLAN-<n>"`, `"behavior_policy": "BP-<n>" | "BPC-<n>"`, `"behavior_group": "BPG-<n>" | "BPGC-<n>"`
// and `"behavior_library": true`; `gate` names the quality gate of a gate reviewer's start, which the profile's instruction route needs, and is given only with a card. The plugin reads the
// profile's instruction for the target (and gate) from the dashboard, as the dashboard answers it to the orchestrator's own key (one text for every caller: the plugin only places it), with
// the tools the role may use, registers one agent type for that start in the engine's memory (no file on disk) whose system prompt is the plugin's base text, that instruction and
// `system_message`, whose tools are the role's and whose effort is the call's, and starts the sub-agent as that type with `message` as its first message. A brief that is no such object
// starts an ordinary sub-agent untouched when the call names its model and its effort (in a session signed in to 50 Arms an ordinary call naming fewer is refused, a fork excepted), but for the retired plain-text brief (`<profile> <target> [<gate>]` on its first line), which is refused with the JSON form to write.
// Only the main conversation starts a sub-agent from such a brief: the engine refuses the plugin's own start made for a sub-agent, as naming a type it does not have, so a sub-agent's call is refused here before anything is read or registered.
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
// registers a type of its own, so each sub-agent is given the policies as they are at its start, and a later start of the same profile and target never changes the system prompt
// an earlier sub-agent runs, or is resumed, under. Each registration also removes the types of Done or Cancelled cards (a type of any other target stays); every type ends with the
// session.
//
// The instruction is read under the start's own start name (`startNameOf`), never the main conversation's: a gate reviewer's read claims its gate, and the sub-agent has no id yet. Each name read under ends
// once: tied to the sub-agent's id when it has started, else given up, so the gate it claimed can be claimed again (`endStartName`).
//
// The pure part is here; every `$` call is in the hooks module, which hands each call of this one its calls (`CardTypeEnv`).

export type Registered = { agent: string; dispose: () => Promise<void> }

// What the instruction route answers of a profile, as it came but for the text, which is whole.
export type InstructionRead = { instruction: string; tools: unknown; hints: unknown }

export type CardTypeEnv = {
  // the agent profile instruction of the profile for the instruction query (`instructionQuery`: the target, and the gate a gate reviewer's names), whole, and the answer's `tools` and
  // `hints` as they came (`toolsOf` reads the tools, the designer check the hints); throws with the reason when it cannot be read (an unknown profile, target or gate is one). `startName`: the conversation the read names
  instruction: (profile: string, query: Record<string, string>, startName: string) => Promise<InstructionRead>
  // tells 50 Arms what became of a start name: the sub-agent `agentId`, or given up (null). It runs apart from the start, which never waits for it or fails by it.
  endStartName: (startName: string, agentId: string | null) => void
  // the session's own dashboard MCP server, whose names the role's platform tools take (an operator session's is the plugin's, a dispatched agent's `platform`)
  server: () => Promise<string>
  // the plugin's base text that opens the type's system prompt
  baseText: () => string
  // registers the agent type; throws with the engine's reason
  register: (spec: CardTypeSpec) => Promise<Registered>
  // the card's derived status; throws when it cannot be read
  statusOf: (card: string) => Promise<string>
  // a fault that refuses nothing (a type of a finished card that could not be checked stays until the session ends)
  warn: (text: string) => void
  // the screen designer's floor (`designerCallCheck`), judged on the model's own Agent call, the one place its `effort` is, against the `hints` of the instruction read for the start: the refusal, or null when the call may go on (not a designer, or at or
  // above the floor). The engine's check of the plugin's own start below sees no effort (`StartInput` has none: the type carries it), so it never judges the designer there.
  designerCheck: (call: Record<string, unknown>, hints: unknown) => Promise<{ deny: string } | null>
  // whether the session is signed in to 50 Arms (its dashboard server holds a key): only there is an ordinary Agent call that names no model or no effort refused
  inFiftyArmsSession: () => Promise<boolean>
  // the plugin's own start of a sub-agent (`$.agent.spawn`): it raises the `agent.spawn` hooks, then answers once the sub-agent has started, or with the refusal. Throws with the engine's reason.
  start: (input: StartInput) => Promise<Started>
  // whether the engine runs a sub-agent in the background (background tasks on): what an ordinary start of this session does
  isBackground: () => Promise<boolean>
  // waits for a report without spending the calling hook's own budget
  wait: <T>(run: Promise<T>) => Promise<T>
  now: () => Promise<number>
}

// `background` says how the engine runs it, as an ordinary start of this session runs (`isBackground`): the spawn hooks read it, so a start that left it out was recorded as a foreground one
export type StartInput = { subagentType: string; prompt: string; description: string; model: string; background: boolean; name?: string }
// the start's answer: nothing, or the refusal. The new sub-agent's id is read where the spawn hooks see the engine's answer (`CardTypes.onSpawn`), the one place it is known.
export type Started = { deny?: string }

// what a sub-agent's report is: how its run ended and its final text
export type Report = { agentId: string; subagentType: string; status: 'completed' | 'failed' | 'stopped'; text: string }

export type CardTypeSpec = { name: string; description: string; prompt: string; tools: string[]; effort: string }

// What one start works on: exactly one card, plan, behavior policy, behavior group or the behavior library. `id` is the ref as the brief wrote it (a plan's `PLAN-<n>`, a policy's `BP-<n>`).
export type Target =
  | { kind: 'card'; id: string }
  | { kind: 'plan'; id: string }
  | { kind: 'behavior_policy'; id: string }
  | { kind: 'behavior_group'; id: string }
  | { kind: 'behavior_library' }

export type Brief = { profile: string; target: Target; gate?: string; systemMessage?: string; message?: string }

// a profile's or a gate's name
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const CARD = new RegExp(`^${CARD_ID.source}$`, 'u')
const TARGET_KEYS = ['card', 'plan', 'behavior_policy', 'behavior_group', 'behavior_library'] as const
type TargetKey = (typeof TARGET_KEYS)[number]
const BRIEF_KEYS = ['profile', ...TARGET_KEYS, 'gate', 'system_message', 'message']

// each target field's value: the ref it must be, and what the refusal of another value says
const TARGET_REFS: Record<Exclude<TargetKey, 'behavior_library'>, { ref: RegExp; refused: string }> = {
  card: { ref: CARD, refused: '"card" is not a card id (for example ABC-12)' },
  plan: { ref: /^PLAN-[0-9]+$/, refused: '"plan" is not a plan ref (PLAN-<n>)' },
  behavior_policy: { ref: /^BPC?-[0-9]+$/, refused: '"behavior_policy" is not a behavior policy ref (BP-12 or BPC-12)' },
  behavior_group: { ref: /^BPGC?-[0-9]+$/, refused: '"behavior_group" is not a behavior group ref (BPG-12 or BPGC-12)' },
}

function targetOf(key: TargetKey, value: unknown): { target: Target } | { refuse: string } {
  if (key === 'behavior_library') return value === true ? { target: { kind: 'behavior_library' } } : { refuse: '"behavior_library" is not true' }
  return typeof value === 'string' && TARGET_REFS[key].ref.test(value) ? { target: { kind: key, id: value } } : { refuse: TARGET_REFS[key].refused }
}

// What a brief is: a JSON object holding a `profile` key is a structured brief and is read whole or refused with its reason; text that is no such object (plain words, JSON with no
// `profile`) is an ordinary brief, null. A brief that is written as YAML cannot be told from plain words by what it says, so a `profile:` first line is refused, never started bare.
// The retired brief, plain text whose first line is `<profile> <target> [<gate>]`, asked the sub-agent to fetch its own instruction: it is `retired`, with the JSON form to write.
export function briefOf(prompt: unknown): { brief: Brief } | { refuse: string } | { retired: { line: string; form: string } } | null {
  if (typeof prompt !== 'string') return null
  const text = prompt.trim()
  if (/^profile\s*:/.test(text)) return { refuse: 'the brief is written as YAML, and the plugin reads a JSON object' }
  if (!text.startsWith('{')) {
    const retired = retiredBriefOf(text)
    return retired === null ? null : { retired }
  }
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
  const named = TARGET_KEYS.filter(k => o[k] !== undefined)
  if (named.length !== 1) return { refuse: named.length === 0 ? `the brief names no target: it names exactly one of ${TARGET_KEYS.join(', ')}` : `the brief names ${named.join(' and ')}: it names exactly one target` }
  const read = targetOf(named[0], o[named[0]])
  if ('refuse' in read) return read
  if (o.gate !== undefined && (typeof o.gate !== 'string' || !NAME.test(o.gate))) return { refuse: '"gate" is not the name of a quality gate (for example code-architecture)' }
  if (o.gate !== undefined && read.target.kind !== 'card') return { refuse: '"gate" is given only with "card" (a gate reviewer\'s start)' }
  for (const key of ['system_message', 'message']) if (o[key] !== undefined && typeof o[key] !== 'string') return { refuse: `"${key}" is not text` }
  return { brief: { profile: o.profile, target: read.target, gate: o.gate as string | undefined, systemMessage: o.system_message as string | undefined, message: o.message as string | undefined } }
}

// The retired brief's first line, exactly `<profile> <card id> [<gate>]`, `<profile> PLAN-<n>` (or a BP, BPC, BPG or BPGC ref: each is written as a card id is) or `<profile> library`,
// and the JSON form that says the same; null for any other text, which is an ordinary brief.
function retiredBriefOf(text: string): { line: string; form: string } | null {
  const line = text.split(/\r?\n/)[0].trim()
  const words = line.split(/[ \t]+/)
  const [profile, ref, gate] = words
  if (words.length < 2 || words.length > 3 || !NAME.test(profile)) return null
  if (ref === 'library' ? gate !== undefined : !CARD.test(ref) || (gate !== undefined && !NAME.test(gate))) return null
  const key: TargetKey = ref === 'library' ? 'behavior_library' : /^PLAN-[0-9]+$/.test(ref) ? 'plan' : /^BPGC?-[0-9]+$/.test(ref) ? 'behavior_group' : /^BPC?-[0-9]+$/.test(ref) ? 'behavior_policy' : 'card'
  const fields = [`"profile": "${profile}"`, key === 'behavior_library' ? '"behavior_library": true' : `"${key}": "${ref}"`, ...(gate !== undefined && key === 'card' ? [`"gate": "${gate}"`] : []), '"message": "<the rest of the brief>"']
  return { line, form: `{${fields.join(', ')}}` }
}

// The instruction route's query for a brief: its target (a plan by its number alone) and a gate reviewer's gate.
export function instructionQuery(brief: Brief): Record<string, string> {
  const t = brief.target
  const target: Record<string, string> = t.kind === 'behavior_library' ? { behavior_library: 'true' } : t.kind === 'plan' ? { plan: t.id.slice('PLAN-'.length) } : { [t.kind]: t.id }
  return brief.gate === undefined ? target : { ...target, gate: brief.gate }
}

// A target as the type's name, its description and a refusal write it
const targetRef = (t: Target): string => (t.kind === 'behavior_library' ? 'the behavior library' : t.id)
const targetWords = (t: Target): string => (t.kind === 'behavior_library' ? 'the behavior library' : `${t.kind.replace('_', ' ')} ${t.id}`)
const cardOf = (t: Target): string | null => (t.kind === 'card' ? t.id : null)

// The short name of a start's type: the plugin names it `<plugin>:<profile>-<target>[-<gate>]-<start>`, the target its ref (`library` for the behavior library), `start` the start's own
// mark (`<load>-<n>`: the tag of this load of the plugin and the start's number in it), so no two starts share one, across a reload too. Lowercase, so it holds only the letters, digits
// and `-` a type name takes.
export const cardTypeName = (brief: Brief, start: string): string =>
  [brief.profile, brief.target.kind === 'behavior_library' ? 'library' : brief.target.id.toLowerCase(), ...(brief.gate === undefined ? [] : [brief.gate]), start].join('-')

// The tools a role may use, as the instruction route answers them: `builtin`, built-in tool names as Claude Code's tool universe names them, and `platform`, tools of the 50 Arms
// platform MCP server by their bare names. A type takes them by this session's names: `Task` is the Agent tool, `Bash` brings `PowerShell` (a Windows build's shell tool, absent
// elsewhere), and a platform tool is named for the session's own server. Every role may use the session's browser pane (`mcp__Claude_Browser__*`). An answer with no list, or one
// that is malformed, is refused: a role never runs with every tool in its place (a dashboard older than this plugin answers none).
const BUILTIN_TOOL = /^[A-Z][A-Za-z0-9]*$/
// a bare name: one that already names a server (`mcp__...`) is no platform tool's
const PLATFORM_TOOL = /^(?!mcp__)[a-z0-9][a-z0-9_]*$/
export function toolsOf(raw: unknown, server: string): { tools: string[] } | { refuse: string } {
  if (raw === undefined || raw === null) return { refuse: 'the answer carried no "tools": the 50 Arms dashboard is older than this plugin' }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { refuse: 'the answer\'s "tools" is not an object of "builtin" and "platform" tool names' }
  const o = raw as Record<string, unknown>
  for (const [key, pattern] of [['builtin', BUILTIN_TOOL], ['platform', PLATFORM_TOOL]] as const) {
    const list = o[key]
    if (!Array.isArray(list)) return { refuse: `the answer's "tools" has no "${key}" list` }
    const bad = list.find(n => typeof n !== 'string' || !pattern.test(n))
    if (bad !== undefined) return { refuse: `the answer's "tools.${key}" holds ${JSON.stringify(bad)}, which is no tool name` }
  }
  const builtin = (o.builtin as string[]).flatMap(n => (n === 'Task' ? ['Agent'] : n === 'Bash' ? ['Bash', 'PowerShell'] : [n]))
  const platform = (o.platform as string[]).map(n => serverToolName(server, n))
  return { tools: [...new Set([...builtin, ...platform, serverToolName(BROWSER_SERVER, '*')])] }
}

export function cardTypeSpec(brief: Brief, start: string, base: string, instruction: string, tools: string[], effort: string): CardTypeSpec {
  const parts = [base, instruction, ...(brief.systemMessage === undefined || brief.systemMessage.trim() === '' ? [] : [brief.systemMessage])]
  const gate = brief.gate === undefined ? '' : ` for its ${brief.gate} gate`
  return { name: cardTypeName(brief, start), description: `A ${brief.profile} sub-agent of ${targetWords(brief.target)}${gate}, started by the plugin for its orchestrator.`, prompt: parts.join('\n\n'), tools, effort }
}

// The first message of a sub-agent whose brief carries no `message`: the Agent call needs one, and everything the sub-agent has to do is in its system prompt.
export const START_MESSAGE = 'Your role, your card or job and your task are in your system prompt. Begin.'

const FINISHED = ['Done', 'Cancelled']

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

const what = (b: Brief) => `${b.profile} start of ${targetRef(b.target)}${b.gate === undefined ? '' : ` (${b.gate})`}`

// Refusal (section 565 "Refusals" of the event-system plan): a structured brief that cannot be read, so the sub-agent is never started on a guess; stays code.
export const briefRefusedReason = (why: string) =>
  `This sub-agent start is refused: ${why}. Write the brief as one JSON object naming its profile and exactly one target, {"profile": "<agent profile>", "card": "<card id>" or "plan": "PLAN-<n>" or "behavior_policy": "BP-<n> or BPC-<n>" or "behavior_group": "BPG-<n> or BPGC-<n>" or "behavior_library": true, "gate": "<a gate reviewer's quality gate, with a card only, optional>", "system_message": "<kept in its system prompt, optional>", "message": "<its first message, optional>"}, or as plain text for an ordinary sub-agent, and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the retired plain-text brief, whose sub-agent fetched its own instruction; the JSON form that says the same is given; stays code.
export const retiredBriefReason = (line: string, form: string) =>
  `This sub-agent start is refused: its brief opens with "${line}", the retired form whose sub-agent fetched its own instruction. A sub-agent never fetches its instruction any more: the plugin reads it into the sub-agent's system prompt. Write the brief as one JSON object, ${form} ("system_message" optional), and start it again; for an ordinary sub-agent, write plain text that does not open with a profile and a target.`
// Refusal: a sub-agent's call that names a 50 Arms role. The engine would refuse the start naming a type the sub-agent never asked for; stays code.
export const SUB_AGENT_START_REASON =
  'This sub-agent start is refused: only the main session can start a sub-agent from a brief that names an agent profile, and you are a sub-agent, so starting it again fails the same way. Do that work yourself, or start an ordinary sub-agent for it: a plain-text prompt that opens with a sentence, not with a profile and a target, and that says everything the sub-agent must know. When the work needs the profile\'s own role, such as a gate review, end your turn with a report that asks the main session to start it and gives the brief.'
// Refusal (section 565 "Refusals" of the event-system plan): a start names its model and its effort in its own call, since its own agent type takes them from the call; stays code.
export const modelAndEffortReason = (brief: Brief, missing: string[]) =>
  `This ${what(brief)} is refused: it names no ${missing.join(' and no ')} in its own call. A sub-agent of a brief's profile runs as its start's own agent type, which takes its model and effort from the call, so pass both in the Agent call and start it again.`
// Refusal: an ordinary Agent call that leaves its model or its effort to a default, so the sub-agent would run at the agent type's or the session's instead of the grade of its work; stays code, as the brief's own does.
export const gradeUnsetReason = (missing: string[]) =>
  `This sub-agent start is refused: its Agent call names no ${missing.join(' and no ')}. Name both \`model\` and \`effort\` in every Agent call, set from the grade of the work you give it (each grade maps to a model and an effort: a card read answers them as \`agent_grades\`), and start it again. A fork (\`subagent_type: "fork"\`) needs neither: it runs on your own model and effort.`
// Refusal (section 565 "Refusals" of the event-system plan): the role and policies could not be read (an unknown profile, target or gate among the causes), so the sub-agent would start without them; stays code.
export const instructionFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: its agent role and behavior policies could not be read (${failure}), and a sub-agent never starts without them or with them left for it to fetch. Fix the profile, the target or the gate in the brief, or the cause named, and start it again.`
// Refusal (section 565 "Refusals" of the event-system plan): the tools the role may use could not be read, and a role never runs with every tool in their place; stays code.
export const toolsFailedReason = (brief: Brief, failure: string) =>
  `This ${what(brief)} is refused: the tools its role may use could not be read (${failure}), and a sub-agent never starts with every tool in their place. Tell the person: 50 Arms must answer the role's tools.`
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

// What the plugin tells the main conversation, which started a background sub-agent, or the sub-agent that resumed it, when it ends and the engine did not hand its report back (the engine gives such a start no task, so without a hand-back it tells nothing): the report as
// the sub-agent wrote it, under a line naming it.
export const reportNotice = (description: string, agentId: string, status: Report['status'], text: string) =>
  `[50 Arms sub-agent report] "${description}" (agent ${agentId}) ${status === 'completed' ? 'finished' : status === 'stopped' ? 'was stopped' : 'failed'}.${text.trim() === '' ? '' : `\n\n${text}`}`

// What the plugin tells the main conversation instead when the sub-agent ended its turn with background work of its own still running: what it wrote, at once and as no end, since that work wakes it. Its first line never reads as `reportNotice`'s.
export const waitingNotice = (description: string, agentId: string, text: string) =>
  `[50 Arms sub-agent waiting] "${description}" (agent ${agentId}) ended its turn while background work of its own still runs. It is not done: that work wakes it when it ends, and its end is told then.${text.trim() === '' ? '' : ` What it wrote:\n\n${text}`}`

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

// What the plugin owes the main conversation for a start of its own, and a sub-agent for a run it resumed, kept in `$.state` (`ownStartReports`) so a reload of the plugin loses none of it: written when the engine starts the run, given its notice
// when the sub-agent's first report arrives, and removed only by the one step that delivers it (or finds its caller gone), never by anything else.
// `to`: the sub-agent that resumed the run (null: the main conversation, which made the start). `deliver`: false for a start whose call is answered with the report (the foreground), or whose report the engine handed back, so nothing is told.
// `handback`: the sub-agent's hand-back call runs now, so the engine is delivering its report itself and the plugin tells nothing unless that call fails.
// `resumedBy`: set on the report of a resumed run, owed to the sub-agent that waits for it. Claude Code tells the end of such a run to the sub-agent that resumed it (`caller`) only with a later model request of the turn it is
// in, and to the main conversation otherwise, so a sub-agent that stopped to wait would never wake. `inTurn`: the run ended during that turn, so the report is held until a request carries the end or the turn stops without one. `plugin`: the plugin's own delivery of a report resumed it, and its end is still owed to the sub-agent its run belongs to.
export type OwnStartReport = { to: string | null; description: string; deliver: boolean; notice: string | null; handback?: true; resumedBy?: 'caller' | 'plugin'; inTurn?: true }
// by the run it is owed for: a start's is its agent id, a resumed run's is `resumedRun`
export type OwnStartReports = Record<string, OwnStartReport>

/** The run of `agentId` that the call `callId` resumed. */
export const resumedRun = (agentId: string, callId: string): string => `${agentId} ${callId}`

const runsOf = (cur: OwnStartReports, agentId: string): string[] => Object.keys(cur).filter(run => run === agentId || run.startsWith(`${agentId} `))

// the record after the engine started a sub-agent of the plugin's own start. Every entry is owed something until its report is told, so none is ever evicted: the engine reports a run that ends or is stopped, which ends the entry.
export function ownStartRecorded(cur: OwnStartReports, run: string, entry: Omit<OwnStartReport, 'notice'>): OwnStartReports {
  // a sub-agent that ended at once can have reported before this: its entry, notice and all, is left as it is
  return cur[run] !== undefined ? cur : { ...cur, [run]: { ...entry, notice: null } }
}

// the record after a refused delivery: the notice is owed again, after the ones now owed (a record keeps no place for what left it)
export function ownReportPutBack(cur: OwnStartReports, run: string, entry: OwnStartReport): OwnStartReports {
  return { ...cur, [run]: entry }
}

// the record after a sub-agent's report: the first report of a start the record holds (`first`) is its finish, unless it `waits`; a start that is told gets its notice (`owed`), any other is no longer owed anything. `waits`: the sub-agent stopped with work of
// its own running, so its report is told as that. A later report (a resume's, or that of the run its own work woke it for) changes nothing: that run has a task, and the engine tells its end.
// Every run of the sub-agent whose report is owed ends with this one: an agent resumed while it only waited has one for each caller. `isInTurn`: whether that caller's turn runs as the report comes, so Claude Code may tell it.
export function ownReportReceived(cur: OwnStartReports, r: Report, waits: boolean, isInTurn: (caller: string) => boolean = () => false): { next: OwnStartReports; first: boolean } {
  const unreported = runsOf(cur, r.agentId).filter(run => cur[run]!.notice === null)
  // Claude Code tells a resumed run's end to the last one that resumed it alone
  const newest = unreported.at(-1)
  let next = cur
  let first = false
  for (const run of unreported) {
    const entry = cur[run]!
    // a resumed run that only waits stays owed: its caller goes on waiting and is told the end
    if (waits && entry.resumedBy !== undefined) continue
    first = true
    // a caller that resumed it twice is told by the later run's record
    const isRepeat = unreported.findLast(later => cur[later]!.to === entry.to) !== run
    const inTurn = entry.resumedBy === 'caller' && run === newest && entry.to !== null && isInTurn(entry.to)
    const notice = waits ? waitingNotice(entry.description, r.agentId, r.text) : reportNotice(entry.description, r.agentId, r.status, r.text)
    next = isRepeat || !entry.deliver ? ownReportSettled(next, run) : { ...next, [run]: { ...entry, notice, ...(inTurn ? { inTurn } : {}) } }
  }
  return { next, first }
}

const heldInTurnOf = (cur: OwnStartReports, caller: string): string[] => Object.keys(cur).filter(run => cur[run]!.to === caller && cur[run]!.inTurn === true)

/** The record as a model request of `caller` starts: it carries Claude Code's own word of every run that ended during the turn. */
export const inTurnTold = (cur: OwnStartReports, caller: string): OwnStartReports => heldInTurnOf(cur, caller).reduce(ownReportSettled, cur)

/** The record as the turn of `caller` stops: no request came after the runs that are still held, so the plugin tells them. */
export const inTurnUntold = (cur: OwnStartReports, caller: string): OwnStartReports =>
  heldInTurnOf(cur, caller).reduce((next, run) => {
    const { inTurn: _held, ...entry } = cur[run]!
    return { ...next, [run]: entry }
  }, cur)

/** Whether the run's report has not come yet. */
export const isUnreported = (cur: OwnStartReports, run: string): boolean => cur[run]?.notice === null

// Whether the plugin still owes the sub-agent `caller` the report of a run it resumed: the engine wakes nobody for such a run, so it does not know that the sub-agent waits for it.
export const owesReportTo = (cur: OwnStartReports, caller: string): boolean => Object.values(cur).some(entry => entry.to === caller && entry.deliver)

// The engine's hand-back tool: an engine that gives the sub-agent this tool delivers the report the sub-agent passes it to its caller, and raises the report's `agent.report` inside the call, before
// the call answers.
export const HANDBACK_TOOL = /^SubagentHandback$/

// the record as a start's sub-agent begins to hand its report back: its notice waits for the call's answer. A start the plugin did not make, or whose report has already arrived outside a hand-back, is left as it is.
export function ownHandbackStarted(cur: OwnStartReports, agentId: string): OwnStartReports {
  const handing = runsOf(cur, agentId).filter(run => cur[run]!.notice === null && cur[run]!.handback !== true)
  return handing.reduce((next, run) => ({ ...next, [run]: { ...cur[run]!, handback: true as const } }), cur)
}

// the record once the hand-back call ended. A call that answered leaves the report to the engine, whatever it answered: a report its review withheld is never told around that verdict, so it owes nothing more (a report
// still to come owes only its finish, as a foreground start's does). A call that failed delivered nothing, so its report is owed to the plugin's telling.
// A resumed run's caller may have stopped to wait, and whether the engine's delivery wakes it is not known: it is told that the run ended, without the report.
export function ownHandbackEnded(cur: OwnStartReports, agentId: string, answered: boolean): OwnStartReports {
  return runsOf(cur, agentId).reduce((next, run) => {
    const { handback, ...entry } = cur[run]!
    if (handback !== true) return next
    if (!answered) return { ...next, [run]: entry }
    if (entry.resumedBy !== undefined) return { ...next, [run]: { ...entry, notice: reportNotice(entry.description, agentId, 'completed', '') } }
    return entry.notice !== null ? ownReportSettled(next, run) : { ...next, [run]: { ...entry, deliver: false } }
  }, cur)
}

// the record after a notice was delivered (or its caller was found gone): the one place an owed notice is removed
export function ownReportSettled(cur: OwnStartReports, run: string): OwnStartReports {
  const { [run]: _settled, ...rest } = cur
  return rest
}

// the notices owed now, oldest first: a notice whose hand-back call still runs is the engine's to deliver until that call answers, and one held in its caller's turn waits for that turn
export type OwedReport = { run: string; entry: OwnStartReport; notice: string }
export const ownReportsOwed = (cur: OwnStartReports): OwedReport[] =>
  Object.entries(cur).flatMap(([run, entry]) => (entry.notice === null || entry.handback === true || entry.inTurn === true ? [] : [{ run, entry, notice: entry.notice }]))

// one start's own record in memory: what its spawn and its foreground answer need. A reload of the plugin drops it with the hook that waits on it; whether the engine then ends that waiting call is not measured, and what the plugin owes is in `$.state`.
type Start = { callId: unknown; brief: Brief; message: string; description: string; background: boolean; agentId: string | null; reported: boolean; ended: (r: Report) => void; end: Promise<Report> }

export class CardTypes {
  // the type registered for each start, by its short name, with the card it works on (null: a start of another target)
  private readonly types = new Map<string, Registered & { card: string | null }>()
  // the starts the plugin made itself, by the type's full name (one start's own type)
  private readonly starts = new Map<string, Start>()
  // the number of this load's last start, which with the load's tag is the start's mark: it names its type and its start name
  private startCount = 0
  // the start names not yet ended, by their Agent call's id
  private readonly openStartNames = new Map<unknown, string>()

  // `load`: a tag no other load of the plugin in the session has (lowercase letters and digits). A reload numbers its starts from 1 again, and the engine's resume of a sub-agent
  // started before it asks for that sub-agent's type by name: the tag keeps a new start's type from taking that name, so the resume never runs under another start's prompt.
  constructor(private readonly load: string) {}

  // whether an agent type is the type of a start the plugin made itself: the engine's check of that start's Agent run names it, and carries no effort
  isOwnStart(subagentType: unknown): boolean {
    return typeof subagentType === 'string' && this.starts.has(subagentType)
  }

  // `agent.offer`: the model is never offered a registered type; a resume of an agent of it is (the engine gives that resume a task of its own). Null for a type that is no one's.
  offered(agent: string, resuming: boolean): boolean | null {
    return [...this.types.values()].some(t => t.agent === agent) ? resuming : null
  }

  // `tool.call` of the Agent tool: a structured brief is read, its start's own type registered, the sub-agent started by the plugin and the model's call answered here. Any other call goes on.
  async onAgentCall(env: CardTypeEnv, e: Record<string, unknown>, next: (e: any) => Promise<any>): Promise<any> {
    const fork = e.subagent_type === 'fork'
    const read = fork ? null : briefOf(e.prompt)
    // a fork runs on its parent's model and effort and ignores both, so only another start must name them
    const missing = fork ? [] : [isText(e.model) ? null : 'model', isText(e.effort) ? null : 'effort'].filter((x): x is string => x !== null)
    if (read === null) {
      // an ordinary call naming both goes on with no read at all; one naming fewer is refused only in a session signed in to 50 Arms, whose work is graded
      if (missing.length === 0 || !(await env.inFiftyArmsSession())) return next(e)
      return { deny: gradeUnsetReason(missing) }
    }
    if (isText(e.agentId)) return { deny: SUB_AGENT_START_REASON }
    if (!('brief' in read)) return { deny: refusalOf(read) }
    const { brief } = read
    if (missing.length > 0) return { deny: modelAndEffortReason(brief, missing) }
    if (e.isolation !== undefined) return { deny: isolationRefusedReason(brief, String(e.isolation)) }
    const answer = await this.startFrom(env, brief, e)
    // a start that never got its sub-agent gives its name up; one tied to its sub-agent has none open any more
    if ('deny' in answer) this.endStartName(env, e, null)
    return answer
  }

  private endStartName(env: CardTypeEnv, call: Record<string, unknown>, agentId: string | null): void {
    const name = this.openStartNames.get(call.tool_use_id)
    if (name === undefined) return
    this.openStartNames.delete(call.tool_use_id)
    env.endStartName(name, agentId)
  }

  private async startFrom(env: CardTypeEnv, brief: Brief, e: Record<string, unknown>): Promise<{ result: AgentToolResult } | { deny: string }> {
    const made = await this.prepare(env, brief, e)
    if ('deny' in made) return made
    const type = made.agent
    const description = typeof e.description === 'string' ? e.description : ''
    let ended!: (r: Report) => void
    const end = new Promise<Report>(resolve => (ended = resolve))
    const start: Start = { callId: e.tool_use_id, brief, message: isText(brief.message) ? brief.message : START_MESSAGE, description, background: await env.isBackground(), agentId: null, reported: false, ended, end }
    this.starts.set(type, start)
    const began = await env.now()
    let started: Started
    try {
      started = await env.start({ subagentType: type, prompt: e.prompt as string, description, model: e.model as string, background: start.background, ...(isText(e.name) ? { name: e.name } : {}) })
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
    this.endStartName(env, e, agentId)
    if (start.background) return { result: launchedAnswer(agentId, description, e.prompt as string) }
    const report = await env.wait(end)
    if (report.status !== 'completed') return { deny: subAgentFailedReason(agentId, report.status, report.text) }
    return { result: completedAnswer(agentId, report.text, e.prompt as string, (await env.now()) - began) }
  }

  // `tool.call` of the Agent tool, failed (threw, or ran past its budget): a structured brief is refused with the cause, never left to the engine, which could only deny its type.
  onAgentCallFailed(env: CardTypeEnv, e: Record<string, unknown>, failure: HookFailure, next: (e: any) => Promise<any>): Promise<any> | any {
    const read = e.subagent_type === 'fork' ? null : briefOf(e.prompt)
    if (read === null) return next(e)
    this.endStartName(env, e, null)
    return { deny: 'brief' in read ? typeCallFailedReason(read.brief, failureText(failure)) : refusalOf(read) }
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
    return start === undefined || start.reported ? null : { to: null, description: start.description, deliver: start.background }
  }

  // `agent.report`: the report of a start the plugin made answers the call of a foreground start, which waits for it. A background start's is told by the plugin from `$.state`. A report is matched by its type alone, which belongs to one start,
  // so one that comes before the spawn's answer is kept. The first report of a start returns its record, so a report that arrives before the spawn hook has written the owed record (a sub-agent that ends at once) writes it from here; a later report (a resume's) returns none.
  onReport(r: Report): Omit<OwnStartReport, 'notice'> | null {
    const start = this.starts.get(r.subagentType)
    if (start === undefined) return null
    if (!start.background) start.ended(r)
    if (start.reported) return null
    start.reported = true
    return { to: null, description: start.description, deliver: start.background }
  }

  // every type ends with the session. A type the engine fails to drop is gone with the session anyway, so a failed drop is no fault of the session's end.
  async endAll(): Promise<void> {
    const all = [...this.types.values()]
    this.types.clear()
    this.starts.clear()
    await Promise.allSettled(all.map(async t => t.dispose()))
  }

  // reads the instruction, judges a designer's call against its hints, reads the role's tools, removes the types of finished cards and registers the start's own type
  private async prepare(env: CardTypeEnv, brief: Brief, call: Record<string, unknown>): Promise<Registered | { deny: string }> {
    let read: InstructionRead
    let server: string
    this.startCount += 1
    const mark = `${this.load}-${this.startCount}`
    const startName = startNameOf(mark)
    // open before the read is sent: one that fails here may still have claimed the gate in 50 Arms
    this.openStartNames.set(call.tool_use_id, startName)
    try {
      read = await env.instruction(brief.profile, instructionQuery(brief), startName)
      server = await env.server()
    } catch (err) {
      return { deny: instructionFailedReason(brief, messageOf(err)) }
    }
    const belowFloor = await env.designerCheck(call, read.hints)
    if (belowFloor !== null) return belowFloor
    const tools = toolsOf(read.tools, server)
    if ('refuse' in tools) return { deny: toolsFailedReason(brief, tools.refuse) }
    const card = cardOf(brief.target)
    await this.removeFinished(env, card)
    try {
      const spec = cardTypeSpec(brief, mark, env.baseText(), read.instruction, tools.tools, call.effort as string)
      const registered = await env.register(spec)
      // the engine's handle carries its drop as a function that is not one of its own enumerable keys, so a copy of its keys would lose it: the drop is called on the handle itself
      this.types.set(spec.name, { agent: registered.agent, dispose: () => registered.dispose(), card })
      return registered
    } catch (err) {
      return { deny: registerFailedReason(brief, messageOf(err)) }
    }
  }

  // only a card's types end with it: a type of another target stays until the session ends
  private async removeFinished(env: CardTypeEnv, except: string | null): Promise<void> {
    const cards = [...new Set([...this.types.values()].map(t => t.card))].filter((c): c is string => c !== null && c !== except)
    const finished = new Set<string>()
    await Promise.all(cards.map(async card => {
      try {
        if (FINISHED.includes(await env.statusOf(card))) finished.add(card)
      } catch (err) {
        env.warn(`The agent type of card ${card} was kept: its status could not be read (${messageOf(err)}).`)
      }
    }))
    for (const [name, type] of [...this.types.entries()]) {
      if (type.card === null || !finished.has(type.card)) continue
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

// the refusal of a brief that is not read: one that cannot be, or the retired plain-text one
const refusalOf = (read: { refuse: string } | { retired: { line: string; form: string } }): string => ('refuse' in read ? briefRefusedReason(read.refuse) : retiredBriefReason(read.retired.line, read.retired.form))

// why a hook failed, as its `.catch` handler reads it on `next.error`
export type HookFailure = { readonly kind: 'throw' | 'timeout'; readonly message?: string }
const failureText = (failure: HookFailure): string => failure.message ?? (failure.kind === 'timeout' ? 'it ran past its budget' : 'it threw')

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))


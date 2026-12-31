// Which conversation of the session makes a call to the platform server: the main conversation, or a sub-agent by its agent id. The server keeps what it
// told each conversation apart by this name, so a compaction of the main conversation resends only what the main conversation was told, and what a sub-agent
// read never counts as the main conversation's. Pure: register.tsx names the calls.
//
// The plugin's own call names it as its `conversation` argument. The model's own call is never changed: auto permission mode reviews the calls of a response as the
// model sent them, and a change to one voids its verdict for every other call of that response. So the model's call is named beside it, in one small file per call
// named by the call's tool use id (the id Claude Code sends the server with every call), which the server reads for the call it serves.

import { raisedByPlugin, type CallOrigin } from '../relay/refusal'

export const CONVERSATION_ARG = 'conversation'

// the main conversation's name, as the server reads it
export const MAIN_CONVERSATION = 'main'

// The name the plugin reads a sub-agent's instruction under, `start-<mark>`: the read claims a gate reviewer's gate before Claude Code has given the sub-agent an id. 50 Arms tells it from an agent id by the
// prefix and is told afterwards which sub-agent it became, or that it was given up. `mark` is unique to the start, across reloads of the plugin too.
export const startNameOf = (mark: string): string => `start-${mark}`

// a name the server keeps: letters, digits, `_` and `-`, at most 128 of them (the server's argument takes at most 128 characters)
const CONVERSATION_NAME = /^[A-Za-z0-9_-]{1,128}$/

// the conversation a call made in the loop `agentId` belongs to: a sub-agent's own id, else the main conversation
export const conversationOf = (agentId: unknown): string => (typeof agentId === 'string' && agentId !== '' ? agentId : MAIN_CONVERSATION)

// the name a call carries, or null for a name the server would not keep. The model's call (`ownCall` false) names the loop it runs in, whatever the model put
// in the argument. A call the plugin made names the conversation it was made for (`given`, set where the plugin acts for a sub-agent), else the main conversation.
export function callConversation(ownCall: boolean, agentId: unknown, given: unknown): string | null {
  const name = ownCall ? (typeof given === 'string' ? given : MAIN_CONVERSATION) : conversationOf(agentId)
  return CONVERSATION_NAME.test(name) ? name : null
}

// the call's input with its `conversation` set to `name`, or taken out for null; the same object when nothing changes
export function withConversation<T extends Record<string, unknown>>(input: T, name: string | null): T {
  if (name === null) {
    if (!(CONVERSATION_ARG in input)) return input
    const { [CONVERSATION_ARG]: _dropped, ...rest } = input
    return rest as T
  }
  return input[CONVERSATION_ARG] === name ? input : { ...input, [CONVERSATION_ARG]: name }
}

// What a conversation runs on, read off its last model request; null for a value that cannot be read, which the call then leaves out: the server records it as unavailable, never as a guess.
export type RunsOn = { model: string | null; effort: string | null }
export const RUNS_ON_UNKNOWN: RunsOn = { model: null, effort: null }

// the values the server keeps: a model id (a `[1m]` context suffix included), and an effort level or number
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}(\[[A-Za-z0-9]{1,4}\])?$/
const EFFORT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/

// what a model request ran on (a `turn.step`'s input, or an agent's `lastRequest`); a request that carried no effort names none
export function runsOnOf(request: { model?: unknown; effort?: unknown } | undefined): RunsOn {
  const model = request?.model
  const effort = typeof request?.effort === 'number' ? String(request.effort) : request?.effort
  return { model: typeof model === 'string' && MODEL_ID.test(model) ? model : null, effort: typeof effort === 'string' && EFFORT_NAME.test(effort) ? effort : null }
}

// the keys a call, or the statement beside it, names it by; none for a value that is not known
export type RunsOnKeys = { conversation_model?: string; conversation_effort?: string }
export const runsOnKeys = (r: RunsOn): RunsOnKeys => ({ ...(r.model === null ? {} : { conversation_model: r.model }), ...(r.effort === null ? {} : { conversation_effort: r.effort }) })

// The plugin's own call to the platform server as it is sent: its `conversation` the one it was made for, else the main conversation, with what that conversation runs on.
export function ownCallStamped<T extends Record<string, unknown>>(e: T, runsOn: RunsOn): T {
  const stamped = withConversation(e, callConversation(true, e.agentId, e[CONVERSATION_ARG]))
  const keys = runsOnKeys(runsOn)
  return Object.keys(keys).length === 0 ? stamped : { ...stamped, ...keys }
}

// Whether a call to the platform server is the model's own, named beside it, rather than the plugin's own, named in its arguments. A sub-agent the plugin started
// carries the plugin's name as its origin, yet its calls are its model's own (`raisedByPlugin`), so they are named like any other sub-agent's.
export const namedBeside = (origin: CallOrigin, e: { agentId?: unknown }): boolean => !raisedByPlugin(origin, e)

// The file a model's call is named in: one per call, by its tool use id, in the same `.config/danxbot/<kind>/` layout as the server's own per-session files.
// Null for an id that is not plain (the server reads only a plain one), so it never reaches a path.
const TOOL_USE_ID = /^[A-Za-z0-9_-]{1,256}$/
export const TOOL_USE_DIR = 'tool-use'
export const toolUseDir = (home: string): string => `${home}/.config/danxbot/${TOOL_USE_DIR}`
export const toolUseFilePath = (home: string, toolUseId: unknown): string | null =>
  typeof toolUseId === 'string' && TOOL_USE_ID.test(toolUseId) ? `${toolUseDir(home)}/${toolUseId}.json` : null

// What the plugin states about a model's call, which the server takes in place of the same-named arguments: the conversation it is made in (null: one the server
// would not keep, so it names none), and on a call after which the plugin names the thread (a connect, or a pickup that can connect) the thread's real title (null: none could be read, so a connect sends none).
// `session_root` is the absolute folder that conversation works in as the call is made: the server's file tools act there, since the server itself keeps the folder it started in. It is
// left out when the folder could not be read, and the server then uses the folder the relay last named. `conversation_model` and `conversation_effort` are what the conversation runs on.
export type CallStatement = { v: 1; conversation: string | null; session_root?: string; title?: string | null } & RunsOnKeys

// The statement of a model's call made in the loop `agentId`, which runs on `runsOn`, in the folder `sessionRoot` (null: not known); `title` is present only for a call after which the plugin names the thread, and its presence tells the server so.
export function modelCallStatement(agentId: unknown, sessionRoot: string | null, runsOn: RunsOn, title?: { title: string | null }): CallStatement {
  return { v: 1, conversation: callConversation(false, agentId, undefined), ...runsOnKeys(runsOn), ...(sessionRoot === null ? {} : { session_root: sessionRoot }), ...(title === undefined ? {} : { title: title.title }) }
}

// A file left by a call whose hook never removed it (the process ended mid-call) is pruned once it is older than any call runs.
export const TOOL_USE_FILE_MAX_AGE_MS = 60 * 60 * 1000
export const staleToolUseFiles = (entries: readonly { name: string; kind: string; mtimeMs: number }[], now: number): string[] =>
  entries.filter(f => f.kind === 'file' && f.name.endsWith('.json') && now - f.mtimeMs > TOOL_USE_FILE_MAX_AGE_MS).map(f => f.name)

// the `agent_id` a delivery report names for the context it was told to (null: the main conversation), or undefined when the report has no context or one the
// server would not keep
export function reportAgentId(context: string | null): string | null | undefined {
  if (context === null) return undefined
  return context === MAIN_CONVERSATION ? null : CONVERSATION_NAME.test(context) ? context : undefined
}

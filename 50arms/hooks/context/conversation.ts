// Which conversation of the session makes a call to the platform server: the main conversation, or a sub-agent by its agent id. The server keeps what it
// told each conversation apart by this name, so a compaction of the main conversation resends only what the main conversation was told, and what a sub-agent
// read never counts as the main conversation's. Every tool of the server takes it as its optional `conversation` argument, from the release
// CONVERSATION_MCP_FLOOR on; an older server refuses the unknown argument, which would fail every call of a session that still runs one, so below that release
// no call carries it and every call goes out as it did before. Pure: register.tsx reads the running server's version and stamps the calls.

export const CONVERSATION_ARG = 'conversation'

// the main conversation's name, as the server reads it
export const MAIN_CONVERSATION = 'main'

// the first platform server release whose tools take the argument
export const CONVERSATION_MCP_FLOOR = '0.1.809'

// a name the server keeps: letters, digits, `_` and `-`, at most 128 of them (the server's argument takes at most 128 characters)
const CONVERSATION_NAME = /^[A-Za-z0-9_-]{1,128}$/

const STRICT_VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/

const partsOf = (version: string): number[] | null => {
  const m = STRICT_VERSION.exec(version)
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])]
}

// whether a server at `version` takes the argument; an unknown version, or one that is no strict x.y.z, does not
export function takesConversation(version: string | null): boolean {
  if (version === null) return false
  const have = partsOf(version)
  const floor = partsOf(CONVERSATION_MCP_FLOOR) as number[]
  if (have === null) return false
  for (let i = 0; i < 3; i++) if (have[i] !== floor[i]) return (have[i] as number) > (floor[i] as number)
  return true
}

// the platform server version the session's own row names (`GET /api/plan-sessions/me` answers `clientVersions.mcp.version`, the version the session's running
// server reported on its calls): a strict version, null when the row names none, and undefined when the answer says nothing about it (no `clientVersions`)
export function runningMcpVersionOf(body: unknown): string | null | undefined {
  const cv = isRecord(body) ? body.clientVersions : undefined
  if (!isRecord(cv) || !isRecord(cv.mcp)) return undefined
  const version = cv.mcp.version
  return typeof version === 'string' && partsOf(version) !== null ? version : null
}

// the conversation a call made in the loop `agentId` belongs to: a sub-agent's own id, else the main conversation
export const conversationOf = (agentId: unknown): string => (typeof agentId === 'string' && agentId !== '' ? agentId : MAIN_CONVERSATION)

// the name a call carries, or null when it carries none: none while the running server does not take it (`takes`), and none for a name the server would not keep.
// The model's call (`ownCall` false) names the loop it runs in, whatever the model put in the argument. A call the plugin made names the conversation it was made
// for (`given`, set where the plugin acts for a sub-agent), else the main conversation.
export function callConversation(takes: boolean, ownCall: boolean, agentId: unknown, given: unknown): string | null {
  if (!takes) return null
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

// the `agent_id` a delivery report names for the context it was told to (null: the main conversation), or undefined when the report names none (the running
// server does not take the argument, so the plugin's calls name no conversation, or the report has no context)
export function reportAgentId(takes: boolean, context: string | null): string | null | undefined {
  if (!takes || context === null) return undefined
  return context === MAIN_CONVERSATION ? null : CONVERSATION_NAME.test(context) ? context : undefined
}

const isRecord = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v)

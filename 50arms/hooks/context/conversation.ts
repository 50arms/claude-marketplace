// Which conversation of the session makes a call to the platform server: the main conversation, or a sub-agent by its agent id. The server keeps what it
// told each conversation apart by this name, so a compaction of the main conversation resends only what the main conversation was told, and what a sub-agent
// read never counts as the main conversation's. Every call to the plugin's own server carries it as its `conversation` argument, from the session's start. A
// platform server too old to take the argument refuses it as an unknown key: that refusal is the plugin's "older than the plugin" failure, which tells the
// person to restart the session onto the current platform server. Pure: register.tsx stamps the calls.

import { raisedByPlugin, type CallOrigin } from '../relay/refusal'

export const CONVERSATION_ARG = 'conversation'

// the main conversation's name, as the server reads it
export const MAIN_CONVERSATION = 'main'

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

// A call to the platform server as it is sent: its `conversation` set by who made it (`origin`, as the host stamps it) and the loop it runs in. A sub-agent the plugin
// started carries the plugin's name as its origin, yet its calls are its model's own (`raisedByPlugin`), so they name that sub-agent like any other's.
export function stampedCall<T extends Record<string, unknown>>(e: T, origin: CallOrigin): T {
  return withConversation(e, callConversation(raisedByPlugin(origin, e), e.agentId, e[CONVERSATION_ARG]))
}

// the `agent_id` a delivery report names for the context it was told to (null: the main conversation), or undefined when the report has no context or one the
// server would not keep
export function reportAgentId(context: string | null): string | null | undefined {
  if (context === null) return undefined
  return context === MAIN_CONVERSATION ? null : CONVERSATION_NAME.test(context) ? context : undefined
}

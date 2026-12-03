import { raisedByPlugin } from '../relay/refusal'

// CP-217: a session holds one plan or card, and a sub-agent's dashboard calls carry the session's own id and key, so a sub-agent's connect would move the
// session it works for off what it holds (PLAN-116 RULE-14: a sub-agent never holds a card or plan). The caller is read only from what the `tool.call` event is
// given: `e.agentId` (set by the host on a sub-agent's call, absent on the main thread's) and `next.origin` (`engine` for the model's call, the plugin's name
// for one the plugin raised itself: its title re-connect, the band's Disconnect, the reconnect after a compaction by clear, all of which carry no agentId).
export const SUBAGENT_CONNECT_REFUSAL =
  "A sub-agent connects no session: the session you work for already holds the card (PLAN-116 RULE-14), and a connect from here would move it off what it holds. Do the card's work without connecting, and report back to the session that started you."

const CONNECT_PATH = /^\/api\/plan-sessions\/me\/connect\/?(\?.*)?$/

const named = (v: unknown): boolean => typeof v === 'string' && v !== ''

const fromSubagent = (e: { agentId?: unknown }, next: { origin: { plugin: string } }): boolean => named(e.agentId) && !raisedByPlugin(next.origin)

// the refusal for a sub-agent's `session_connect` that names a target or an assignment; null when the call goes through (a main thread's, the plugin's own, a sub-agent's sign-in with no target)
export function subagentSessionConnectRefusal(e: { agentId?: unknown; target?: unknown; assignment_id?: unknown }, next: { origin: { plugin: string } }): string | null {
  return fromSubagent(e, next) && (named(e.target) || named(e.assignment_id)) ? SUBAGENT_CONNECT_REFUSAL : null
}

// the refusal for a sub-agent's `50arms_api` POST or DELETE to the connect route, the same move by another door
export function subagentApiConnectRefusal(e: { agentId?: unknown; method?: unknown; path?: unknown }, next: { origin: { plugin: string } }): string | null {
  const method = typeof e.method === 'string' ? e.method.toUpperCase() : ''
  const connects = (method === 'POST' || method === 'DELETE') && typeof e.path === 'string' && CONNECT_PATH.test(e.path)
  return fromSubagent(e, next) && connects ? SUBAGENT_CONNECT_REFUSAL : null
}

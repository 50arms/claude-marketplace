import { subagentOf } from '../relay/refusal'

// A session holds one plan or card, and a sub-agent's dashboard calls carry the session's own id and key, so a sub-agent's connect would move the
// session it works for off what it holds (a sub-agent never holds a card or plan of its own: it works for the session that started it). The caller is read only from what the `tool.call` event is
// given: `e.agentId` names the loop a call runs in, WHOEVER raised it (a call the plugin raises from a hook running in a sub-agent's loop carries one too), and
// `next.origin` says who raised it (`engine` for the model's call, the plugin's name for one the plugin raised: its title re-connect, the band's Disconnect, the
// reconnect after a compaction by clear; a sub-agent the plugin started carries the plugin's name too, but no load id, and is a sub-agent like any other: `raisedByPlugin`). Both are
// needed: without the origin check the plugin's own connects would be refused whenever they run in a sub-agent's loop.
export const SUBAGENT_CONNECT_REFUSAL =
  "A sub-agent connects no session: the session you work for already holds the card, and a connect from here would move it off what it holds. Do the card's work without connecting, and report back to the session that started you."

// the routes that move a session onto or off a plan or card: the connect route, and the plan route (`POST` holds a plan, `DELETE` leaves it) for `me` or for any one session id (a sub-agent knows its own from CLAUDE_CODE_SESSION_ID)
const MOVE_PATH = /^\/api\/plan-sessions\/(me\/connect|[^/]+\/plan)\/?(\?.*)?$/

type Origin = { origin: { plugin: string } }

const named = (v: unknown): boolean => typeof v === 'string' && v !== ''

const fromSubagent = (e: { agentId?: unknown }, next: Origin): boolean => subagentOf(e, next.origin) !== null

// the refusal for a sub-agent's `session_connect` that names a target or an assignment (`assignment_id` is a positive integer in the tool's schema: any value given names one);
// null when the call goes through (a main thread's, the plugin's own, a sub-agent's sign-in with no target)
export function subagentSessionConnectRefusal(e: { agentId?: unknown; target?: unknown; assignment_id?: unknown }, next: Origin): string | null {
  return fromSubagent(e, next) && (named(e.target) || (e.assignment_id !== undefined && e.assignment_id !== null)) ? SUBAGENT_CONNECT_REFUSAL : null
}

// the refusal for a sub-agent's `50arms_api` POST or DELETE to a route that moves the session, the same move by another door
export function subagentApiConnectRefusal(e: { agentId?: unknown; method?: unknown; path?: unknown }, next: Origin): string | null {
  const method = typeof e.method === 'string' ? e.method.toUpperCase() : ''
  const moves = (method === 'POST' || method === 'DELETE') && typeof e.path === 'string' && MOVE_PATH.test(e.path)
  return fromSubagent(e, next) && moves ? SUBAGENT_CONNECT_REFUSAL : null
}

import { validAppVersion } from '../context/app-version'
import { approvalRequestOf } from './approval'
import { ERROR_BODY_MAX, KEY_REVOKED_HALT, KEY_SUPERSEDED_HALT, SIGNED_OUT_MARK, SIGNED_OUT_PATTERN } from './config'

// What `$.mcp.call` rejects with, as the engine words it.

// The engine's rejection when the session has no such server or tool:
//   `<plugin>: $.mcp.call: no connected MCP tool "<tool>" on a server named "<server>"`
// (Claude Code 2.1.286). At session start it means the plugin's server has not connected yet.
const SERVER_NOT_CONNECTED = /\$\.mcp\.call: no connected MCP tool/

export function isServerNotConnected(message: string): boolean {
  return SERVER_NOT_CONNECTED.test(message)
}

export function mcpText(r: any): string {
  return (r?.content ?? []).map((b: any) => (b.type === 'text' ? b.text : '')).join('')
}

// the plan a session_connect answer says the session is on now: its `{ok: true, body: {session: {planId}}}` envelope (the tool's session is camelCase; GET /api/plan-sessions/me's own `session` is snake_case and is read in load.ts). Null for anything
// else: a refusal, an approval request, a leave (`session: {planId: null}`), text that is no envelope.
// the plan with its name (`session.planName`, '' when the answer has none): what the band names while the plugin's own
// reads are refused by auto mode's classifier and the model's own successful session_connect is all that is known of the plan.
export function connectedPlanOf(outcome: ToolOutcome): { id: number; name: string } | null {
  const session = outcome.ok ? outcome.body?.session : undefined
  return typeof session?.planId === 'number' ? { id: session.planId, name: typeof session.planName === 'string' ? session.planName : '' } : null
}

// the stand-alone card a session_connect answer says the session holds now (`session.cardId`, the card's own id, which can differ from the id the call typed: its case or board prefix); null for anything else (a refusal, a leave, a plan)
export function connectedCardOf(outcome: ToolOutcome): string | null {
  const cardId = outcome.ok ? outcome.body?.session?.cardId : undefined
  return typeof cardId === 'string' && cardId !== '' ? cardId : null
}

// A tool's result as 50arms_api and session_connect word it: JSON text `{ok, status, body}` (pretty-printed),
// where a server refusal is `ok: false` and is NEVER an error result. Only a thrown call is an error:
// argument validation, an outdated MCP, a 5xx. So an `isError` result carries plain text, and anything
// that is not an envelope is a failure here, never a success.
// `replyFile` and `replySha256`: the MCP sent 50arms_api's answer as a file (the call asked for one with `reply_to_file`, or the answer was over the MCP's 40,000-character inline limit: `{ok, status, reply_file: {path, sha256, ...}}` and no `body`); `body` is then undefined until a reader reads that file and checks it against the sha256.
// `appVersion`: the dashboard's app version, which the MCP copies from the `X-50Arms-Version` response header into the envelope's `app_version`; absent when the answer has none or a value that is no `major.minor.patch`.
// `role`: the session's role a connect reply carries beside its `body` (`connectReplyWithRole`), as the reply gave it; absent when the reply has none. `cardPoliciesError`: the reply's line saying why it left the card's policy parts out of `role`; absent when it did not.
export type ToolOutcome = { ok: boolean; status: number; body: any; replyFile?: string; replySha256?: string; appVersion?: string; role?: unknown; cardPoliciesError?: unknown }

// An MCP tool result's envelope: api() and the band's session_connect calls use it.
export function toolOutcome(r: any): ToolOutcome {
  if (r === null || r === undefined) return { ok: false, status: 0, body: { error: 'the tool answered no result' } }
  return textOutcome(mcpText(r), r.isError === true)
}

// The connect tool's result (`session_connect`). On a key the dashboard stopped accepting, it answers the MCP's access
// request (its `accessReply`: `approval_required` or `approval_pending` with a link and code), never the envelope and never the signed-out
// halt, so that answer reads here as signed out. Only from this tool: `request_permission` answers the same shape for a
// permission on a key that works, so the shared parser below never reads an approval as signed out.
export function connectToolOutcome(r: any): ToolOutcome {
  if (r !== null && r !== undefined && r.isError !== true && approvalRequestOf(mcpText(r), ['approval_required', 'approval_pending']) !== null) {
    return { ok: false, status: 0, body: { error: SIGNED_OUT_MARK } }
  }
  return toolOutcome(r)
}

// THE one parser of that envelope, from a result's text (`isError`: the call threw): toolOutcome, connectedPlanOf, and the model's own
// session_connect result as its tool.call hook sees it (whether its leave or move happened) all read it here.
export function textOutcome(text: string, isError: boolean): ToolOutcome {
  if (isError) return { ok: false, status: 0, body: { error: text } }
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, status: 0, body: { error: text } }
  }
  if (parsed === null || typeof parsed !== 'object' || typeof parsed.ok !== 'boolean') {
    return { ok: false, status: 0, body: { error: `the tool answered no {ok, status, body}: ${text.slice(0, ERROR_BODY_MAX)}` } }
  }
  const status = typeof parsed.status === 'number' ? parsed.status : 0
  const appVersion = validAppVersion(parsed.app_version)
  const version = appVersion === undefined ? {} : { appVersion }
  if (parsed.body === undefined && typeof parsed.reply_file?.path === 'string') {
    const sha = typeof parsed.reply_file.sha256 === 'string' ? { replySha256: parsed.reply_file.sha256 } : {}
    return { ok: parsed.ok, status, body: undefined, replyFile: parsed.reply_file.path, ...sha, ...version }
  }
  return { ok: parsed.ok, status, body: parsed.body, ...version, ...(parsed.role === undefined ? {} : { role: parsed.role }), ...(parsed.card_policies_error === undefined ? {} : { cardPoliciesError: parsed.card_policies_error }) }
}

// What a refusal says: the server's own message (or error), and for plan_mismatch which plan the
// session is really on.
export function refusalText(o: ToolOutcome): string {
  const b = o.body ?? {}
  const said = String(b.message ?? b.error ?? 'no detail')
  const real = b.error === 'plan_mismatch' && b.actual_plan ? ` (PLAN-${b.actual_plan.id} "${b.actual_plan.name}")` : ''
  return `${o.status || 'mcp'} ${said}${real}`
}

// whether a tool's outcome says the session holds no dashboard key (see SIGNED_OUT_PATTERN). The server answers it as an
// error result, which toolOutcome reads as status 0 with the text as the error; a failure with a real status that merely
// mentions signing in is a plain failure.
export function isSignedOut(o: ToolOutcome): boolean {
  return !o.ok && o.status === 0 && typeof o.body?.error === 'string' && SIGNED_OUT_PATTERN.test(o.body.error)
}

// What one of the session's own dashboard answers proves about its key, so a restart decides which session holds the work only on proof, never on a guess. `ended`: its platform MCP answered that the key has ended (an
// older MCP drops a key the dashboard refuses with 401 and answers its signed-out halt, KEY_LAPSED_HALT then SIGN_IN_HALT; a newer one answers its superseded
// halt), or the dashboard's own 401 `key_superseded` came through. `live`: the dashboard answered 2xx. Anything else proves nothing either way (`unknown`): a
// 503 `dashboard_unreachable` after the MCP's retries, a 5xx, a thrown call (not connected, an auto-mode classifier refusal), the MCP's outdated error, and a
// person's revoke halt, which ends the key but is no take-over.
export type KeyEnded = 'ended' | 'live' | 'unknown'
export function keyEndedOf(o: ToolOutcome): KeyEnded {
  if (o.ok && o.status >= 200 && o.status < 300) return 'live'
  if (isSignedOut(o)) return 'ended'
  if (!o.ok && o.status === 0 && typeof o.body?.error === 'string' && KEY_SUPERSEDED_HALT.test(o.body.error)) return 'ended'
  if (!o.ok && o.status === 401 && o.body?.error === 'key_superseded') return 'ended'
  return 'unknown'
}

// The agent gate. A session must hold a team agent before it reads a plan or a card, and two things say it holds none.
// The MCP's own halt: once `session_connect` answered that no agent can be signed in as, every other dashboard call answers that block as an
// error result (`{state, policies, ...}` as JSON, status 0) until a `session_connect` holds one. And the dashboard's own 403 for a
// session whose agent was released (the session ended and came back): the envelope's body is `{error, state, policies}`.
// The state when the outcome is either, else null.
export type AgentBlock = 'agent_needed' | 'agent_limit_reached' | 'agent_not_held'
const AGENT_BLOCKS: readonly string[] = ['agent_needed', 'agent_limit_reached', 'agent_not_held']
export function agentBlockOf(o: ToolOutcome): AgentBlock | null {
  return agentRefusalOf(o)?.state ?? null
}

// The agent gate's refusal itself, with the server's `instruction` and the cap it names: the same answer `agentBlockOf` reads the state from.
// CP-255: the words arrive as `policies[]` (`{key, text}`), never as an `instruction`, which a refusal need not carry
export type AgentRefusal = { state: AgentBlock; [field: string]: unknown }
export function agentRefusalOf(o: ToolOutcome): AgentRefusal | null {
  if (o.ok) return null
  let refusal: any
  if (o.status === 0) {
    if (typeof o.body?.error !== 'string') return null
    try {
      refusal = JSON.parse(o.body.error)
    } catch {
      return null
    }
  } else if (o.status === 403) {
    refusal = o.body
  } else {
    return null
  }
  if (refusal === null || typeof refusal !== 'object' || typeof refusal.state !== 'string') return null
  return AGENT_BLOCKS.includes(refusal.state) ? (refusal as AgentRefusal) : null
}

// who revoked the key, when the text is the MCP's stop halt for a key a person revoked (see KEY_REVOKED_HALT); null for
// any other text. Anchored at the start: nothing that merely quotes the sentence counts.
export function keyRevokedBy(text: string): string | null {
  return KEY_REVOKED_HALT.exec(text)?.[1] ?? null
}

// The same for a tool's outcome: the halt is an error result, so status 0 with the text as the error.
export function outcomeRevokedBy(o: ToolOutcome): string | null {
  return !o.ok && o.status === 0 && typeof o.body?.error === 'string' ? keyRevokedBy(o.body.error) : null
}

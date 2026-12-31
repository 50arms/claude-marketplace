import { approvalRequestOf } from './approval'
import type { ApprovalRequest } from './approval'
import { registrationOf } from './registration'
import type { MachineRegistration } from './registration'
import { keyRevokedBy, mcpText, refusalText, toolOutcome } from './mcp'

// what one `session_connect` answer means to the Sign in button, and what the person is told. The server's own
// words are written for the agent (it says "Do not retry unless they ask"), so nothing here passes them on: every
// message below is the person's, and a refusal shows at most the dashboard's own person-facing `display_message`. The answers are the dashboard MCP's: `{ state, ... }` while the session holds no
// key, the `{ ok, status, body }` envelope once it connects.
export type SignInStep =
  // a request is waiting for the person's approval (`request`: its page and code): show it, then call again (the call waits
  // for it). An answer that names no usable request is a `stop`, never a wait: the wait has no round limit, so a
  // call that answered at once with nothing to wait on must not be repeated.
  | { kind: 'waiting'; request: ApprovalRequest }
  // the machine has no registration yet: the band shows its link and code, and the registration watch waits for the person (there is no sign-in to wait on)
  | { kind: 'registration'; request: MachineRegistration }
  // the person denied the request (the model is told, the others are not)
  | { kind: 'denied' }
  // signed in (and on its plan again when one was asked for)
  | { kind: 'done' }
  // signed in, but the plan connect was refused: the view reloads and says where the session is
  | { kind: 'refused'; message: string }
  // a person revoked the key while signing in: nothing more to do, and the view reads the truth
  | { kind: 'revoked'; by: string }
  // signed in, but no team agent is free: the session proposes one itself and a person confirms it, so the model is told what to do (`noAgentInstruction`) and the person is shown nothing
  | { kind: 'agent_needed'; refusal: Record<string, unknown> }
  // nothing more to do. `signedIn`: the key exists and only a team agent is missing
  | { kind: 'stop'; message: string; signedIn?: true; refusal?: Record<string, unknown> }

// The answers that signed the session in but found no team agent for it
export const NO_AGENT_STATES: readonly string[] = ['agent_needed', 'agent_limit_reached']

// The person's words for the one no-agent state only a person can end: the cap on agent sessions is full. A missing agent is the session's own job (it proposes one), so it has no words for the person.
export const AGENT_LIMIT_TOAST = 'Signed in, but the agent session limit is reached: end another 50 Arms session, or ask a team admin to raise the limit.'

// What the model is told to do with no team agent when the answer carries no texts of its own
const NO_AGENT_FALLBACK: Record<string, string> = {
  agent_needed:
    'This session is signed in to 50 Arms, but no team agent is free for it. Propose one yourself now, without asking in chat: read the spec of `POST /api/team/agent-proposals`, call it with a first name and a short bio for yourself, follow what its answer says next, and give the person its link to confirm the proposed agent.',
  agent_limit_reached: 'This session is signed in to 50 Arms, but the agent session limit is reached, so it holds no team agent. Tell the person: they end another 50 Arms session or have the limit raised.',
}

// The texts of a refusal's `policies[]` (`{key, text}`), 50 Arms' own words on what to do, as one text; null when it carries none.
export function policyWords(refusal: Record<string, unknown>): string | null {
  const texts = Array.isArray(refusal.policies) ? refusal.policies.map((p: any) => (typeof p?.text === 'string' ? p.text.trim() : '')).filter((t: string) => t !== '') : []
  return texts.length > 0 ? texts.join('\n\n') : null
}

// What the model is told for a no-agent answer: the texts of its `policies[]` (50 Arms' own words), else the plugin's for its state. `instruction` is never read.
export function noAgentInstruction(refusal: Record<string, unknown>): string {
  const state = String(refusal.state)
  return policyWords(refusal) ?? NO_AGENT_FALLBACK[state] ?? state
}

const STOPPED: Record<string, string> = {
  rate_limited: 'Too many sign-in requests from this machine: wait a minute, then press Sign in again.',
  dashboard_outdated: 'This dashboard cannot approve sessions yet: it needs updating.',
  no_session_id: 'This session has no id, so it cannot sign in.',
  request_failed: 'Sign in could not be completed: try again in a moment.',
  request_refused: 'The dashboard refused the sign-in request.',
  agent_limit_reached: AGENT_LIMIT_TOAST,
}

// why the dashboard refused a sign-in request, in the person's words, by the refusal's code (the MCP's `request_refused`
// answer carries the dashboard's refusal `body`); a code not named here shows the dashboard's own `display_message`, which is
// written for a person, and only an answer with neither keeps the fixed line.
const REFUSED: Record<string, string> = {
  role_exceeds_owner: 'Your role on this team is too small to sign in an agent session: ask a team admin to give you the Member role or higher, then press Sign in again.',
  unknown_role: 'The dashboard does not know the role this session asked to sign in with.',
  claim_target_required: 'This dashboard needs a newer 50 Arms plugin: update the plugin, then press Sign in again.',
}

function refusedMessage(body: unknown): string {
  const refusal = body !== null && typeof body === 'object' ? (body as { error?: unknown; display_message?: unknown }) : {}
  if (typeof refusal.error === 'string' && refusal.error in REFUSED) return REFUSED[refusal.error]
  if (typeof refusal.display_message === 'string' && refusal.display_message.trim() !== '') return `${STOPPED.request_refused} ${refusal.display_message.trim()}`
  return STOPPED.request_refused
}

export function signInStep(result: any): SignInStep {
  const text = mcpText(result)
  const revokedBy = keyRevokedBy(text)
  if (revokedBy !== null) return { kind: 'revoked', by: revokedBy }
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'stop', message: 'Sign in failed: the answer could not be read.' }
  }
  if (parsed !== null && typeof parsed === 'object' && typeof parsed.state === 'string') {
    // a plan-less session_connect that holds a key answers the claim of its team agent (`agent_held`), not `signed_in`
    if (parsed.state === 'signed_in' || parsed.state === 'agent_held') return { kind: 'done' }
    if (parsed.state === 'denied') return { kind: 'denied' }
    const registration = registrationOf(text)
    if (registration !== null) return { kind: 'registration', request: registration }
    if (parsed.state === 'approval_required' || parsed.state === 'approval_pending') {
      const request = approvalRequestOf(text, [parsed.state])
      return request === null ? { kind: 'stop', message: 'Sign in failed: the approval request had no usable link.' } : { kind: 'waiting', request }
    }
    if (parsed.state === 'request_refused') return { kind: 'stop', message: refusedMessage(parsed.body) }
    if (parsed.state === 'agent_needed') return { kind: 'agent_needed', refusal: parsed }
    return { kind: 'stop', message: STOPPED[parsed.state] ?? `Sign in stopped (${parsed.state}).`, ...(NO_AGENT_STATES.includes(parsed.state) ? { signedIn: true as const, refusal: parsed } : {}) }
  }
  const outcome = toolOutcome(result)
  return outcome.ok ? { kind: 'done' } : { kind: 'refused', message: `Signed in, but the plan connect was refused: ${refusalText(outcome)}` }
}

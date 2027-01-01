import type { PermissionRequest } from '../../types'
import { approvalRequestOf } from './approval'
import type { ApprovalRequest } from './approval'
import { PROBLEM_GLYPH } from './config'
import { isSignedOut, outcomeRevokedBy } from './mcp'
import type { ToolOutcome } from './mcp'
import { guardedCallExpiredNote, permissionExpiredNote } from './notes'

// a `request_permission` call of the dashboard MCP. It answers at once, never waiting
// for the person:
//   { state: 'approval_required' | 'approval_pending', approvalUrl, confirmCode, instruction }
// `approval_pending` is a repeat call for a set already asked for. The page is `<dashboard>/connect/<publicId>` and the key's own
// claim route, `POST /api/permission-requests/<publicId>/claim`, answers `{status, granted}` with status one of
// pending | approved | claimed | denied | expired, and `granted` the subset the owner granted once approved (null otherwise). Its `refused_call`
// ({method, path}) is the call a refusal opened the request for, null for a request the model asked for with `request_permission`.
// A guarded call (an account, security, credential or approval action only a person may do) is asked for by its refusal too, but names no permission:
// its request has no `permissions`, and its approval answers `granted: null` with the call in `refused_call`.
// a request has no expiry clock: it stays open until the session that asked ends (its key revoked or lapsed), when
// the claim answers `expired`. Only the claim decides it, so an `expiresAt` in the answer is not read.

// the request's id, the last segment of its approval page (`<dashboard>/connect/<publicId>`); undefined when it has none.
export const publicIdOf = (url: string): string | undefined => new URL(url).pathname.split('/').filter(Boolean).pop()

// The request a `request_permission` answer carries, with the permissions the model asked for (its call's own argument),
// or null when the answer is anything else (a refusal, a halt, a malformed answer).
export function permissionRequestOf(text: string | undefined, asked: unknown): PermissionRequest | null {
  const approval = approvalRequestOf(text, ['approval_required', 'approval_pending'])
  if (approval === null) return null
  const publicId = publicIdOf(approval.url)
  if (!publicId) return null
  const permissions = Array.isArray(asked) ? asked.filter((p): p is string => typeof p === 'string') : []
  return { url: approval.url, code: approval.code, publicId, permissions }
}

// The request a refused `50arms_api` call opened, from the refusal's body: the dashboard opens a permission request by itself for a call refused for
// permissions the key's owner could grant, and names it as `permission_request` {publicId, approvalUrl, confirmCode, permissions, granted}. null for any
// other body, and for a request already granted as it opened (the refusal itself says the key holds the permissions now: nothing is left to wait on).
export function refusalPermissionRequestOf(body: unknown): PermissionRequest | null {
  const opened = (body as any)?.permission_request
  if (opened === null || typeof opened !== 'object' || opened.granted === true) return null
  const { publicId, approvalUrl, confirmCode, permissions } = opened
  if (![publicId, approvalUrl, confirmCode].every(v => typeof v === 'string' && v !== '')) return null
  return { url: approvalUrl, code: confirmCode, publicId, permissions: Array.isArray(permissions) ? permissions.filter((p: unknown): p is string => typeof p === 'string') : [] }
}

export const claimPath = (r: PermissionRequest) => `/api/permission-requests/${r.publicId}/claim`

// the claim's answer as the decision the model is told. `approved` (the first claim of a grant) and `claimed` (every
// later one, the MCP's own poll may claim first) are both `granted`, with the subset granted. Anything unreadable, an approval
// naming neither a grant nor a call included, is `unknown`: the request stays for the next poll. An approval with no grant that names its call is a
// guarded call's (`call-approved`).
export type ClaimDecision =
  | { kind: 'pending' }
  | { kind: 'granted'; granted: string[]; refusedCall: string | null }
  | { kind: 'call-approved'; refusedCall: string }
  | { kind: 'denied'; refusedCall: string | null }
  | { kind: 'expired' }
  | { kind: 'unknown' }

export function claimStatus(body: any): ClaimDecision {
  const status = body?.status
  if (status === 'pending' || status === 'expired') return { kind: status }
  const refusedCall = refusedCallOf(body?.refused_call)
  if (status === 'denied') return { kind: 'denied', refusedCall }
  if (status === 'approved' || status === 'claimed') {
    const granted = body.granted
    if (granted === null && refusedCall !== null) return { kind: 'call-approved', refusedCall }
    return Array.isArray(granted) && granted.every(p => typeof p === 'string') ? { kind: 'granted', granted, refusedCall } : { kind: 'unknown' }
  }
  return { kind: 'unknown' }
}

// the call a refusal opened the request for, as `<METHOD> <path>`; null when the answer names none (a request asked for with `request_permission`)
function refusedCallOf(call: any): string | null {
  return typeof call?.method === 'string' && call.method !== '' && typeof call?.path === 'string' && call.path !== '' ? `${call.method} ${call.path}` : null
}

// what one claim answer means for its request: `keep` it for the next poll, or `drop` it, telling the model `note`
// (null: told nothing). A key a person revoked is dropped untold: every tool already tells the session to stop, and "ask again"
// would contradict that. A lapsed key, or a request the dashboard no longer knows (404: gone, or this session holds another key
// now), is the session having ended: told as expired. Any other failure keeps the request.
export type Telling = { kind: 'note'; text: string } | { kind: 'event'; event: string; extra: Record<string, string> }
export type Settled = { kind: 'keep' } | { kind: 'drop'; telling: Telling | null }

// The bundle event a decision is told as: one per outcome whose wording differs, its slots the request's code and the lists as the person's decision made them.
// A grant of a request a refused call opened (`refusedCall`, `<METHOD> <path>`) names that call, and says nothing made it again; a denial or a grant of nothing reads the same for either kind.
export function decisionTelling(r: Pick<PermissionRequest, 'code' | 'permissions'>, granted: readonly string[] | null, refusedCall: string | null): Telling {
  const asked = r.permissions.join(', ')
  if (granted === null) return { kind: 'event', event: 'permission.denied', extra: { permission_code: r.code, permissions_asked: asked } }
  const notGranted = r.permissions.filter(p => !granted.includes(p))
  if (granted.length === 0) return { kind: 'event', event: 'permission.granted_none', extra: { permission_code: r.code, permissions_asked: asked } }
  const base = { permission_code: r.code, permissions_asked: asked, permissions_granted: granted.join(', ') }
  const extra = refusedCall === null ? base : { ...base, refused_call: refusedCall }
  if (notGranted.length === 0) return { kind: 'event', event: refusedCall === null ? 'permission.granted_all' : 'permission.refused_call_granted_all', extra }
  return { kind: 'event', event: refusedCall === null ? 'permission.granted_part' : 'permission.refused_call_granted_part', extra: { ...extra, permissions_not_granted: notGranted.join(', ') } }
}

// a guarded call's request is the one that asks for no permission
const isGuardedCall = (r: Pick<PermissionRequest, 'permissions'>): boolean => r.permissions.length === 0

// The bundle event the decision on a guarded call is told as: it names the call, since the request names no permission.
const guardedCallTelling = (r: Pick<PermissionRequest, 'code'>, event: 'permission.guarded_call_approved' | 'permission.guarded_call_denied', refusedCall: string): Telling =>
  ({ kind: 'event', event, extra: { permission_code: r.code, refused_call: refusedCall } })

const KEEP: Settled = { kind: 'keep' }
const drop = (telling: Telling | null): Settled => ({ kind: 'drop', telling })
const expired = (r: PermissionRequest): Settled => drop({ kind: 'note', text: isGuardedCall(r) ? guardedCallExpiredNote(r.code) : permissionExpiredNote(r) })

export function settle(r: PermissionRequest, out: ToolOutcome): Settled {
  if (outcomeRevokedBy(out) !== null) return drop(null)
  if (out.status === 404 || isSignedOut(out)) return expired(r)
  if (!out.ok) return KEEP
  const decision = claimStatus(out.body)
  if (decision.kind === 'granted') return drop(decisionTelling(r, decision.granted, decision.refusedCall))
  if (decision.kind === 'call-approved') return drop(guardedCallTelling(r, 'permission.guarded_call_approved', decision.refusedCall))
  if (decision.kind === 'denied') return drop(isGuardedCall(r) && decision.refusedCall !== null ? guardedCallTelling(r, 'permission.guarded_call_denied', decision.refusedCall) : decisionTelling(r, null, null))
  if (decision.kind === 'expired') return expired(r)
  return KEEP
}

export function permissionBadge(n: number): string {
  return n === 0 ? '' : `${PROBLEM_GLYPH} ${n} permission request${n === 1 ? '' : 's'}`
}

// The approval toast's request, carrying what was asked for.
export const asApproval = (r: PermissionRequest): ApprovalRequest => ({ url: r.url, code: r.code, permissions: r.permissions })

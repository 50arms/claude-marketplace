// The permission prompts a session has open and the one report 50 Arms is owed about them (pure; every `$` call is in register.tsx).
//
// A permission prompt is Claude Code asking a person to allow a tool call before it runs; the session stands still until someone answers. The plugin hears one open (the engine's permission request
// event, which fires only for a call held for its person) and hears it end by the call's run, its end, a refusal, an interrupt or its turn's end. It keeps each open prompt by agent context and tool
// name: the permission request event names no call id, so a run or an end settles the OLDEST open prompt of the same agent and tool, which is the order a person answers them in.
//
// 50 Arms is told one thing: since when the session's oldest open prompt has been waiting (null when none), and only once that prompt has stayed open PROMPT_REPORT_AFTER_MS, so a prompt answered at
// once is never reported. The report is kept until 50 Arms takes it or a newer one replaces it.

import type { PromptState } from '../../types'

export type { PromptState }
export const PERMISSION_PROMPT_PATH = '/api/plan-sessions/me/permission-prompt'
export const PROMPT_REPORT_AFTER_MS = 10_000
export const PROMPT_RETRY_MS = 5_000
export const PROMPT_RETRY_MAX_MS = 60_000
// the bundle event whose text, while the session's person has the setting on, is the reason a prompt is refused at once
export const REFUSED_EVENT = 'permission_prompt.refused'

export type PromptReport = NonNullable<PromptState['pending']>
export type OpenPrompt = PromptState['open'][number]

export const NO_PROMPTS: PromptState = { open: [], wanted: null, lastAt: 0, pending: null, tries: 0 }

export const opened = (s: PromptState, key: string, tool: string, at: number): PromptState => ({ ...s, open: [...s.open, { key, tool, at }] })

// one answered prompt: the oldest of that agent and tool
export function settled(s: PromptState, key: string, tool: string): PromptState {
  const i = s.open.findIndex(p => p.key === key && p.tool === tool)
  return i === -1 ? s : { ...s, open: s.open.filter((_, n) => n !== i) }
}

export const agentEnded = (s: PromptState, key: string): PromptState => (s.open.some(p => p.key === key) ? { ...s, open: s.open.filter(p => p.key !== key) } : s)

export const allEnded = (s: PromptState): PromptState => (s.open.length === 0 ? s : { ...s, open: [] })

const oldest = (s: PromptState): OpenPrompt | null => s.open.reduce<OpenPrompt | null>((a, p) => (a === null || p.at < a.at ? p : a), null)

// when the oldest open prompt has waited long enough to be reported, else null
export function sinceOf(s: PromptState, now: number): number | null {
  const first = oldest(s)
  return first !== null && now - first.at >= PROMPT_REPORT_AFTER_MS ? first.at : null
}

// how long until the oldest open prompt is due to be reported; null when none is open or it is due already
export function dueIn(s: PromptState, now: number): number | null {
  const first = oldest(s)
  if (first === null) return null
  const left = first.at + PROMPT_REPORT_AFTER_MS - now
  return left > 0 ? left : null
}

// A decision: report what is true now. Nothing changes while it equals what was last reported, unless `force` (a session start reports "none" whatever 50 Arms holds from before).
export function decided(s: PromptState, now: number, force: boolean): PromptState {
  const since = sinceOf(s, now)
  if (!force && s.wanted !== null && s.wanted.since === since) return s
  // nothing was ever reported and none is open: 50 Arms holds none either, so there is nothing to say (a session start says it, forced)
  if (!force && s.wanted === null && since === null) return { ...s, wanted: { since: null } }
  const reportedAt = Math.max(now, s.lastAt + 1)
  return { ...s, wanted: { since }, lastAt: reportedAt, pending: { openSince: since, reportedAt }, tries: 0 }
}

export const bodyOf = (r: PromptReport): { open_since: string | null; reported_at: string } => ({ open_since: r.openSince === null ? null : new Date(r.openSince).toISOString(), reported_at: new Date(r.reportedAt).toISOString() })

// the send of `r` ended: 50 Arms took it (or answered `stale`), so it is owed no more, unless a newer report replaced it meanwhile
export const delivered = (s: PromptState, r: PromptReport): PromptState => (s.pending !== null && s.pending.reportedAt === r.reportedAt ? { ...s, pending: null, tries: 0 } : s)

export const failedSend = (s: PromptState, r: PromptReport): PromptState => (s.pending !== null && s.pending.reportedAt === r.reportedAt ? { ...s, tries: s.tries + 1 } : s)

// whether 50 Arms refused a report for good, so no retry changes the answer: a 4xx, save a timeout (408), a rate limit (429) and the 409 that says another write held the session's record and nothing was saved
export const isFinalRefusal = (status: number, error: unknown): boolean => status >= 400 && status < 500 && status !== 408 && status !== 429 && !(status === 409 && error === 'write_busy')

export const retryDelay = (tries: number): number => Math.min(PROMPT_RETRY_MS * 2 ** Math.max(tries - 1, 0), PROMPT_RETRY_MAX_MS)

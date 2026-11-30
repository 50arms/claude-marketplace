// The Stop check. An orchestrating session's stop is blocked once while it has work it can act on now. The plugin decides nothing about what that work is:
// 50 Arms calculates it (its one calculation of a session's actionable work, DX-8592) and answers it on one route (DX-8593), so the Stop check, the idle
// nudge and the connect briefing never tell a session different things. Pure: register.tsx makes the one read and asks this function what the answer means.

// `GET` answers `{state, items, text}` for the calling session. The read stamps nothing: it neither ends the session's pause nor resets its idle clock.
export const ACTIONABLE_WORK_PATH = '/api/plan-sessions/me/actionable-work'

// The read answers within this, or the stop is allowed with one line: a stop never waits on a hung dashboard.
export const STOP_CHECK_DEADLINE_MS = 8_000

// `work`: the session has items and `text` is the wording to block with. Every other state allows the stop: `none` (nothing to act on), `settling` (a
// sub-agent just started and has not named its card), `paused` (the session is paused), `no_scope` (it holds no live plan or card).
const QUIET_STATES = ['none', 'settling', 'paused', 'no_scope']

export type StopRead = { kind: 'block'; text: string } | { kind: 'allow' } | { kind: 'failed'; reason: string }

// What one answer means: a block on `work` with its text, an allowed stop on every other known state, a failure on anything it cannot read. A state it does
// not know is a failure, never a guess in either direction.
export function stopCheckOf(body: unknown): StopRead {
  const b = body as { state?: unknown; text?: unknown } | null
  if (b === null || typeof b !== 'object' || typeof b.state !== 'string') return { kind: 'failed', reason: `bad_response: GET ${ACTIONABLE_WORK_PATH} answered no state` }
  if (b.state === 'work') {
    if (typeof b.text !== 'string' || b.text.trim() === '') return { kind: 'failed', reason: `bad_response: GET ${ACTIONABLE_WORK_PATH} answered the work state with no text` }
    return { kind: 'block', text: b.text }
  }
  if (QUIET_STATES.includes(b.state)) return { kind: 'allow' }
  return { kind: 'failed', reason: `bad_response: GET ${ACTIONABLE_WORK_PATH} answered the unknown state ${JSON.stringify(b.state).slice(0, 40)}` }
}

// The one line a failed read shows: the stop is allowed, and why the check could not run.
export function skippedLine(reason: string): string {
  return `50 Arms stop check skipped (the stop is allowed): ${reason}`
}

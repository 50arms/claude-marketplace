import type { PlanView } from '../../types'
import { isServerNotConnected } from './mcp'

// CP-187 (DEC-3801): the one start-up state model. While a desktop session starts, the plugin's MCP tools, the desktop app's record of the session and the
// first dashboard answer come up at different moments. A call that meets a step not up yet WAITS for it (`whenStepUp`, deadline STARTUP_DEADLINE_MS) and the
// band says what it waits for; only a step still down at the deadline is a failure: the band turns red with the fix (STARTUP_FAILURE_LINE) and ONE toast says
// the same words. Pure: no `$` crosses an import (`claude plugin validate`); register.tsx wires the clock and the atom.

// in the order they come up: the plugin's own MCP server, the desktop app's state for this session, the dashboard's first answer
export type StartupStep = 'mcp' | 'session' | 'dashboard'
// the steps a call waits on and that fail at the deadline; the dashboard's own wait is the plan load's deadline (LOAD_DEADLINE_MS), its failure the view's `load-failed`
export type FailableStep = Exclude<StartupStep, 'dashboard'>

// how long a call waits for a step before it fails (the plugin MCP server's own start limit is 30 s)
export const STARTUP_DEADLINE_MS = 35_000
// how often a waiting call looks again
export const STARTUP_POLL_MS = 1_000
// An event-relay fault raised inside this window of a session start is held, then told if it is still true after it (operator, 2026-10-22: a relay fault
// reaches the person as a toast; CP-187 holds that toast only while the session is still starting).
export const EVENTS_TOAST_GRACE_MS = 10_000

// the band's words: `waiting for <words>…`
export const STEP_WORDS: Record<StartupStep, string> = {
  mcp: 'MCP tools',
  session: 'the session',
  dashboard: 'the dashboard',
}

// What a step still down at the deadline says, on the band's second line and in the one toast: what failed and the next step.
export const STARTUP_FAILURE_LINE: Record<FailableStep, string> = {
  mcp: `The 50 Arms MCP tools did not connect within ${STARTUP_DEADLINE_MS / 1000}s. Restart the session; if it keeps failing, check /mcp.`,
  session: `Claude desktop did not report this session within ${STARTUP_DEADLINE_MS / 1000}s, so the thread title cannot be set. Restart the session.`,
}

// The desktop app refuses every tool call of a session it holds no state for yet (Claude desktop 6.28899.6.0, EV-389 · B8).
const SESSION_STATE_UNAVAILABLE = /Session state unavailable/

// Which step a failed call's words say is not up yet; null for any other failure (a real one, never waited for).
export function notReadyStep(message: string): FailableStep | null {
  if (isServerNotConnected(message)) return 'mcp'
  if (SESSION_STATE_UNAVAILABLE.test(message)) return 'session'
  return null
}

// What the session's start-up knows beyond the loaded view (a stored atom): the step a call waits on, and the step that failed. The view stays the dashboard's.
export type StartupState = { waiting: FailableStep | null; failed: FailableStep | null }
export const STARTUP_IDLE: StartupState = { waiting: null, failed: null }

// The view the band draws: the view with the start-up state laid over it. A failed step is red whatever else the view says; a waiting step names itself
// on a view that has no failure of its own.
export function startupView(v: PlanView, s: StartupState): PlanView {
  if (s.failed !== null) return { ...v, phase: 'start-failed', waitingFor: s.failed, error: STARTUP_FAILURE_LINE[s.failed] }
  if (s.waiting !== null && (v.phase === 'ready' || v.phase === 'loading')) return { ...v, waitingFor: s.waiting }
  return v
}

// Whether the start-up window is still open: a load that finds the MCP server not connected inside it is `starting`, past it `unreachable`.
export function startupOpen(now: number, startedAt: number | null): boolean {
  return startedAt !== null && now - startedAt < STARTUP_DEADLINE_MS
}

// thrown by `whenStepUp` once the step is still down at the deadline; its message is the band's line, so the one toast and the band say the same words
export class StartupFailure extends Error {
  constructor(readonly step: FailableStep) {
    super(STARTUP_FAILURE_LINE[step])
  }
}

export type StartupDeps = {
  sleep: (ms: number) => Promise<void>
  now: () => Promise<number>
  // the call is waiting on this step / it is up / it failed at the deadline (the caller stores it; `failed` tells the person once)
  waiting: (step: FailableStep) => Promise<void>
  up: (step: FailableStep) => Promise<void>
  failed: (step: FailableStep) => Promise<void>
}

// Runs `attempt` until it answers. A failure whose words say `step` is not up yet waits STARTUP_POLL_MS and tries again, until `deadlineAt` (default: the
// deadline from this call's first attempt), then fails as a StartupFailure. Any other failure is thrown at once.
export async function whenStepUp<T>(deps: StartupDeps, step: FailableStep, attempt: () => Promise<T>, deadlineAt?: number): Promise<T> {
  const until = deadlineAt ?? (await deps.now()) + STARTUP_DEADLINE_MS
  for (;;) {
    try {
      const got = await attempt()
      await deps.up(step)
      return got
    } catch (err: any) {
      if (notReadyStep(String(err?.message ?? err)) !== step) throw err
      if ((await deps.now()) >= until) {
        await deps.failed(step)
        throw new StartupFailure(step)
      }
      await deps.waiting(step)
      await deps.sleep(STARTUP_POLL_MS)
    }
  }
}

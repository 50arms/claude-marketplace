import type { PlanView } from '../../types'
import { LOAD_DEADLINE_MS } from './config'
import { isServerNotConnected } from './mcp'

// the one start-up state model, and the ONE owner of every start-up step. While a desktop session starts, the plugin's MCP tools, the desktop
// app's record of the session, the first dashboard answer and the sign-in come up at different moments. A call that meets a step not up yet WAITS for it
// (`control.whenUp`, deadline STARTUP_DEADLINE_MS) and the band says what it waits for; only a step still down at the deadline is a failure: the band turns red with the
// fix (STARTUP_FAILURE_LINE) and ONE toast says the same words. The state is a stored atom (`StartupState`); every writer goes through `startupControl`, so a step has
// one record whoever reports it (a load, a call, a sign-in). Pure: no `$` crosses an import (`claude plugin validate`); register.tsx hands in the atom and the clock as `StartupIo`.

// in the order they come up: the plugin's own MCP server, the desktop app's state for this session, the dashboard's first answer, the sign-in
export type StartupStep = 'mcp' | 'session' | 'dashboard' | 'sign-in'
export const STARTUP_STEPS: readonly StartupStep[] = ['mcp', 'session', 'dashboard', 'sign-in']
// the steps that fail at a deadline. The sign-in has none: a person approves it, however long that takes, and its own refusals are told as they always were.
export type FailableStep = Exclude<StartupStep, 'sign-in'>

// how long a call waits for a step before it fails: one deadline for the plan load too (the plugin MCP server's own start limit is 30 s)
export const STARTUP_DEADLINE_MS = LOAD_DEADLINE_MS
// how often a waiting call looks again
export const STARTUP_POLL_MS = 1_000
// An event-relay fault raised inside this window of a session start is held, then told if it is still true after it (operator, 2026-10-22: a relay fault
// reaches the person as a toast; the start-up holds that toast only while the session is still starting).
export const EVENTS_TOAST_GRACE_MS = 10_000

// the band's words for a step: `waiting for <words>…`, `<words> did not come up`
export const STEP_WORDS: Record<StartupStep, string> = {
  mcp: 'MCP tools',
  session: 'the session',
  dashboard: 'the dashboard',
  'sign-in': 'sign-in',
}

// What a step still down at the deadline says, on the band's second line and in the one toast: what failed and the next step.
export const STARTUP_FAILURE_LINE: Record<FailableStep, string> = {
  mcp: `The 50 Arms MCP tools did not connect within ${STARTUP_DEADLINE_MS / 1000}s. Open /mcp and reconnect the 50 Arms server there.`,
  session: `Claude desktop did not report this session within ${STARTUP_DEADLINE_MS / 1000}s, so the thread title is not set yet. It is set once the app reports the session.`,
  dashboard: `The 50 Arms dashboard did not answer within ${STARTUP_DEADLINE_MS / 1000}s. Check your connection and the dashboard, then run /50arms-plan to load it again.`,
}

// The desktop app refuses every tool call of a session it holds no state for yet (Claude desktop 6.28899.6.0, EV-389 · B8).
const SESSION_STATE_UNAVAILABLE = /Session state unavailable/

// Which step a failed call's words say is not up yet; null for any other failure (a real one, never waited for).
export function notReadyStep(message: string): FailableStep | null {
  if (isServerNotConnected(message)) return 'mcp'
  if (SESSION_STATE_UNAVAILABLE.test(message)) return 'session'
  return null
}

// The stored record. `startedAt`: when this session's start ran (null before one: no window open). `waiting`/`failed`: the steps not up yet and the ones still down at
// their deadline, each in STARTUP_STEPS order. `over`: every step has been up once, so a later fault of the MCP server is the runtime's, not the start-up's.
export type StartupState = { startedAt: number | null; waiting: StartupStep[]; failed: FailableStep[]; over: boolean }
export const STARTUP_IDLE: StartupState = { startedAt: null, waiting: [], failed: [], over: false }

const inOrder = <T extends StartupStep>(steps: T[]): T[] => STARTUP_STEPS.filter((s): s is T => steps.includes(s as T))

// a session start: the first dashboard answer is what it waits for (the MCP tools and the rest join as a call meets them not up)
export const startupBegun = (now: number): StartupState => ({ startedAt: now, waiting: ['dashboard'], failed: [], over: false })

// (a sign-in after the start-up is over is the runtime's, not a step the band waits for)
export const stepWaiting = (s: StartupState, step: StartupStep): StartupState => (s.waiting.includes(step) || s.failed.includes(step as FailableStep) || (step === 'sign-in' && s.over) ? s : { ...s, waiting: inOrder([...s.waiting, step]) })

export function stepUp(s: StartupState, step: StartupStep): StartupState {
  if (!s.waiting.includes(step) && !s.failed.includes(step as FailableStep)) return s
  const waiting = s.waiting.filter(x => x !== step)
  const failed = s.failed.filter(x => x !== step)
  return { ...s, waiting, failed, over: s.over || (waiting.length === 0 && failed.length === 0) }
}

// a call that met a different, real failure: it no longer waits on the step, which is not proven up either
export const stepIdle = (s: StartupState, step: StartupStep): StartupState => (s.waiting.includes(step) ? { ...s, waiting: s.waiting.filter(x => x !== step) } : s)

export const stepFailed = (s: StartupState, step: FailableStep): StartupState => (s.failed.includes(step) ? s : { ...s, waiting: s.waiting.filter(x => x !== step), failed: inOrder([...s.failed, step]) })

// Whether the start-up window is still open: a step not up yet inside it is waited for, past it is failed.
export function startupOpen(now: number, startedAt: number | null): boolean {
  return startedAt !== null && now - startedAt < STARTUP_DEADLINE_MS
}

// Nothing the start-up is still waiting for: no step but the sign-in is waiting, or the window has closed (what is left is failed).
// (the sign-in never holds the start-up: a person approves it, with no deadline.)
export const startupSettled = (s: StartupState, now: number): boolean => s.waiting.every(step => step === 'sign-in') || !startupOpen(now, s.startedAt)

// What a load says about the steps. The plugin's MCP server not connected is the MCP step not up yet (inside the window; failed past it, once the start-up is not over);
// any other answer proves the MCP server and the dashboard are up.
export function afterLoad(s: StartupState, phase: PlanView['phase'], now: number): StartupState {
  if (phase !== 'unreachable') return stepUp(stepUp(s, 'mcp'), 'dashboard')
  if (s.over) return s
  if (startupOpen(now, s.startedAt)) return stepWaiting(s, 'mcp')
  // past the window the step fails only if something was waiting on it: a server not connected with nothing waiting is the view's Disconnected, as on main
  return s.waiting.includes('mcp') ? stepFailed(s, 'mcp') : s
}

// What the band says about the start-up: the earliest step down at its deadline, else the earliest step still waited for; null when every step is up.
export type StartupStatus = { step: StartupStep; state: 'waiting' | 'failed' }
export function startupStatus(s: StartupState): StartupStatus | null {
  const failed = s.failed[0]
  if (failed !== undefined) return { step: failed, state: 'failed' }
  const waiting = s.waiting[0]
  return waiting === undefined ? null : { step: waiting, state: 'waiting' }
}

// A waiting step names itself only on a view with no state of its own to say (a failed step is shown whatever the view says).
const WAITING_SHOWN_ON: ReadonlyArray<PlanView['phase']> = ['loading', 'ready', 'unreachable']
export function shownStatus(v: PlanView, s: StartupState): StartupStatus | null {
  const status = startupStatus(s)
  if (status === null || status.state === 'failed') return status
  return WAITING_SHOWN_ON.includes(v.phase) ? status : null
}

// thrown by `whenUp` once the step is still down at the deadline; its message is the band's line, so the one toast and the band say the same words
export class StartupFailure extends Error {
  constructor(readonly step: FailableStep) {
    super(STARTUP_FAILURE_LINE[step])
  }
}

// What the controller needs from the plugin: the stored atom, the clock and the toast.
export type StartupIo = {
  read: () => Promise<StartupState>
  update: (change: (cur: StartupState) => StartupState) => Promise<unknown>
  toast: (text: string) => void
  sleep: (ms: number) => Promise<void>
  now: () => Promise<number>
}

export function startupControl(io: StartupIo) {
  // one change of the record; a step it newly fails is told ONCE, in the band's words (the toast follows the record, so no two writers can both tell it)
  async function apply(change: (cur: StartupState) => StartupState): Promise<void> {
    let told: FailableStep[] = []
    await io.update(cur => {
      const next = change(cur)
      told = next.failed.filter(step => !cur.failed.includes(step))
      return next
    })
    for (const step of told) io.toast(STARTUP_FAILURE_LINE[step])
  }
  const ctl = {
    begin: async () => {
      const now = await io.now()
      await apply(() => startupBegun(now))
    },
    waiting: (step: StartupStep) => apply(cur => stepWaiting(cur, step)),
    up: (step: StartupStep) => apply(cur => stepUp(cur, step)),
    idle: (step: StartupStep) => apply(cur => stepIdle(cur, step)),
    failed: (step: FailableStep) => apply(cur => stepFailed(cur, step)),
    afterLoad: async (phase: PlanView['phase']) => {
      const now = await io.now()
      await apply(cur => afterLoad(cur, phase, now))
    },
    isWaiting: async (step: StartupStep) => (await io.read()).waiting.includes(step),
    // Runs `attempt` until it answers. A failure whose words say `step` is not up yet waits STARTUP_POLL_MS and tries again, until `deadlineAt` (default: the deadline
    // from this call's first attempt), then fails as a StartupFailure. Any other failure is thrown at once.
    whenUp: async <T>(step: FailableStep, attempt: () => Promise<T>, deadlineAt?: number): Promise<T> => {
      const until = deadlineAt ?? (await io.now()) + STARTUP_DEADLINE_MS
      for (;;) {
        try {
          const got = await attempt()
          await ctl.up(step)
          return got
        } catch (err: any) {
          if (notReadyStep(String(err?.message ?? err)) !== step) {
            await ctl.idle(step)
            throw err
          }
          if ((await io.now()) >= until) {
            await ctl.failed(step)
            throw new StartupFailure(step)
          }
          await ctl.waiting(step)
          await io.sleep(STARTUP_POLL_MS)
        }
      }
    },
    // `attempt`, waited for through `whenUp` while the start-up window is open (to the window's end). Past it the call is made once and a failure leaves the record alone (it is the
    // caller's own action to tell), but a success still marks the step up, so a step that failed at the deadline is cleared by the first call that works after it.
    // `backgroundTask`: the call is the plugin's own work, never a person's press. Past the window the step's own not-ready refusal, once its failure is told, is then that same failure again: it
    // is thrown as the StartupFailure `detach` drops, never a second toast. A person's press keeps its refusal, so its own failure toast stays.
    whenUpInWindow: async <T>(step: FailableStep, attempt: () => Promise<T>, backgroundTask = false): Promise<T> => {
      const { startedAt } = await io.read()
      if (startedAt !== null && startupOpen(await io.now(), startedAt)) return ctl.whenUp(step, attempt, startedAt + STARTUP_DEADLINE_MS)
      try {
        const got = await attempt()
        await ctl.up(step)
        return got
      } catch (err: any) {
        if (backgroundTask && notReadyStep(String(err?.message ?? err)) === step && (await io.read()).failed.includes(step)) throw new StartupFailure(step)
        throw err
      }
    },
    // Waits until nothing is waited for or the window has closed: a step that reports a not-ready-yet fault asks this before it tells the person.
    untilSettled: async (): Promise<void> => {
      while (!startupSettled(await io.read(), await io.now())) await io.sleep(STARTUP_POLL_MS)
    },
    settled: async (): Promise<boolean> => startupSettled(await io.read(), await io.now()),
    // how long is left of the event-relay toast's grace period (0 or less: told at once)
    graceLeft: async (): Promise<number> => {
      const { startedAt } = await io.read()
      return startedAt === null ? 0 : startedAt + EVENTS_TOAST_GRACE_MS - (await io.now())
    },
  }
  return ctl
}

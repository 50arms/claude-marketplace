// The update of a desktop session onto a new version, in place. Pure: no `$`, no clock, no files. register.tsx gathers the facts, hands them here and does what comes back.
//
// Why. A session starts its platform MCP server once; after a release raises the floor the dashboard lists the session as behind ("Upgrade required") and refuses that
// server's calls to a raised endpoint (426 `mcp_outdated`) until the session runs a newer one. The session is updated where it stands, never replaced by a copy:
//   1. update: the newest plugin and platform MCP are installed in the background (scripts/update-for-restart.mjs), and the desktop app loads the installed plugin into the session;
//      only then is `waiting` reported, which is what makes 50 Arms order the agent to compact: a compaction before the plugin is loaded cannot do the update. A load the app missed
//      is asked for again (below, loadMissed), and an install that failed, or got a server older than the required version (installedServerFailure), is tried again by the session
//      itself (afterFailure). The agent goes on working, and nobody is asked anything.
//   2. At the main agent's next compaction (its ready's, Claude Code's own or the person's), or the clear the agent or the ready list chose: step `server` replaces the session's server, then step
//      `compact` runs the compaction or clear, and `done` follows once it came back. Whatever goes wrong, the compaction or clear still runs.
// Every step is reported to the dashboard's progress route (the "Upgrade required" toast shows it). A session that waits for its next compaction shows as `waiting`, however
// long that takes, never as failed.
//
// A step that fails is judged from the session's state now, never from the failure alone (failureOutcome): a session whose own row says it runs the versions it must has no
// error and its update ends `done`; a behind session that an automatic step can still move on has no error either. A failed server step or compaction of such a session is
// reported with its code first and then goes back to `waiting` for its next compaction, so 50 Arms keeps why the update still waits; a failed install waits for the session's
// own next try. Only a behind session that no automatic step can move on stays reported failed; the session itself is told what went wrong. Where a compaction would summarise
// that away, or comes before the agent reads anything, the words are kept (OwedReason) and told with the first prompt or tool result after it.
//
// The server step: the new version is started once as a check (scripts/check-server-start.mjs); then the session's OWN server alone is ended with SIGKILL after the proof that it
// descends from this session's engine (scripts/lib/own-server.mjs); Claude Code starts the server again by itself for the next call, through the fixed start entry
// (plugin.json), whose start script runs the launcher of the plugin version the session runs (it finds that folder in the session's root file, below).
//
// The root file (`<CLAUDE_PLUGIN_DATA>/session-roots/<session id>`, one line `{root, writer}`) is how the start script finds the plugin folder the session runs: the hooks module
// writes it at every load, whenever the session's id changes, and right before the server is ended; the start script skips a file whose writer (the engine's pid) has ended.

import type { OutdatedStop, StepFailure, UpdateFailureReport, UpdateHold, UpdateRun, UpdateStep } from '../../types'
import { COMPACTION_READY_PATH } from '../worker-core'

export type { StepFailure, UpdateHold, UpdateRun, UpdateStep }

// The steps in the order they run, named as the dashboard's progress route names them.
export const UPDATE_STEPS: readonly UpdateStep[] = ['update', 'waiting', 'server', 'compact', 'done']

// The bundle event 50 Arms tells the agent its update is ready with, and the slots the plugin fills of it: the route the agent says ready on and the label of the notice. Told for a
// session whose platform MCP server the dashboard's event stream refused, which cannot hear the dashboard's own request to compact for the update.
export const UPDATE_READY_EVENT = 'session.update_ready'
export const UPDATE_READY_SLOTS = { ready_path: COMPACTION_READY_PATH, notice_label: ' Session update ready:' }

// The reason key of an event relay stopped because the session's platform MCP server is outdated: the server's own for one below the event stream's version floor, and the plugin's for one
// whose answers or arguments are older than the plugin (relay/answer.ts).
export const MCP_OUTDATED_REASON = 'mcp_outdated'

// The server's other stop reasons whose own fix is a restart of the session: each is a fault of the running server process, which the update replaces.
export const SERVER_RESTART_REASONS: readonly string[] = ['credential_mismatch', 'relay_failed']

// Whether the install finished and the update waits for the session's next compaction: the one state a notice that it is ready is told in. A fault met while it waits (`failed`) changes
// nothing about that: the compaction is still to come.
export const updateWaits = (run: UpdateRun | null): boolean => run !== null && run.step === 'waiting' && !run.busy

// Whether the plugin may order the agent to compact for the waiting update: not for UPDATE_ORDER_PAUSE_MS after a compaction that left the same installed versions waiting, or a session
// whose update cannot go through would compact on every turn. The dashboard holds its own order back the same way.
export function updateOrderDue(run: UpdateRun | null, now: number): boolean {
  if (run === null || !updateWaits(run)) return false
  const tried = run.tried
  if (!tried || now >= tried.at + UPDATE_ORDER_PAUSE_MS) return true
  return tried.installed?.plugin !== run.installed?.plugin || tried.installed?.platform_mcp !== run.installed?.platform_mcp
}

// Whether the agent is still owed the notice that its update is ready, after the event stream stopped for its server: not told yet, or a compaction since left the update waiting.
export const owesNotice = (run: UpdateRun | null, stop: OutdatedStop | null): boolean => stop !== null && !stop.told && updateWaits(run)

// Whether the session's update in place is still to be applied: its install is on its way (it ends in `waiting`), it waits for the next compaction, or the server is being replaced. An
// install or a replacement that failed and has no try left is not: no update is coming.
export const updateUnderWay = (run: UpdateRun | null): boolean => run !== null && (run.step === 'waiting' || ((run.step === 'update' || run.step === 'server') && (run.failed === null || retryDue(run) !== null)))

// Whether an update not done yet has no step working on it: it waits, or its last step failed.
export const standsStill = (run: UpdateRun | null): boolean => run !== null && run.step !== 'done' && !run.busy

// What a message names as the fix while the update is under way, in place of a restart, a new session or a reverted release: a running session updates in place and in no other way.
export const UPDATE_FIX = "this session's update is applied at its next compaction"

// The detail of a restart notice's stop holds, for each earlier session it could not ask about, `<reason>: <what failed>. Fix: <fix>.`, joined by ` | `. A fix that is a restart
// (SERVER_RESTART_REASONS) is the update's while one is under way.
const RESTART_FIXES = new RegExp(`\\b((?:${SERVER_RESTART_REASONS.join('|')}): .*?) Fix: .*?(?= \\| |$)`, 'gs')
export const detailFor = (underWay: boolean, detail: string): string => (underWay ? detail.replace(RESTART_FIXES, `$1 Fix: ${UPDATE_FIX}.`) : detail)

// The one rule of every message whose fix is a newer plugin or a new platform MCP server: `fix` is what the person does in a session with no update under way.
export const fixFor = (underWay: boolean, fix: string): string => (underWay ? UPDATE_FIX : fix)

export const PROGRESS_PATH = '/api/session-restart-progress'
export const SESSION_SELF_PATH = '/api/plan-sessions/me'
// a progress report that gets no answer holds up nothing: each has this limit
export const REPORT_TIMEOUT_MS = 20_000
// One read an update step waits for through the session's own server (the session's row, the tool list): the host is not known to end a call that gets no answer, and a step that waited
// for one for good would stay busy, with no compaction and no next try. A read that comes too late is no verdict.
export const STEP_READ_TIMEOUT_MS = 20_000
// the install of the newest plugin and platform MCP
export const UPDATE_TIMEOUT_MS = 600_000
// An install that failed for a reason that may pass (the network, npm, the record of installed plugins locked by another session) is made again by the session itself: INSTALL_TRIES_MAX
// tries in all, the first wait INSTALL_FIRST_WAIT_MS and each wait twice the one before (about two hours together). The clock is looked at every INSTALL_TICK_MS.
export const INSTALL_TRIES_MAX = 7
export const INSTALL_FIRST_WAIT_MS = 2 * 60_000
export const INSTALL_TICK_MS = 15_000
// the wait after the `failed`th install in a row that failed
export const installWaitMs = (failed: number): number => INSTALL_FIRST_WAIT_MS * 2 ** (failed - 1)

// A server step, or a compaction, whose failure could not be judged, because the session's own server answered nothing (it was replaced by one that stays silent): no ready can reach the
// plugin through such a server, so the session tries again by itself, SERVER_TRIES_MAX tries in all, the first wait SERVER_FIRST_WAIT_MS and each wait twice the one before (about half an
// hour together: Claude Code leaves a server that failed to start alone for 15 minutes).
export const SERVER_TRIES_MAX = 6
export const SERVER_FIRST_WAIT_MS = 60_000
// the wait after the `failed`th failure in a row that could not be judged
export const serverWaitMs = (failed: number): number => SERVER_FIRST_WAIT_MS * 2 ** (failed - 1)

// The run's tries after its step failed once more at `now`: the next one is due after its wait, or none is when every try is used or no later one can end otherwise (`stuck`).
export function afterFailure(run: UpdateRun, now: number, stuck: boolean): NonNullable<UpdateRun['retry']> {
  const tries = (run.retry?.tries ?? 0) + 1
  const { max, waitMs } = run.step === 'update' ? { max: INSTALL_TRIES_MAX, waitMs: installWaitMs } : { max: SERVER_TRIES_MAX, waitMs: serverWaitMs }
  return { tries, at: stuck || tries >= max ? null : now + waitMs(tries) }
}

// When the session makes the next try of its failed step by itself (epoch ms); null when none is to come.
export const retryDue = (run: UpdateRun): number | null => (run.step !== 'waiting' && run.step !== 'done' && run.failed !== null && !run.busy ? (run.retry?.at ?? null) : null)

// Whether the session used every try of a server that answered nothing.
const gaveUpOnServer = (run: UpdateRun): boolean => (run.step === 'server' || run.step === 'compact') && run.failed !== null && !run.busy && retryDue(run) === null && (run.retry?.tries ?? 0) >= SERVER_TRIES_MAX

// the checks run by the scripts (each script also bounds itself)
export const RELOAD_CHECK_TIMEOUT_MS = 30_000
export const START_CHECK_TIMEOUT_MS = 90_000
// The wait for the desktop app to load the installed plugin into this session, seen from the module of the version before it. The app sends its reload about 7 s after the install
// (LOAD_SETTLE_MS), and holds it while a turn runs. So it is missed once the session was idle for LOAD_IDLE_MS, or ended LOAD_TURN_ENDS turns, after that; the app is then asked
// again, up to LOAD_ASKS_MAX times. The wait after each ask is twice the one before, and together they last LOAD_WAITS_TOTAL_MS.
export const LOAD_SETTLE_MS = 10_000
export const LOAD_TICK_MS = 15_000
export const LOAD_IDLE_MS = 60_000
export const LOAD_TURN_ENDS = 2
export const LOAD_ASKS_MAX = 5
export const LOAD_WAITS_TOTAL_MS = 3 * 60 * 60_000
// A check for the loaded plugin that failed for a reason that may pass is made again every LOAD_TICK_MS, this many times in all, before it counts as "not loaded". The reload a session waited
// for is checked at once, just when every session on the computer reads the same record.
export const LOAD_CHECKS_MAX = 3

// Whether the app's reload is missed: `idleMs` is how long the session stood idle, and `turnEnds` how many main-loop turns ended, since the app was due to send it.
export const loadMissed = (idleMs: number, turnEnds: number): boolean => idleMs >= LOAD_IDLE_MS || turnEnds >= LOAD_TURN_ENDS

// The asks made for the installed plugin version `version`: null when there was none, the asks for an earlier version included.
export const loadAsksFor = (run: UpdateRun, version: string): UpdateRun['load'] => (run.load?.version === version ? run.load : null)

// When the wait after the last ask ends (epoch ms): at once when there was none.
export const loadWaitEnds = (load: UpdateRun['load']): number => (load === null ? 0 : load.askedAt + (LOAD_WAITS_TOTAL_MS * 2 ** (load.asks - 1)) / (2 ** LOAD_ASKS_MAX - 1))
export const END_TIMEOUT_MS = 30_000
// How long after a compaction that left the update waiting the plugin orders no other one for the same installed versions, as the dashboard does for the sessions its event stream serves.
export const UPDATE_ORDER_PAUSE_MS = 4 * 60 * 60_000
// after the end: the first own call and the tool list are tried until this long has passed, every AFTER_END_POLL_MS (a read that began before that still has its own STEP_READ_TIMEOUT_MS)
export const AFTER_END_WAIT_MS = 60_000
export const AFTER_END_POLL_MS = 2_000
// how long a compaction may take to come back with a result before the step fails; a clear is judged at once
export const COMPACT_RESULT_WAIT_MS = 900_000
export const COMPACT_RESULT_POLL_MS = 1_000

const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v)
const STRICT_VERSION = /^(\d+)\.(\d+)\.(\d+)$/

// a strict x.y.z compared as numbers, major first; a value that is no strict version throws (never read as older or newer)
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const m = STRICT_VERSION.exec(v)
    if (m === null) throw new Error(`"${v}" is not a strict x.y.z version`)
    return [Number(m[1]), Number(m[2]), Number(m[3])]
  }
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) {
    const d = (x[i] as number) - (y[i] as number)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

// One client the dashboard lists as behind: the version the session's calls reported (null when they reported none) and the floor it must reach.
export type BehindClient = { have: string | null; need: string }

// The release the session must reach: which clients are behind and the floors they must reach, as its own row names them. `key` names it once per release:
// the same floors again start nothing, a higher floor is a new release.
export type OutdatedRelease = { key: string; mcp: BehindClient | null; plugin: BehindClient | null }

// What a dashboard answer says about the session's versions: its own row read names the release (`release`) or says the session runs the versions it must
// (`current`), or a call was refused below an endpoint's floor (`refused`). A refusal names only that one endpoint's floor, never the floors the session must
// reach, so it never names a release: it asks for a row read, whose answer does. Null for any other answer.
export type OutdatedSignal = { kind: 'release'; release: OutdatedRelease } | { kind: 'current' } | { kind: 'refused' }

export function outdatedSignalOf(method: string, path: string, status: number, body: unknown): OutdatedSignal | null {
  if (isOutdatedRefusal(status, body)) return { kind: 'refused' }
  if (method.toUpperCase() !== 'GET' || path !== SESSION_SELF_PATH || status < 200 || status >= 300) return null
  const release = releaseOfClientVersions(body)
  if (release !== null) return { kind: 'release', release }
  return runsCurrent(body) ? { kind: 'current' } : null
}

// Whether the session's own row says it runs the versions it must: `clientVersions.outdated` is false (the check the "Upgrade required" toast lists a session by).
export const runsCurrent = (body: unknown): boolean => isObject(body) && isObject(body.clientVersions) && body.clientVersions.outdated === false

// Whether the session's own row lists it behind (true), says it runs the versions it must (false), or says neither (null: no verdict, as for a row that could not be read).
export const behindOf = (body: unknown): boolean | null => (releaseOfClientVersions(body) !== null ? true : runsCurrent(body) ? false : null)

// The dashboard's "client below the floor" refusal of one call (426 `mcp_outdated`).
export const isOutdatedRefusal = (status: number, body: unknown): boolean => status === 426 && isObject(body) && body.error === 'mcp_outdated'

// The release a session's own row names as behind: `GET /api/plan-sessions/me` answers `clientVersions` (`{outdated, mcp: {version, required}, plugin:
// {version, required}}`, the check the "Upgrade required" toast lists a session by, at the highest floors). Null when the row is not outdated, and when
// `clientVersions` is missing or cannot be read (no verdict).
export function releaseOfClientVersions(body: unknown): OutdatedRelease | null {
  const cv = isObject(body) ? body.clientVersions : undefined
  if (!isObject(cv) || cv.outdated !== true) return null
  const mcp = belowFloorOf(cv.mcp)
  const plugin = belowFloorOf(cv.plugin)
  if (mcp === undefined || plugin === undefined || (mcp === null && plugin === null)) return null
  const key = [mcp === null ? null : `mcp@${mcp.need}`, plugin === null ? null : `plugin@${plugin.need}`].filter(k => k !== null).join(' ')
  return { key, mcp, plugin }
}

// One client of `clientVersions` (`{version, required}`): behind when it reported no version or one below its floor; not behind with no floor (`required`
// null, as the plugin's is when no plugin floor exists) or at or above it; undefined when either value is no strict version.
function belowFloorOf(raw: unknown): BehindClient | null | undefined {
  if (!isObject(raw)) return undefined
  if (raw.required === null) return null
  if (typeof raw.required !== 'string' || !STRICT_VERSION.test(raw.required)) return undefined
  if (raw.version !== null && (typeof raw.version !== 'string' || !STRICT_VERSION.test(raw.version))) return undefined
  return raw.version === null || compareVersions(raw.version, raw.required) < 0 ? { have: raw.version, need: raw.required } : null
}

// Whether this release starts an update: on a desktop session only (a headless dispatch ends by itself and is never updated), once per release (a higher floor while the
// session waits is a new release and starts again), never while any step of the run under way is working (busy): one owner per step. The next row read after the step ends starts it.
// A run that only waits for the app to load its plugin works on nothing, and can wait for hours: the new release takes it over, and that wait ends at its next write (updateOwned).
// A run that gave up on a server that answered nothing starts over when the row is read after all and still lists the session behind.
export function startsUpdate(run: UpdateRun | null, release: OutdatedRelease, desktopHosted: boolean): boolean {
  if (!desktopHosted) return false
  if (run === null) return true
  const waitsForLoad = run.step === 'update' && run.installed !== null
  return run.release !== release.key ? !run.busy || waitsForLoad : gaveUpOnServer(run)
}

// The run of `release`. One that starts the release of the run before it over keeps when that one's compaction was tried, so the pause after it still holds (updateOrderDue).
export function newRun(release: OutdatedRelease, before: UpdateRun | null = null): UpdateRun {
  return { release: release.key, step: 'update', failed: null, installed: null, load: null, retry: null, tried: before?.release === release.key ? before.tried : null, unreported: null, minimum: release.mcp === null ? null : release.mcp.need, busy: true, before: null, idBefore: null, how: null, acted: false, compacted: null }
}

// The body of one progress report: the step, the code of its failure when it failed and, on `waiting`, what the install got.
export function progressBody(step: UpdateStep, failed: UpdateFailureReport | null, installed: UpdateRun['installed'] = null): { step: UpdateStep; failed?: UpdateFailureReport; installed?: NonNullable<UpdateRun['installed']> } {
  if (failed !== null) return { step, failed }
  return step === 'waiting' && installed !== null ? { step, installed } : { step }
}

// How the route took one report: recorded; already the step the session's row holds (a 409 `restart_out_of_order` naming that very step as the last one, as a report
// sent again after a reload is); `waiting` not taken because the dashboard never got the `update` before it (that report was lost); or not taken, whatever the reason: a dashboard that does
// not answer, a key or a team agent that lapsed for a while.
export type ProgressOutcome = { kind: 'recorded' } | { kind: 'already' } | { kind: 'update_missing' } | { kind: 'refused' }

export function progressOutcomeOf(step: UpdateStep, failed: UpdateFailureReport | null, ok: boolean, status: number, body: unknown): ProgressOutcome {
  if (ok) return { kind: 'recorded' }
  const last = status === 409 && isObject(body) && body.error === 'restart_out_of_order' && isObject(body.message_values) ? body.message_values.last : undefined
  if (failed === null && last === step) return { kind: 'already' }
  if (failed === null && step === 'waiting' && last !== undefined) return { kind: 'update_missing' }
  return { kind: 'refused' }
}

// The report the run still owes the dashboard, of where it stands (UpdateRun.unreported); null when none is, or when a step works on the run, whose own end is what is reported then.
export function owedReport(run: UpdateRun): { step: UpdateStep; failed: UpdateFailureReport | null; installed: UpdateRun['installed'] } | null {
  if (!run.unreported || run.busy) return null
  if (run.step === 'waiting') return { step: 'waiting', failed: null, installed: run.installed }
  return run.failed === null ? null : { step: run.step, failed: run.failed.report, installed: null }
}

// What a ready does with the update, from the run and what the session's own row says (`behind`, by behindOf: null is no verdict, as for a row that could not be read).
//   'none'    nothing to update: no run, the update is done, the install still runs or its plugin is not loaded yet (the compaction or clear runs alone), a run
//             whose session is no longer behind and whose compaction was not the failure, or a step cut off with no failure recorded yet.
//   'install' the install failed: it starts again at once (detached), without the wait for its next try; the compaction or clear runs alone and reports nothing.
//   'server'  the install is done (`waiting`) and the row lists the session as behind, or the server step failed before and the row does not say that the session runs the versions it must
//             (no verdict counts: the server that failed may be why the row cannot be read): the whole server step runs, then the compaction or clear.
//   'compact' the server step passed and the compaction or clear failed: only that, reported `compact` again.
export type ReadyAction = 'none' | 'install' | 'server' | 'compact'

export function readyAction(run: UpdateRun | null, behind: boolean | null): ReadyAction {
  if (run === null || run.step === 'done' || run.busy) return 'none'
  if (run.step === 'update') return run.failed !== null ? 'install' : 'none'
  if (run.step === 'compact') return run.failed !== null ? 'compact' : 'none'
  if (run.step === 'waiting') return behind === true ? 'server' : 'none'
  return run.failed !== null && behind !== false ? 'server' : 'none'
}

// What a step's failure means, judged from the session's state now (`behind`: its own row read, `behindOf`) and whether the failure is one no automatic step can get past
// (`stuck`: the plugin knows the next try would meet the same blocker) or the session has a try of its own left (`triesLeft`, afterFailure). Only a behind session that cannot go on has an error; nothing else is reported failed:
//   'current' the row says the session runs the versions it must: no error, the update ends `done`, reporting `report` (the steps the route takes to get there honestly, below).
//   'error'   behind (or no row verdict) and stuck, or no try is left: the failure is reported as the step's, naming why nothing automatic can move the session on.
//   'retry'   behind, at `server` or `compact`: the failure is reported as the step's, then the session goes back to `waiting` through the install (what is installed is skipped),
//             so 50 Arms asks the agent to compact again, mandatory, and that compaction tries the update again.
//   'wait'    behind at `update`, or no row verdict (the session tries again by itself, retryDue), or `waiting` (the next ready tries the step again, readyAction): the failure is kept
//             for that try and not reported.
export type FailureOutcome = { kind: 'current'; report: UpdateStep[] } | { kind: 'error' } | { kind: 'retry' } | { kind: 'wait' }

export function failureOutcome(step: UpdateStep, behind: boolean | null, stuck: boolean, triesLeft: boolean): FailureOutcome {
  if (behind === false) return { kind: 'current', report: stepsToDone(step) }
  if (stuck) return { kind: 'error' }
  if (behind === true && (step === 'server' || step === 'compact')) return { kind: 'retry' }
  return triesLeft || step === 'waiting' ? { kind: 'wait' } : { kind: 'error' }
}

// The reports that end, at a session running the versions it must, an update whose run stands at `step` (failed, or failing now): `done` follows `compact`; at `server` the
// compaction or clear of the ready runs alone after the step (it always runs), so `compact` and `done` follow; at `update` the same step with no reason is the route's retry,
// which clears a failure stored before (the toast does not list a session at `update` that runs current versions). `waiting` is left as it stands: a report after it would name
// a server step that never ran, and `waiting` again would ask for a compaction the session does not need.
export function stepsToDone(step: UpdateStep): UpdateStep[] {
  if (step === 'compact') return ['done']
  if (step === 'server') return ['compact', 'done']
  if (step === 'update') return ['update']
  return []
}

// The update of a session whose own row says it runs the versions it must, judged at any row read: a run that is not working (busy) and holds a failure, or waits for a compaction, has
// nothing left to do (its server may have been started again on the new version some other way), and ends with the reports that clear its failure (stepsToDone). Null when there is nothing to end.
export function currentEnd(run: UpdateRun | null): UpdateStep[] | null {
  if (run === null || run.busy || run.step === 'done' || (run.failed === null && run.step !== 'waiting')) return null
  return stepsToDone(run.step)
}

// What the session's own row (`GET /api/plan-sessions/me`) says it holds: its team agent and its plan or card.
export function holdOf(body: unknown): UpdateHold | null {
  const session = isObject(body) ? body.session : undefined
  if (!isObject(session)) return null
  return {
    agentId: isObject(session.agent) && typeof session.agent.id === 'number' ? session.agent.id : null,
    planId: typeof session.plan_id === 'number' ? session.plan_id : null,
    cardId: typeof session.card_id === 'string' ? session.card_id : null,
  }
}

export const sameHold = (a: UpdateHold, b: UpdateHold): boolean => a.agentId === b.agentId && a.planId === b.planId && a.cardId === b.cardId

// The first check after the end (item 101831): the new server answered the plugin's own call, and the row names the same agent and hold. The row's versions are not read: the
// dashboard records a server's versions only once its event stream connects, so the row lags the new server, and the check server's own boot reads could satisfy it anyway. What
// proves the switch is what the new server itself answers: its tool list's version marker (toolListCheck).
export function rowCheck(before: UpdateHold | null, body: unknown): { ok: true } | { ok: false; reason: string } {
  const now = holdOf(body)
  if (now === null) return { ok: false, reason: 'the session row has no session' }
  if (before !== null && !sameHold(before, now)) return { ok: false, reason: `the session's hold changed: it held ${describeHold(before)}, now ${describeHold(now)}` }
  if (now.agentId === null) return { ok: false, reason: 'the session row names no team agent' }
  return { ok: true }
}

const describeHold = (h: UpdateHold): string => `agent ${h.agentId ?? 'none'}, ${h.planId !== null ? `plan ${h.planId}` : h.cardId !== null ? `card ${h.cardId}` : 'nothing'}`

// The tool list's marker (item 101831), the new server's own answer: the description of `restart_notice` starts with exactly `@50arms/platform-mcp <version>. `, and that version
// reaches `minimum`, the platform MCP version the new server must run (the one the start check was given), so the announcement of the new server was taken. The plugin sees only
// the first 300 characters of a description.
export const NOTICE_TOOL = 'restart_notice'
const NOTICE_MARKER = /^@50arms\/platform-mcp (\d+\.\d+\.\d+)\. /
export function toolListCheck(tools: unknown, minimum: string): { ok: true } | { ok: false; reason: string } {
  const tool = Array.isArray(tools) ? tools.find(t => isObject(t) && typeof t.name === 'string' && (t.name === NOTICE_TOOL || t.name.endsWith(`__${NOTICE_TOOL}`))) : undefined
  if (tool === undefined) return { ok: false, reason: `the session's tool list has no ${NOTICE_TOOL}` }
  const description = typeof tool.description === 'string' ? tool.description : ''
  const version = NOTICE_MARKER.exec(description)?.[1]
  if (version === undefined) return { ok: false, reason: `the description of ${NOTICE_TOOL} starts ${JSON.stringify(description.slice(0, 40))}, with no \`@50arms/platform-mcp <version>. \` marker` }
  return compareVersions(version, minimum) >= 0 ? { ok: true } : { ok: false, reason: `the session's tool list names platform MCP ${version}, below ${minimum}: it is still the old server's` }
}

// The server the session can get is older than the one it must run: npm did not have the required version yet. A failure that passes by itself.
export const versionNotPublished = (have: string, need: string): StepFailure => ({ report: 'version_not_published', reason: `npm did not have platform MCP ${need} yet and gave ${have}` })

// Why the install's result cannot be applied: it got a platform MCP below `minimum`, or names no version while one is required; null when it can, and when no version is required
// (`minimum` null: only the plugin is behind).
export function installedServerFailure(installed: NonNullable<UpdateRun['installed']>, minimum: string | null): StepFailure | null {
  if (minimum === null) return null
  const have = installed.platform_mcp
  if (have === null || !STRICT_VERSION.test(have)) return { report: 'install_failed', reason: `the install named no platform MCP version, and ${minimum} is required` }
  return compareVersions(have, minimum) < 0 ? versionNotPublished(have, minimum) : null
}

// A script's outcome, from its exit code and the one JSON line it prints last (`{ok: true, ...}` or `{ok: false, reason}`).
// `pending`: the plugin version that is installed but not loaded into the session yet (check-reload.mjs), which is no failure by itself. `final`: no later run of the script can end otherwise.
// `version`: the server version the start check found, when it is below the minimum (check-server-start.mjs).
export type ScriptOutcome = { ok: true; data: Record<string, any> } | { ok: false; reason: string; exitStatus?: number; pending?: string; final?: true; version?: string }

export function scriptOutcomeOf(what: string, exitCode: number, stdout: string): ScriptOutcome {
  const line = stdout.split(/\r?\n/).filter(l => l.trim() !== '').at(-1) ?? ''
  let parsed: any
  try {
    parsed = JSON.parse(line)
  } catch {
    return { ok: false, reason: `${what} printed no outcome line (exit ${exitCode}): ${line.slice(0, 200) || 'no output'}`, exitStatus: exitCode }
  }
  if (!isObject(parsed) || typeof parsed.ok !== 'boolean') return { ok: false, reason: `${what} printed an outcome with no ok (exit ${exitCode})`, exitStatus: exitCode }
  if (!parsed.ok) return { ok: false, reason: typeof parsed.reason === 'string' && parsed.reason !== '' ? parsed.reason : typeof parsed.detail === 'string' ? parsed.detail : `${what} failed (exit ${exitCode})`, exitStatus: exitCode, ...(typeof parsed.pending === 'string' ? { pending: parsed.pending } : {}), ...(parsed.final === true ? { final: true as const } : {}), ...(typeof parsed.version === 'string' ? { version: parsed.version } : {}) }
  if (exitCode !== 0) return { ok: false, reason: `${what} exited ${exitCode} after it printed ok`, exitStatus: exitCode }
  return { ok: true, data: parsed }
}

// The install step's outcome (`{step: "update", ok, detail, installed, final?}`): what it installed, or the reason it failed.
export function installOutcomeOf(exitCode: number, stdout: string): { ok: true; installed: NonNullable<UpdateRun['installed']> } | Extract<ScriptOutcome, { ok: false }> {
  const outcome = scriptOutcomeOf('the update step', exitCode, stdout)
  if (!outcome.ok) return outcome
  const i = outcome.data.installed
  const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
  return { ok: true, installed: { platform_mcp: isObject(i) ? text(i.platform_mcp) : null, plugin: isObject(i) ? text(i.plugin) : null } }
}

// ---- the session's root file ----

// A session id (or a desktop host id) is a plain file name segment: the rule the plugin's other per-session files use, and the start script's.
export const isFileSegment = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id)

export const rootFilePath = (dataDir: string, sessionId: string): string | null => (isFileSegment(sessionId) && dataDir !== '' ? `${dataDir.replace(/[\\/]+$/, '')}/session-roots/${sessionId}` : null)

// One line of JSON, whole: the plugin folder the session runs and the engine pid that wrote it (the start script skips a file whose writer has ended).
export const rootFileText = (root: string, writer: number): string => `${JSON.stringify({ root, writer })}\n`

export function parseRootFile(text: string): { root: string; writer: number } | null {
  try {
    const v = JSON.parse(text)
    return isObject(v) && typeof v.root === 'string' && v.root !== '' && Number.isInteger(v.writer) && v.writer > 0 ? { root: v.root, writer: v.writer } : null
  } catch {
    return null
  }
}

// The session's pointer file, which names its server's pid (`CLAUDE_CODE_HOST_SESSION_ID` is the desktop's own id for the session)
export function pointerPath(homeDir: string, hostId: string): string | null {
  const home = homeDir.replace(/[\\/]+$/, '')
  return isFileSegment(hostId) ? `${home}/.config/danxbot/session-hosts/${hostId}.json` : null
}

// The engine's pid, from the environment a hook is given (`CLAUDE_PID`)
export const enginePidOf = (env: unknown): number | null => {
  const raw = isObject(env) ? env.CLAUDE_PID : undefined
  return typeof raw === 'string' && /^[1-9][0-9]*$/.test(raw) ? Number(raw) : null
}

// ---- what the compaction step keeps across a clear that ends the process ----

// `$.store`, under the desktop session's host id: what step `compact` needs, because a clear can end the session's process and take `$.state` with it. The new process's first
// start reports `done` from it (or the failure) and deletes it. `until` is when it stops counting.
export type UpdateMark = { release: string; at: number; until: number }
export const UPDATE_MARK_TTL_MS = 600_000
export const updateMarkKey = (hostId: string): string => `update-compact:${hostId}`

export function updateMarkOf(raw: unknown): UpdateMark | null {
  return isObject(raw) && typeof raw.release === 'string' && typeof raw.at === 'number' && typeof raw.until === 'number' ? { release: raw.release, at: raw.at, until: raw.until } : null
}

// ---- why the update still waits, owed to the session's agent ----

// `$.store`, under the desktop session's host id: the words of the newest failed try, told once with the first prompt or tool result after the compaction or clear. It outlives a
// reload, a replaced run and a clear that ends the process. `until` is when it stops counting.
export type OwedReason = { text: string; until: number }
export const owedReasonKey = (hostId: string): string => `update-reason:${hostId}`

export function owedReasonOf(raw: unknown): OwedReason | null {
  return isObject(raw) && typeof raw.text === 'string' && typeof raw.until === 'number' ? { text: raw.text, until: raw.until } : null
}


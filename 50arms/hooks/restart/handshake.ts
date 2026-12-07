// The restart of a desktop session whose platform MCP or plugin the dashboard holds below its version floor. Pure: no `$`, no clock, no files.
// register.tsx gathers the facts, hands them here and does what comes back.
//
// Why a restart. A session starts its platform MCP server once; after a release raises the floor, the dashboard lists the session as behind ("Upgrade
// required") and refuses that server's calls to a raised endpoint (426 `mcp_outdated`) until the session runs a newer one, and only a new process starts one.
// So the session hands itself over to a fork of itself:
//   1. update: the newest plugin and platform MCP are installed and recorded (the plugin's update step script), so the fork's server starts the new version;
//   2. quiet, stop: the model is asked to finish what it is doing and to say when it is ready (a call of the tool the plugin lists for it, RESTART_READY_TOOL);
//      nothing is stopped for it. The session stays at `quiet` (the dashboard's "waiting for a quiet point") for as long as its work takes, however many turns that
//      is: the plugin goes on once the agent has said so and no turn, no sub-agent and no background command of the session runs (`stop` is taken then, with
//      nothing left to stop, only because the progress route takes its steps in order). The ask tells the agent to end, before it says ready, whatever would
//      never finish on its own (a dev server, a watcher), and the tool's answer names what the plugin still sees running; work that does finish is waited for
//      however long it takes. A session whose turn ended with nothing running and no ready said is asked again, up to MAX_RESTART_ASKS times, then the run fails
//      at `quiet`: it never waits on an agent that does not answer. The agent saying ready also counts as the ask having entered; a session idle with nothing
//      running whose ask is still not counted as entered is asked again after ASK_ENTRY_IDLE_MS, out of asks the run fails: no wait is silent for ever. What a waiting run waits on is kept beside the restart record (`waitingPath`), so a run
//      that waits for ever explains itself;
//   3. fork: a succession grant is written, then the plugin starts the fork itself with the desktop app's start-session tool (`context: "fork"`): a hook
//      may start a session, a fork included, with no model turn;
//   4. handover: the fork's first connect redeems the grant: the dashboard moves this session's team agent and its plan or card to the fork and ends this
//      session's key at that moment (the take-over). The fork's own plugin then judges its own state (its agent, its hold and whether the dashboard still
//      lists it as behind, from its own session read) and writes a report beside this session's restart record;
//   5. detach, archive: a report from this run's fork showing the grant's team agent and target proves the take-over (the dashboard moves the agent at the
//      fork's first connect, and one agent is held by one session), so this session detaches the fork to top level and archives itself at once, since it
//      holds nothing any more. A fork that has taken over is never archived by the restart: it holds the agent's work, and it reports any failure of its own.
//      The app refuses a detach or archive it will not carry out, as an error or as an ordinary answer (a pinned session is kept for the person), so neither is
//      taken as done: the fork's own record shows whether it was detached, and this session's own record whether it is archived. A session still open after the
//      archive failed that step, with the app's words as the reason. This session's key has ended, so it leaves the reason beside the record, naming its fork;
//      the fork reports the archive step failed with it and tells the person which session to close.
//      The app keeps a pinned session for the person, so the pin moves with the work: when this session is pinned, the fork is pinned first, then this session is
//      unpinned, then it is archived (a pin is never left on neither); a session that was not pinned is archived alone. A refused move ends there as a failed archive step.
//      Before the take-over this session still holds everything: a fork that reports another agent or hold is archived, this session keeps running, and this
//      session reports the failure. At the deadline with no report, this session's own row read no longer answering is the take-over (its key ended; how its
//      platform MCP words that varies by version, so no wording is read): the fork is kept; a row read that still answers means none, and the fork is archived.
// Only a session in auto or bypass permissions mode restarts: in any other mode the app would ask a person to approve the archive, and no step may ask a person.
// Every step is reported to the dashboard's restart progress route (the "Upgrade required" toast shows it): this session reports update through fork, and
// handover only when it fails before the take-over; the fork reports handover, detach, archive and done itself, as it sees them, since it holds the live key.

import type { ForkWatch, InFlightTask, RestartRun, RestartStep, RestartTarget, RestartWait } from '../../types'

export type { ForkWatch, InFlightTask, RestartRun, RestartStep, RestartTarget, RestartWait }

// The steps in the order they run, named as the dashboard's restart progress route names them; a run moves forward through them one at a time.
export const RESTART_STEPS: readonly RestartStep[] = ['update', 'quiet', 'stop', 'fork', 'handover', 'detach', 'archive', 'done']
// The route a session reports each step on (`{step, failed?}`); it refuses a step that is not the one after the last reported (409 `restart_out_of_order`,
// naming that last step).
export const RESTART_PROGRESS_PATH = '/api/session-restart-progress'
// The session's own row: whether the "Upgrade required" toast lists it (`clientVersions`), its agent and its hold.
export const SESSION_SELF_PATH = '/api/plan-sessions/me'
// The longest failure reason the route takes.
export const PROGRESS_FAILED_MAX = 300
// The steps this session reports as it takes them; handover and the later ones are the fork's to report, since this session's key ends at the take-over.
export const PREDECESSOR_REPORTS: readonly RestartStep[] = ['update', 'quiet', 'stop', 'fork']

// How long the fork has, from its start, to take over and report: a process start, its MCP server's start and the fork's first connect.
export const REPORT_DEADLINE_MS = 180_000
// How long a hand-off read that proved nothing about this session's key (an unreachable dashboard, a server error, a thrown call; keyEndedOf) is read again
// before the run ends with nothing proven, both sessions kept: neither side is ever guessed.
export const UNDECIDED_WAIT_MS = 120_000
// How long the fork reads its own row again (one read a look, every REPORT_POLL_MS) when the read does not answer, before the report beside the record says
// the read failed; and how long it goes on reading after that before it reports its handover failing (a fork that connected by the grant most likely holds
// the work, so it is never reported failed for a read that merely did not answer yet).
export const FORK_READ_WAIT_MS = 60_000
export const FORK_JUDGE_WAIT_MS = 600_000
// How often the report file is looked for while it is awaited, and how often the fork looks at its predecessor while it follows the hand-off.
export const REPORT_POLL_MS = 2_000
// How often a session waiting for its quiet point looks again between turn ends (a sub-agent or a background command can end with no turn end).
export const QUIET_CHECK_MS = 5_000
// How many times the model is asked to say it is ready: the first ask, then one more each time it ends a turn with nothing running and still has not said so.
// The last such turn end fails the run, so an agent that never answers does not hold every later release. Time is no bound: work that runs for hours is waited for.
export const MAX_RESTART_ASKS = 3
// How long a session idle with nothing running may go with its ask still not counted as entered before the ask is told again (an idle session takes a prompt at
// once, so the ask is not on its way; the engine's submit answer, which says when it entered, may never come: a live session once stayed at `quiet` for hours). Each such
// window uses one of the MAX_RESTART_ASKS, so the wait is bounded by them. A turn or running work resets the window: the ask may be waiting behind it, for as long as it takes.
export const ASK_ENTRY_IDLE_MS = 60_000
// How long a dashboard call the restart waits on (a progress report, the succession grant, this session's own row read) may take before the restart goes on without its answer: a call
// the engine drops (cancelled as a new turn starts) never answers, and a report decides nothing, so no wait on one may last for ever. The reports stay in order, each waited for at most this long.
export const RESTART_CALL_MS = 30_000
// How long the desktop app's start-session tool may take to answer before the run ends undecided (a fork may or may not exist, so neither session is archived).
export const START_SESSION_WAIT_MS = 120_000
// How often an ask the person's Stop is holding (the engine drops every plugin prompt until the person's next message) is tried again: the engine drops each try cheaply.
export const ASK_HELD_RETRY_MS = 10_000
// How long the main session must have been idle, with no sub-agent running, before the agent is told again what the restart waits for, and the longest gap between two such
// reminders (each doubles the wait, so an agent that leaves a dev server running is not woken every two minutes). A reminder never counts as an ask, so it never fails a run:
// work that is listed has no deadline.
export const REMIND_IDLE_MS = 120_000
export const REMIND_MAX_MS = 1_800_000
// What a restart's ask and ready count start from: the run's own record holds neither (a run a release of the plugin before this one started has none, and is simply
// asked with the present text).
export const NO_WAIT: RestartWait = { asks: 0, ready: false, waitingOn: null }
// The tool the plugin lists for the model while a restart waits (`$.tool.register` name), and the name the engine lists it under, which the ask names and the
// plugin's tool hooks match. The model calls it once to say its work is safely finished.
export const RESTART_READY_NAME = 'restart_ready'
export const RESTART_READY_TOOL = `mcp__50arms__${RESTART_READY_NAME}`
// How long the fork's plugin looks for its predecessor's record after its connect (the predecessor names the fork in it right after the start answers).
export const RECORD_WAIT_MS = 10_000
// How long the fork, once it took over, watches for its predecessor to detach it and archive itself before it reports the step that stalled.
export const FORK_FOLLOW_MS = 60_000
// How often the fork looks at its predecessor once a detach or archive step was reported failed: the watch goes on, slowly, because the person may archive the old session by
// hand at any time. Five minutes: a session archived by hand is noticed within minutes, and a look is two reads of the desktop app, so hours of watching cost next to nothing.
export const SLOW_WATCH_MS = 300_000
// The update step may run this long: it runs two package installs.
export const UPDATE_TIMEOUT_MS = 600_000
// The permission modes in which no step of the restart asks a person.
export const AUTOMATIC_MODES: readonly string[] = ['auto', 'bypassPermissions']

// The desktop app's servers and the tools of theirs the restart calls from a hook. In auto permission mode a hook's call meets the mode's classifier like a
// model's, so the plugin's own permission check allows exactly these, raised by the plugin only.
export const APP_START_SERVER = 'ccd_session'
export const APP_SESSION_SERVER = 'ccd_session_mgmt'
export const APP_SIDEBAR_SERVER = 'ccd_sidebar'
export const RESTART_APP_TOOLS: readonly string[] = [
  `mcp__${APP_START_SERVER}__start_session`,
  `mcp__${APP_SESSION_SERVER}__get_session`,
  `mcp__${APP_SESSION_SERVER}__detach_session`,
  `mcp__${APP_SESSION_SERVER}__archive_session`,
  `mcp__${APP_SIDEBAR_SERVER}__set_pinned`,
]
export const isRestartAppTool = (tool: string): boolean => RESTART_APP_TOOLS.includes(tool)

const STRICT_VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/
const APP_SESSION_ID = /^[A-Za-z0-9_-]+$/

const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''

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

// What a dashboard answer says about the session's versions: its own row read names the release (`release`), or a call was refused below an endpoint's floor
// (`refused`). A refusal names only that one endpoint's floor, never the floors the session must reach, so it never names a release: it asks for a row read,
// whose answer does. Null for any other answer.
export type OutdatedSignal = { kind: 'release'; release: OutdatedRelease } | { kind: 'refused' }

export function outdatedSignalOf(method: string, path: string, status: number, body: unknown): OutdatedSignal | null {
  if (isOutdatedRefusal(status, body)) return { kind: 'refused' }
  if (method.toUpperCase() !== 'GET' || path !== SESSION_SELF_PATH || status < 200 || status >= 300) return null
  const release = releaseOfClientVersions(body)
  return release === null ? null : { kind: 'release', release }
}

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

// Whether this release starts a restart: on a desktop session only (a headless dispatch ends by itself and never restarts), once per release, and never
// while another restart runs.
export function startsRestart(run: RestartRun | null, release: OutdatedRelease, desktopHosted: boolean): boolean {
  if (!desktopHosted) return false
  if (run === null) return true
  return run.release !== release.key && run.outcome !== 'running'
}

export function newRun(release: OutdatedRelease): RestartRun {
  return { release: release.key, step: null, outcome: 'running', reason: null, askedAt: null, askEnded: false, appSessionId: null, grant: null, fork: null, takenOver: false, undecidedUntil: null, unsettled: null }
}

// The run a restart's fork holds for the release its parent restarted for: already done, so no trigger starts a second restart for that release in the fork
// (a fork does not inherit its parent's run). Its handover is the fork's own report; a later release starts a run as usual.
export function forkedRun(release: string): RestartRun {
  return { ...newRun({ key: release } as OutdatedRelease), outcome: 'done', reason: "this session is the fork of its parent's restart for this release" }
}

// Whether the session's permission mode, as the desktop app reports it, lets every step run with no person asked.
export const permitsRestart = (mode: unknown): boolean => typeof mode === 'string' && AUTOMATIC_MODES.includes(mode)

// The run moved on to `step`; null unless `step` is the very next one (a step already reached, one further on, or a run that ended): the caller then does
// nothing, so two triggers racing (a turn end and the quiet timer) take a step once, and no step is skipped (the progress route takes only the next one).
export function advance(run: RestartRun | null, step: RestartStep): RestartRun | null {
  if (run === null || run.outcome !== 'running') return null
  const at = run.step === null ? -1 : RESTART_STEPS.indexOf(run.step)
  if (RESTART_STEPS.indexOf(step) !== at + 1) return null
  return { ...run, step, ...(step === 'done' ? { outcome: 'done' as const } : {}) }
}

// The run ended at its current step with `reason`. A run that already ended stays as it is.
export const failRun = (run: RestartRun, reason: string): RestartRun => (run.outcome === 'running' ? { ...run, outcome: 'failed', reason } : run)

// The run ended before its first step: the session's permission mode would make a step ask a person, so it keeps the manual restart.
export const notAutomatic = (run: RestartRun, mode: unknown): RestartRun => ({ ...run, outcome: 'not_automatic', reason: `permission mode ${typeof mode === 'string' ? mode : 'unknown'} asks a person to approve the archive` })

// What the session is doing, as the plugin tracks it: whether the model said it is ready, whether a main turn ended since it was last asked, whether a turn
// runs now, its running sub-agents and its other background work (commands, monitors, workflows), each named by a short label a person and the agent can read.
export type Activity = { ready: boolean; askEnded: boolean; turnRunning: boolean; subAgents: string[]; shells: string[] }

const LABEL_MAX = 80
const labelOf = (words: string, id: string): string => {
  const said = words.replace(/\s+/g, ' ').trim()
  return `${said === '' ? '' : `${said.length > LABEL_MAX ? `${said.slice(0, LABEL_MAX)}…` : said} `}(${id})`
}

// What the engine's own list of the session's agents counts as running: an agent that is starting, in a turn, or waiting on work of its own (a background
// sub-agent between turns waits on its own command: it is not finished), never one that has ended or rests between turns until a message wakes it.
// A teammate is the person's own pane, not work of this session. Each is named by its description and id.
const RUNNING_AGENT_STATUSES: readonly string[] = ['pending', 'running', 'waiting']
export const runningSubAgentsOf = (agents: readonly { id: string; type: string; status: string; description?: string }[]): string[] =>
  agents.filter(a => a.type !== 'teammate' && RUNNING_AGENT_STATUSES.includes(a.status)).map(a => labelOf(a.description ?? '', a.id))

// The background work the engine's Stop snapshot lists as in flight, other than sub-agents (the engine's own agent list is the authority for those): any
// command, monitor or workflow still running or about to. A task of another status has ended.
export function inFlightOf(tasks: readonly { id: string; type: string; status: string; description?: string; command?: string }[]): InFlightTask[] {
  return tasks.filter(t => (t.status === 'running' || t.status === 'pending') && t.type !== 'subagent').map(t => ({ id: t.id, type: t.type, description: t.description ?? t.command ?? '' }))
}

// The session's background work for the quiet point: what the last snapshot lists in flight, and each command the plugin saw start that no snapshot has yet
// cleared (a command started in the turn that is ending is in no snapshot yet), each named once.
export function backgroundWorkOf(started: readonly string[], inFlight: readonly InFlightTask[]): string[] {
  return [...inFlight.map(t => labelOf(`${t.type} ${t.description}`, t.id)), ...started.filter(id => !inFlight.some(t => t.id === id)).map(id => labelOf('background command', id))]
}

// Where a session waiting to restart stands: `ready` is the quiet point (the model said it is ready and nothing of the session runs: no turn, no sub-agent, no
// background command), where the fork starts. A turn that began after the model said so only delays it. Anything running is `finishing`, however long it takes.
// Nothing running and no ready said: `finishing` while the model's last ask has not yet had a turn end (it is answering it), else `ask_again`, or `asked_out`
// once MAX_RESTART_ASKS asks were spent.
export type QuietStep = 'finishing' | 'ready' | 'ask_again' | 'asked_out'
export function quietStep(a: Activity, asks: number): QuietStep {
  if (a.turnRunning || a.subAgents.length > 0 || a.shells.length > 0) return 'finishing'
  if (a.ready) return 'ready'
  if (!a.askEnded) return 'finishing'
  return asks < MAX_RESTART_ASKS ? 'ask_again' : 'asked_out'
}

// A run whose ask is not yet counted as entered (`askedAt` null): `idleMs` is how long the session has been idle with nothing running, null while a turn or work
// runs. The ask may be queued behind that, so nothing is judged then; an idle session that still has not entered it is told again, and out of asks the run fails.
export type AskEntryStep = 'waiting' | 'ask_again' | 'asked_out'
export function askEntryStep(idleMs: number | null, asks: number): AskEntryStep {
  if (idleMs === null || idleMs < ASK_ENTRY_IDLE_MS) return 'waiting'
  return asks < MAX_RESTART_ASKS ? 'ask_again' : 'asked_out'
}

// Whether the agent is told again what the restart waits for: the main session has been idle (`idleMs`, null while a turn or a sub-agent runs) for the wait, which doubles with
// each reminder already sent (`reminders`) up to REMIND_MAX_MS.
export function reminderDue(idleMs: number | null, reminders: number): boolean {
  if (idleMs === null) return false
  return idleMs >= Math.min(REMIND_IDLE_MS * 2 ** Math.min(reminders, 10), REMIND_MAX_MS)
}

// What the agent is told when the session sits idle while the restart still waits: what it waits for, and the two ways on. Nothing is stopped for it.
export const restartReminderText = (waiting: string): string =>
  `[50 ARMS] The restart onto the new 50 Arms version is still waiting: ${waiting}. Nothing is stopped for you. End yourself anything that would never finish on its own (a dev server, a watcher, a log tail, a monitor), let the rest finish, and when your work is at a safe point to switch, call the tool \`${RESTART_READY_TOOL}\` once, then end your turn. Say nothing else about it.`

// Why a run failed at `quiet` when none of its asks was ever counted as entered, though the session was idle each time.
export const unheardOutText = (asks: number): string => `the ask never entered the session, though it was idle for ${ASK_ENTRY_IDLE_MS / 1000} s each of the ${asks} times it was sent`

// What a waiting run waits on, in words, for the record beside the restart record and the ready tool's answer: each thing that runs by name, else why the quiet point is
// not reached.
export function waitingOn(a: Activity, asks: number): string {
  const parts: string[] = []
  if (a.turnRunning) parts.push('a turn runs')
  if (a.subAgents.length > 0) parts.push(`sub-agents ${a.subAgents.join('; ')}`)
  if (a.shells.length > 0) parts.push(`background work ${a.shells.join('; ')}`)
  if (parts.length > 0) return `${parts.join(', ')}${a.ready ? '' : ' (the agent has not said it is ready)'}`
  if (a.ready) return 'nothing: the session is at its quiet point'
  return a.askEnded ? `the agent ended its turn without saying it is ready (asked ${asks} of ${MAX_RESTART_ASKS} times)` : 'the agent has not yet ended a turn since it was asked to say it is ready'
}

// Why a run failed at `quiet` once the asks were spent: the model ended its turns with nothing running and never said it was ready (short: a toast is cut at 200 characters).
export const askedOutText = (asks: number): string => `the agent never said it is ready, though asked ${asks} times and idle each time`

// The body of one progress report: the step, and the reason it failed when it did (cut to the longest the route takes).
export function progressBody(step: RestartStep, failed: string | null): { step: RestartStep; failed?: string } {
  return failed === null ? { step } : { step, failed: failed.slice(0, PROGRESS_FAILED_MAX) }
}

// How the route took one report: recorded; already the step the session's row holds (a 409 `restart_out_of_order` naming that very step as the last one, as
// a report sent again after a reload, or a step the predecessor reported before the take-over copied it to the fork's row, is); or refused, with why.
export type ProgressOutcome = { kind: 'recorded' } | { kind: 'already' } | { kind: 'refused' }

export function progressOutcomeOf(step: RestartStep, failed: string | null, ok: boolean, status: number, body: unknown): ProgressOutcome {
  if (ok) return { kind: 'recorded' }
  const last = status === 409 && isObject(body) && body.error === 'restart_out_of_order' && isObject(body.message_values) ? body.message_values.last : undefined
  return failed === null && last === step ? { kind: 'already' } : { kind: 'refused' }
}

// The step a failed run reports as failed: the step it is on (`update` for a run that failed before its first step), up to handover. This session fails at
// handover only with no take-over seen, while its key still works (a take-over it sees makes it hand off instead); from detach on its key has ended, and
// the fork reports what stalls.
export function failedStepToReport(step: RestartStep | null): RestartStep | null {
  if (step === null) return 'update'
  return PREDECESSOR_REPORTS.includes(step) || step === 'handover' ? step : null
}

// Whether the plugin's sign-in paths must do nothing: the fork took over (this session's key ended and it holds nothing, so an access request would sign a
// second session in for work the fork holds), or the run is past `fork` and still going (the take-over may land any moment, and this session archives itself),
// or it ended without knowing whether the fork took over (`unsettled`: a session whose key ended would otherwise ask for access for work its fork may hold;
// a session whose key still works is never asked to sign in, and its next answer settles the run).
export function holdsSignIn(run: RestartRun | null): boolean {
  if (run === null) return false
  if (run.takenOver || run.unsettled !== null) return true
  return run.outcome === 'running' && run.step !== null && RESTART_STEPS.indexOf(run.step) > RESTART_STEPS.indexOf('fork')
}

// What the fork sees of its predecessor while it follows the hand-off: whether it was moved to top level (the app's `detached` on its own record) and
// whether the predecessor is archived (`isArchived` on the predecessor's record).
export type ForkSight = { detached: boolean; parentArchived: boolean }

// The steps the fork reports now, after `last` (the last one its row holds; handover once it reported it): detach once it was detached, then archive and
// done once the predecessor is archived. The predecessor archives itself only after it detached the fork, so an archive is never reported before the detach.
export function forkStepsToReport(last: RestartStep, seen: ForkSight): RestartStep[] {
  const steps: RestartStep[] = []
  let at = last
  if (at === 'handover' && seen.detached) {
    steps.push('detach')
    at = 'detach'
  }
  if (at === 'detach' && seen.parentArchived) steps.push('archive', 'done')
  return steps
}

// The failure the fork reports when its predecessor did not finish in time: the step after the last one reported, with why.
export function forkStall(last: RestartStep): { step: RestartStep; failed: string } | null {
  const seconds = FORK_FOLLOW_MS / 1000
  if (last === 'handover') return { step: 'detach', failed: `the previous session did not detach this fork within ${seconds} s` }
  if (last === 'detach') return { step: 'archive', failed: `the previous session was not archived within ${seconds} s` }
  return null
}

// Whether the desktop app's refusal of `get_session` for `sessionId` proves that very session no longer exists (the app answers "Session <id> not found."): a deleted session is not
// open either, so the fork treats it as archived. Any other refusal (a closing connection, "Session state unavailable", another session's id) proves nothing.
export const sessionGoneAnswer = (text: string, sessionId: string): boolean => text.includes(`Session ${sessionId} not found`)

// The update step's outcome, from its exit code and the one JSON line it prints (`{step: "update", ok, detail, installed}`): installed, or the reason it failed.
export type UpdateOutcome = { ok: true; detail: string } | { ok: false; reason: string }

export function updateOutcomeOf(exitCode: number, stdout: string): UpdateOutcome {
  const line = stdout.split(/\r?\n/).filter(l => l.trim() !== '').at(-1) ?? ''
  let parsed: any
  try {
    parsed = JSON.parse(line)
  } catch {
    return { ok: false, reason: `the update step printed no outcome line (exit ${exitCode}): ${line.slice(0, 200) || 'no output'}` }
  }
  if (!isObject(parsed) || typeof parsed.ok !== 'boolean' || typeof parsed.detail !== 'string') return { ok: false, reason: `the update step printed an outcome with no ok and detail (exit ${exitCode})` }
  if (!parsed.ok || exitCode !== 0) return { ok: false, reason: parsed.detail }
  return { ok: true, detail: parsed.detail }
}

// The succession grant the dashboard wrote (`POST /api/session-launch-grants {succession: true}` answers `{grant: {id, agent: {id, name}, target}}`); a string
// naming what is missing when the answer is not one.
export function successionGrantOf(body: unknown): NonNullable<RestartRun['grant']> | string {
  const g = isObject(body) ? body.grant : undefined
  if (!isObject(g) || !isText(g.id)) return 'the grant answer carries no grant id'
  if (!isObject(g.agent) || typeof g.agent.id !== 'number' || !isText(g.agent.name)) return 'the grant answer names no agent {id, name}'
  const target = targetOf(g.target)
  if (target === null) return 'the grant answer names no target (a plan, a card or a ready place)'
  return { id: g.id, agentId: g.agent.id, agentName: g.agent.name, target }
}

function targetOf(raw: unknown): RestartTarget | null {
  if (!isObject(raw)) return null
  if (typeof raw.plan_id === 'number') return { plan_id: raw.plan_id }
  if (isText(raw.card_id)) return { card_id: raw.card_id }
  if (raw.ready === true) return { ready: true }
  return null
}

// The session the desktop app's start-session tool started, from its answer (`Started session "<title>" (session_id: <id>, ...)`); null when it started none.
export function startedSessionIdOf(text: string): string | null {
  const m = /\(session_id: ([A-Za-z0-9_-]+)[,)]/.exec(text)
  return m?.[1] ?? null
}

// The fork's first call, as the grant names it: a connect to the plan or card it takes over (the machine redeems the grant), or for a session that held
// neither, a connect presenting the grant with no target.
export function firstConnectOf(grant: NonNullable<RestartRun['grant']>): string {
  if ('plan_id' in grant.target) return `\`session_connect\` with target "PLAN-${grant.target.plan_id}"`
  if ('card_id' in grant.target) return `\`session_connect\` with target "${grant.target.card_id}"`
  return `\`session_connect\` with \`launch_grant\` "${grant.id}" and no target`
}

// The text the model is asked when the restart starts (and again after a turn it ended with nothing running and no ready said): finish its work, then say it is
// ready. Nothing is stopped for it. The plugin's own words: they are told while the dashboard refuses this session's server, when no instructions can be fetched
// for it.
export function restartAskText(): string {
  return `[50 ARMS] This session runs a 50 Arms version below the floor, so it restarts itself onto the new version once your work is safely finished. Nothing is stopped for you: start no new long work, let what is running (your sub-agents, background commands and test runs) finish, and keep your handoff note of where the work stands on the card or plan you hold up to date. Before you say you are ready, end yourself anything that would never finish on its own (a dev server, a watcher, a log tail, a monitor): the restart waits for everything that still runs, however long, and stops none of it. When you are at a safe point to switch, call the tool \`${RESTART_READY_TOOL}\` once (load it with ToolSearch first if it is not in your tool list), then end your turn. Say nothing else about it: a reply in words is not heard. The plugin forks this session once you have said you are ready and nothing of yours runs; a turn that starts later only delays that. The fork signs in as this same agent, takes over what you hold and carries on the work, and this session is archived. Do not start, detach or archive any session yourself.`
}

// What the ready tool answers the model: noted, noted before, or no restart is waiting for it (the run ended, or never started); a sub-agent's call is refused.
// It names what the plugin still sees running (`holding`, labels), so an agent can end anything that would never finish by itself before it ends its turn.
export type ReadySaid = 'noted' | 'again' | 'none'
export function readyAnswer(said: ReadySaid, holding: readonly string[]): string {
  if (said === 'none') return 'No restart is waiting for this session: nothing to do.'
  const lead = said === 'again' ? 'Already noted.' : 'Noted.'
  if (holding.length === 0) return `${lead} Nothing of yours runs now: the session restarts when your turn ends.`
  return `${lead} Still running, and waited for: ${holding.join('; ')}. The session restarts once these have ended and your turn has ended. Stop now (TaskStop) any of them that would never end by itself, a dev server, a watcher or a log tail: the restart stops none of them for you.`
}
export const READY_SUB_AGENT_REFUSED = 'Only the main session says it is ready to restart. Finish your own task and report to the session that started you.'

// The fork's prompt: the whole conversation comes with it, so it says only what the fork does first and that it carries on.
export function forkPromptText(grant: NonNullable<RestartRun['grant']>): string {
  return `[50 ARMS] You are the restarted continuation of this session, on the new 50 Arms version. Your first call is ${firstConnectOf(grant)}: it signs you in as the same team agent, ${grant.agentName}, and takes over what the previous session held, with no person approving. The previous session is archived once you are connected; never start, detach or archive a session for this. Then carry on the work exactly where the conversation above left it: re-read the newest handoff note and the cards you hold, and pick up any work that was waiting on sub-agents that finished before this restart.`
}

// The restart record this session writes for its fork, and the report the fork writes back, beside each other under the home directory: named by the
// predecessor's desktop session id, which the fork reads as its own parent session.
export const restartRecordPath = (home: string, appSessionId: string): string | null =>
  APP_SESSION_ID.test(appSessionId) ? `${home}/.config/danxbot/restart/${appSessionId}.json` : null
export const forkReportPath = (home: string, appSessionId: string): string | null =>
  APP_SESSION_ID.test(appSessionId) ? `${home}/.config/danxbot/restart/${appSessionId}.report.json` : null
// What a run waiting for its quiet point waits on, kept beside the record whenever it changes (`waitingRecordText`), so a run that never reaches its quiet point
// can be explained from outside the session.
export const waitingPath = (home: string, appSessionId: string): string | null =>
  APP_SESSION_ID.test(appSessionId) ? `${home}/.config/danxbot/restart/${appSessionId}.waiting.json` : null
export const waitingRecordText = (r: { release: string; at: number; asks: number; ready: boolean; askedAt: number | null; askEnded: boolean; waitingOn: string }): string => JSON.stringify({ v: 1, ...r })
// Where the predecessor leaves why the app would not archive it, for its fork to report (the predecessor's key has ended at the take-over, so it cannot).
export const archiveRefusedPath = (home: string, appSessionId: string): string | null =>
  APP_SESSION_ID.test(appSessionId) ? `${home}/.config/danxbot/restart/${appSessionId}.archive-refused.json` : null

// The record: the predecessor, the release it restarts for (the fork marks it done in its own run, so it never restarts for it again), the grant and what it
// hands over (the agent and the plan, card or ready place the fork must hold), the fork once its start answered, and when the fork took the record up
// (`taken_up_at`: its report and watch then never run again, whatever later connect it makes).
export type RestartRecord = {
  v: 1
  predecessor: string
  release: string
  grant_id: string
  agent_id: number
  agent_name: string
  target: RestartTarget
  fork_session_id: string | null
  written_at: number
  taken_up_at: number | null
}

export const recordText = (r: Omit<RestartRecord, 'v'>): string => JSON.stringify({ v: 1, ...r })

// A record as the predecessor wrote it; null for a text that is not one (the fork then reports nothing: it is no restart's fork).
export function parseRecord(text: string | null): RestartRecord | null {
  if (text === null) return null
  let r: any
  try {
    r = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(r) || r.v !== 1 || !isText(r.predecessor) || !isText(r.release) || !isText(r.grant_id) || typeof r.written_at !== 'number') return null
  if (typeof r.agent_id !== 'number' || !isText(r.agent_name)) return null
  const target = targetOf(r.target)
  if (target === null) return null
  if (r.fork_session_id !== null && !isText(r.fork_session_id)) return null
  if (r.taken_up_at !== null && typeof r.taken_up_at !== 'number') return null
  return { v: 1, predecessor: r.predecessor, release: r.release, grant_id: r.grant_id, agent_id: r.agent_id, agent_name: r.agent_name, target, fork_session_id: r.fork_session_id, written_at: r.written_at, taken_up_at: r.taken_up_at }
}

// The fork's own verdict on the take-over, from its own row read (`GET /api/plan-sessions/me`: `session` with its agent and hold, and `clientVersions`, stamped
// by the fork's own running server): it holds the record's agent and target and the dashboard no longer lists it as behind. `ok: false` names the first
// difference, which the fork reports as its handover failing.
export function judgeTakeOver(record: Pick<RestartRecord, 'agent_id' | 'agent_name' | 'target'>, me: unknown): { ok: true } | { ok: false; reason: string } {
  const session = isObject(me) && isObject(me.session) ? me.session : null
  const agentId = isObject(session?.agent) && typeof session.agent.id === 'number' ? session.agent.id : null
  if (agentId !== record.agent_id) return { ok: false, reason: `this fork signed in as agent ${agentId ?? 'none'}, not ${record.agent_name} (${record.agent_id})` }
  const planId = typeof session?.plan_id === 'number' ? session.plan_id : null
  const cardId = typeof session?.card_id === 'string' ? session.card_id : null
  const t = record.target
  // a session that waited on the ready list held nothing to take over: its agent alone proves the take-over, and a job given to the fork before its row is read is no mismatch
  const held = 'plan_id' in t ? planId === t.plan_id : 'card_id' in t ? cardId === t.card_id : true
  if (!held) return { ok: false, reason: `this fork holds ${planId !== null ? `PLAN-${planId}` : cardId ?? 'nothing'}, not what the previous session held` }
  const cv = isObject(me) ? me.clientVersions : undefined
  if (!isObject(cv) || typeof cv.outdated !== 'boolean') return { ok: false, reason: "the dashboard named no clientVersions for this fork, so its running version is unknown" }
  if (cv.outdated) return { ok: false, reason: `this fork still runs below the floor: ${behindText(cv)}` }
  return { ok: true }
}

function behindText(cv: Record<string, any>): string {
  const one = (name: string, c: unknown) => (isObject(c) ? `${name} ${c.version ?? 'none reported'} (floor ${c.required ?? 'none'})` : `${name} unknown`)
  return `${one('platform MCP', cv.mcp)}, ${one('plugin', cv.plugin)}`
}

// What the fork reports beside the record once it took over: who it is now, the agent and the plan or card its row names, the platform MCP version its own
// running server stamped (`clientVersions.mcp.version`), and its own verdict (`failed`: why the take-over is not right, null when it is). `read_failed`: its
// own row read never answered within its window (why; the agent, hold and version are then null and `failed` is null): a read that failed proves nothing,
// so it is never reported as a mismatch.
export type ForkReport = {
  v: 1
  fork_session_id: string
  agent_id: number | null
  plan_id: number | null
  card_id: string | null
  mcp_version: string | null
  failed: string | null
  read_failed: string | null
  at: number
}

export const reportText = (r: Omit<ForkReport, 'v'>): string => JSON.stringify({ v: 1, ...r })

// A report as the fork wrote it; a string naming the fault when the file holds no report (told as the restart's failure, never read as no report).
export function parseReport(text: string): ForkReport | string {
  let r: any
  try {
    r = JSON.parse(text)
  } catch {
    return 'the fork report is not JSON'
  }
  if (!isObject(r) || r.v !== 1 || !isText(r.fork_session_id) || typeof r.at !== 'number') return 'the fork report has no v 1, fork session id and time'
  const nullable = (v: unknown, ok: (v: unknown) => boolean) => v === null || ok(v)
  if (!nullable(r.agent_id, v => typeof v === 'number') || !nullable(r.plan_id, v => typeof v === 'number') || !nullable(r.card_id, isText)) return 'the fork report names no agent, plan or card in their shapes'
  if (!nullable(r.mcp_version, isText) || !nullable(r.failed, isText) || !nullable(r.read_failed, isText)) return 'the fork report names its version and verdict in no shape'
  return { v: 1, fork_session_id: r.fork_session_id, agent_id: r.agent_id, plan_id: r.plan_id, card_id: r.card_id, mcp_version: r.mcp_version, failed: r.failed, read_failed: r.read_failed, at: r.at }
}

// Whether a report shows the fork this run started connected as the grant's agent on its target, which is the take-over itself (the dashboard moves the agent
// to the fork at its first connect, and one agent is held by one session). `ok: false` names why it does not show it: the first difference, or the fork's own
// row read that failed. Neither proves that no take-over happened: the caller asks this session's own key before it stops the fork (keyEndedOf).
export function judgeReport(run: RestartRun, report: ForkReport): { ok: true } | { ok: false; reason: string } {
  const { grant, fork } = run
  if (grant === null || fork === null) return { ok: false, reason: 'the run holds no grant and fork to judge a report against' }
  if (report.fork_session_id !== fork.sessionId) return { ok: false, reason: `the report is from session ${report.fork_session_id}, not the fork ${fork.sessionId}` }
  if (report.read_failed !== null) return { ok: false, reason: `the fork could not read its own session row: ${report.read_failed}` }
  if (report.agent_id !== grant.agentId) return { ok: false, reason: `the fork signed in as agent ${report.agent_id ?? 'none'}, not ${grant.agentName} (${grant.agentId})` }
  const t = grant.target
  const held = 'plan_id' in t ? report.plan_id === t.plan_id : 'card_id' in t ? report.card_id === t.card_id : true
  if (!held) return { ok: false, reason: `the fork holds ${report.plan_id !== null ? `PLAN-${report.plan_id}` : report.card_id ?? 'nothing'}, not what this session held` }
  return { ok: true }
}

// Why the app did not archive a session, in its own words, from what it said: a session it keeps for the user (pinned, open on screen, still working) is
// refused as an error or as an ordinary answer ("Session ... was not archived: <why>"), and the text comes either way. The words after "not archived" are the
// reason, so a toast cut short still shows it; any other wording is kept whole. Whether the session was archived is the session's own record's to say, never this text.
const NOT_ARCHIVED = /\bnot archived\b:?/i
const ARCHIVE_REASON_MAX = 300
export function archiveReasonOf(said: string): string {
  const text = said.trim()
  const found = NOT_ARCHIVED.exec(text)
  const reason = found === null ? text : text.slice(found.index + found[0].length).trim()
  return (reason === '' ? 'the app gave no reason' : reason).slice(0, ARCHIVE_REASON_MAX)
}

// What the predecessor leaves for its fork when it could not archive itself: the app's reason, and the fork it is for (a later restart's fork ignores it).
export const archiveRefusalText = (reason: string, forkSessionId: string): string => JSON.stringify({ v: 1, reason, fork_session_id: forkSessionId })

// A refusal as the predecessor wrote it; null for a text that is not one (it may be one still being written: it is read again).
export function parseArchiveRefusal(text: string): { reason: string; fork_session_id: string } | null {
  let r: any
  try {
    r = JSON.parse(text)
  } catch {
    return null
  }
  return isObject(r) && r.v === 1 && isText(r.reason) && isText(r.fork_session_id) ? { reason: r.reason, fork_session_id: r.fork_session_id } : null
}

// The fork's one toast when the previous session could not be archived: which session to close first, then why.
export const archiveRefusedToast = (title: string | null, reason: string): string =>
  `50 Arms restart: close the previous session${title === null ? '' : ` "${title}"`} by hand, the app would not archive it: ${reason}`

// The person is told a failed restart in one toast: which step, and why. Before the take-over the session keeps working as it was; after it (detach or
// archive failing) the fork already carries the work on, and this session holds nothing.
export function failureToast(step: RestartStep | null, reason: string, title: string | null = null): string {
  // what to do comes first, since a toast is cut at FAILURE_TOAST_MAX and the reason is the longest part
  if (step === 'detach' || step === 'archive') return `50 Arms restart: Archive ${title === null ? 'this session' : `the session "${title}"`} by hand (the fork took over its work); "${step}" failed: ${reason}`
  return `50 Arms restart onto the new version failed${step === null ? '' : ` at "${step}"`}: ${reason}. This session keeps running; restart it by hand.`
}

// Nothing proven within the bounded wait: neither session is archived, and the person is told both run and which one to close: the one that does
// not hold the agent (a session that answers signed out holds nothing). What to do comes first, since a toast is cut at FAILURE_TOAST_MAX; why comes last.
export function undecidedToast(run: RestartRun, reason: string): string {
  const agent = run.grant?.agentName ?? 'the team agent'
  return `50 Arms restart: both this session and its fork are kept. Close the one that does not hold ${agent} (a session that answers signed out holds nothing). Why: ${reason}`
}

// A run that ended with nothing proven, whose session's key a later answer showed has ended: the fork took over after all, and this session holds nothing.
export const LATE_TAKE_OVER_TOAST = "50 Arms restart: the fork took over this session's work after all (this session's key has ended). Archive this session by hand."
// A run that archived its fork, whose session's key a later answer showed has ended: the fork connected by its grant in the moment before it was archived, so
// the archived fork holds the agent and its plan or card until its liveness lapses, and this session holds nothing.
export const ARCHIVED_FORK_TAKE_OVER_TOAST = "50 Arms restart: the fork took over this session's work just as it was archived, so the archived fork holds it until its liveness lapses. Archive this session by hand."

// A fork's watch as it starts, right after its connect: nothing judged yet; its own row read is retried until FORK_READ_WAIT_MS before the report says the read
// failed, and the whole judgement ends by FORK_JUDGE_WAIT_MS.
export function newForkWatch(parent: string, self: string, record: RestartRecord, now: number): ForkWatch {
  return { parent, self, hold: { agent_id: record.agent_id, agent_name: record.agent_name, target: record.target }, last: null, readUntil: now + FORK_READ_WAIT_MS, reportedUnread: false, until: now + FORK_JUDGE_WAIT_MS }
}

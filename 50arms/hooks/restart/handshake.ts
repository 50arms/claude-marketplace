// The restart of a desktop session whose platform MCP or plugin the dashboard refuses as below its version floor. Pure: no `$`, no clock, no files.
// register.tsx gathers the facts, hands them here and does what comes back.
//
// Why a restart. A session starts its platform MCP server once; after a release raises the floor, the dashboard refuses that server's calls (426
// `mcp_outdated`) until the session runs a newer one, and only a new process starts one. So the session hands itself over to a fork of itself:
//   1. update: the newest plugin and platform MCP are installed and recorded (the plugin's update step script), so the fork's server starts the new version;
//   2. quiet, stop: the model is asked once to stop its sub-agents and background commands and end its turn; the plugin waits until no turn,
//      no sub-agent and no background command of the session runs;
//   3. fork: a succession grant is written (the fork signs in as this session's same team agent and takes over its plan or card, and this session's key
//      ends at that moment), then the plugin starts the fork itself with the desktop app's start-session tool (`context: "fork"`): a hook may start a session,
//      a fork included, with no model turn;
//   4. handover: the fork's own plugin, once the fork's connect succeeded, writes a report (its session id, agent, plan or card, platform MCP and plugin
//      versions) beside this session's restart record; this session judges it against the grant and the floor;
//   5. detach, archive: only a report that matches detaches the fork to top level and archives this session. A fork that reports nothing in time, or
//      reports another agent, another plan or card, or an old version, is stopped (archived, which ends its process), this session is not archived, and the
//      failure is told.
// Only a session in auto or bypass permissions mode restarts: in any other mode the app would ask a person to approve the archive, and no step may ask a person.
// Every step is reported to the dashboard's restart progress route as it is taken (the "Upgrade required" toast shows it): this session reports update
// through handover; its key ends when the fork connects, so the fork reports detach, archive and done itself, as it sees them happen.

import type { RestartRun, RestartStep, RestartTarget } from '../../types'

export type { RestartRun, RestartStep, RestartTarget }

// The steps in the order they run, named as the dashboard's restart progress route names them; a run moves forward through them one at a time.
export const RESTART_STEPS: readonly RestartStep[] = ['update', 'quiet', 'stop', 'fork', 'handover', 'detach', 'archive', 'done']
// The route a session reports each step on (`{step, failed?}`); it refuses a step that is not the one after the last reported.
export const RESTART_PROGRESS_PATH = '/api/session-restart-progress'
// The session's own row, whose `clientVersions` says whether the "Upgrade required" toast lists it.
const SESSION_SELF_PATH = '/api/plan-sessions/me'
// The longest failure reason the route takes.
export const PROGRESS_FAILED_MAX = 300
// The steps this session reports itself; the later ones are the fork's to report, since this session's key ends when the fork connects.
export const PREDECESSOR_REPORTS: readonly RestartStep[] = ['update', 'quiet', 'stop', 'fork', 'handover']

// How long the fork has, from its start, to report that it signed in as this session's agent: a process start, its MCP server's start and the fork's first connect.
export const REPORT_DEADLINE_MS = 180_000
// How often the report file is looked for while it is awaited.
export const REPORT_POLL_MS = 2_000
// How often a session waiting for its quiet point looks again between turn ends (a sub-agent or a background command can end with no turn end).
export const QUIET_CHECK_MS = 5_000
// How long the fork's plugin looks for its predecessor's record after its connect (the predecessor names the fork in it right after the start answers).
export const RECORD_WAIT_MS = 10_000
// How long the fork, once it wrote its report, watches for its predecessor to detach it and archive itself before it reports the step that stalled.
export const FORK_FOLLOW_MS = 60_000
// The update step may run this long: it runs two package installs.
export const UPDATE_TIMEOUT_MS = 600_000
// The permission modes in which no step of the restart asks a person.
export const AUTOMATIC_MODES: readonly string[] = ['auto', 'bypassPermissions']

// The desktop app's servers and the tools of theirs the restart calls from a hook. In auto permission mode a hook's call meets the mode's classifier like a
// model's, so the plugin's own permission check allows exactly these, raised by the plugin only.
export const APP_START_SERVER = 'ccd_session'
export const APP_SESSION_SERVER = 'ccd_session_mgmt'
export const RESTART_APP_TOOLS: readonly string[] = [
  `mcp__${APP_START_SERVER}__start_session`,
  `mcp__${APP_SESSION_SERVER}__get_session`,
  `mcp__${APP_SESSION_SERVER}__detach_session`,
  `mcp__${APP_SESSION_SERVER}__archive_session`,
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

// One client the dashboard said is behind: the version the session's calls reported (null when they reported none) and the floor it must reach.
export type BehindClient = { have: string | null; need: string }

// The release a refusal names: which clients are behind and the floors they must reach. `key` names it once per release: a second refusal of the same
// release starts nothing, a refusal naming a higher floor is a new release.
export type OutdatedRelease = { key: string; mcp: BehindClient | null; plugin: BehindClient | null }

// The dashboard's "client below the floor" refusal (426 `mcp_outdated`, with `mcp` and `plugin` each `{have, need}` or null), as a dashboard answer carries it;
// null for any other answer, and for such a refusal whose floors cannot be read (no release can be named from it).
export function outdatedReleaseOf(status: number, body: unknown): OutdatedRelease | null {
  if (status !== 426 || !isObject(body) || body.error !== 'mcp_outdated') return null
  return releaseOf(behindOf(body.mcp), behindOf(body.plugin))
}

// The release a session's own row names as behind: `GET /api/plan-sessions/me` answers `clientVersions` (`{outdated, mcp: {version, required}, plugin:
// {version, required}}`, the check the "Upgrade required" toast lists a session by). A floor is per endpoint, so a session that never calls an endpoint whose
// floor rose is never refused; this tells it all the same. Null when the row is not outdated, and when `clientVersions` is missing or cannot be read (no verdict).
export function releaseOfClientVersions(body: unknown): OutdatedRelease | null {
  const cv = isObject(body) ? body.clientVersions : undefined
  if (!isObject(cv) || cv.outdated !== true) return null
  return releaseOf(belowFloorOf(cv.mcp), belowFloorOf(cv.plugin))
}

// The release a dashboard answer names, from the refusal of any call or from the session's own row read: what every answer the session gets is checked by.
export function releaseOfAnswer(method: string, path: string, status: number, body: unknown): OutdatedRelease | null {
  const refused = outdatedReleaseOf(status, body)
  if (refused !== null) return refused
  return method.toUpperCase() === 'GET' && path === SESSION_SELF_PATH && status >= 200 && status < 300 ? releaseOfClientVersions(body) : null
}

// `key` lists each client behind with its floor, the same for a refusal and a row read naming the same floors, so the same release starts one run.
function releaseOf(mcp: BehindClient | null | undefined, plugin: BehindClient | null | undefined): OutdatedRelease | null {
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

function behindOf(raw: unknown): BehindClient | null | undefined {
  if (raw === null || raw === undefined) return null
  if (!isObject(raw) || typeof raw.need !== 'string' || !STRICT_VERSION.test(raw.need)) return undefined
  if (raw.have !== null && (typeof raw.have !== 'string' || !STRICT_VERSION.test(raw.have))) return undefined
  return { have: raw.have, need: raw.need }
}

// Whether this release starts a restart: on a desktop session only (a headless dispatch ends by itself and never restarts), once per release, and never
// while another restart runs.
export function startsRestart(run: RestartRun | null, release: OutdatedRelease, desktopHosted: boolean): boolean {
  if (!desktopHosted) return false
  if (run === null) return true
  return run.release !== release.key && run.outcome !== 'running'
}

export function newRun(release: OutdatedRelease, now: number): RestartRun {
  return { release: release.key, mcp: release.mcp, plugin: release.plugin, step: null, outcome: 'running', reason: null, startedAt: now, askedAt: null, askEnded: false, appSessionId: null, grant: null, fork: null }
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

// What the session is doing, as the plugin tracks it: whether a main turn ended since the model was asked to wrap up, whether one runs now, its running
// sub-agents and its background commands.
export type Activity = { askEnded: boolean; turnRunning: boolean; subAgents: number; shells: number }

// Where a session waiting to restart stands: the model has not yet ended a turn since it was asked, or its turn runs (still waiting for the quiet point); its
// turn ended but sub-agents or background commands still run (they are stopping); or nothing runs (the quiet point: ready to fork). The ask's own turn must
// end first, so a session that was idle when asked never forks before the model has stopped its work.
export function quietStep(a: Activity): 'waiting' | 'stopping' | 'ready' {
  if (!a.askEnded || a.turnRunning) return 'waiting'
  if (a.subAgents > 0 || a.shells > 0) return 'stopping'
  return 'ready'
}

// The body of one progress report: the step, and the reason it failed when it did (cut to the longest the route takes).
export function progressBody(step: RestartStep, failed: string | null): { step: RestartStep; failed?: string } {
  return failed === null ? { step } : { step, failed: failed.slice(0, PROGRESS_FAILED_MAX) }
}

// The step a failed run reports as failed, when this session can still report it: the step it is on (`update` for a run that failed before its first
// step); null from detach on, which the fork reports instead (this session's key ended at the fork's connect).
export function failedStepToReport(step: RestartStep | null): RestartStep | null {
  if (step === null) return 'update'
  return PREDECESSOR_REPORTS.includes(step) ? step : null
}

// What the fork sees of its predecessor while it follows the hand-off: whether it was moved to top level (the app's `detached` on its own record) and
// whether the predecessor is archived (`isArchived` on the predecessor's record).
export type ForkSight = { detached: boolean; parentArchived: boolean }

// The steps the fork reports now, after `last` (the last one reported; the predecessor reported handover before the fork's connect): detach once it was
// detached, then archive and done once the predecessor is archived. The predecessor archives itself only after it detached the fork, so an archive is never
// reported before the detach.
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

// The text the model is told once, when the restart starts: what it does before the plugin forks the session. The plugin's own words: they are told while the
// dashboard refuses this session's server, when no instructions can be fetched for it.
export function restartAskText(): string {
  return '[50 ARMS] This session runs a 50 Arms version below the floor, so it restarts itself onto the new version now. Stop your sub-agents (TaskStop) and every background command you started, write a handoff note of where the work stands on the card or plan you hold, then end your turn. Start nothing new. When nothing runs, the plugin forks this session: the fork signs in as this same agent, takes over what you hold and carries on the work, and this session is archived. Do not start, detach or archive any session yourself.'
}

// The fork's prompt: the whole conversation comes with it, so it says only what the fork does first and that it carries on.
export function forkPromptText(grant: NonNullable<RestartRun['grant']>): string {
  return `[50 ARMS] You are the restarted continuation of this session, on the new 50 Arms version. Your first call is ${firstConnectOf(grant)}: it signs you in as the same team agent, ${grant.agentName}, and takes over what the previous session held, with no person approving. The previous session is archived once you are connected; never start, detach or archive a session for this. Then carry on the work exactly where the conversation above left it: re-read the newest handoff note and the cards you hold, and restart any sub-agent work that was stopped.`
}

// The restart record this session writes for its fork, and the report the fork writes back, beside each other under the home directory: named by the
// predecessor's desktop session id, which the fork reads as its own parent session.
export const restartRecordPath = (home: string, appSessionId: string): string | null =>
  APP_SESSION_ID.test(appSessionId) ? `${home}/.config/danxbot/restart/${appSessionId}.json` : null
export const forkReportPath = (home: string, appSessionId: string): string | null =>
  APP_SESSION_ID.test(appSessionId) ? `${home}/.config/danxbot/restart/${appSessionId}.report.json` : null

export type RestartRecord = { v: 1; predecessor: string; grant_id: string; fork_session_id: string | null; written_at: number }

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
  if (!isObject(r) || r.v !== 1 || !isText(r.predecessor) || !isText(r.grant_id) || typeof r.written_at !== 'number') return null
  if (r.fork_session_id !== null && !isText(r.fork_session_id)) return null
  return { v: 1, predecessor: r.predecessor, grant_id: r.grant_id, fork_session_id: r.fork_session_id, written_at: r.written_at }
}

// What the fork reports once its connect succeeded: who it is, the agent and the plan or card its session row now names, and the versions it runs.
export type ForkReport = {
  v: 1
  fork_session_id: string
  agent_id: number | null
  plan_id: number | null
  card_id: string | null
  mcp_version: string | null
  plugin_version: string | null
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
  if (!nullable(r.mcp_version, isText) || !nullable(r.plugin_version, isText)) return 'the fork report names its versions in no shape'
  return { v: 1, fork_session_id: r.fork_session_id, agent_id: r.agent_id, plan_id: r.plan_id, card_id: r.card_id, mcp_version: r.mcp_version, plugin_version: r.plugin_version, at: r.at }
}

// Whether the fork's report shows the hand-off this run asked for: the fork it started, connected as the grant's agent, holding the grant's plan or card, on a
// platform MCP and plugin at or above the floors the refusal named. `ok: false` names the first difference (the run then archives nothing).
export function judgeReport(run: RestartRun, report: ForkReport): { ok: true } | { ok: false; reason: string } {
  const { grant, fork } = run
  if (grant === null || fork === null) return { ok: false, reason: 'the run holds no grant and fork to judge a report against' }
  if (report.fork_session_id !== fork.sessionId) return { ok: false, reason: `the report is from session ${report.fork_session_id}, not the fork ${fork.sessionId}` }
  if (report.agent_id !== grant.agentId) return { ok: false, reason: `the fork signed in as agent ${report.agent_id ?? 'none'}, not ${grant.agentName} (${grant.agentId})` }
  const t = grant.target
  const held = 'plan_id' in t ? report.plan_id === t.plan_id : 'card_id' in t ? report.card_id === t.card_id : report.plan_id === null && report.card_id === null
  if (!held) return { ok: false, reason: `the fork holds ${report.plan_id !== null ? `PLAN-${report.plan_id}` : report.card_id ?? 'nothing'}, not what this session held` }
  const below = (have: string | null, client: BehindClient | null, what: string): string | null => {
    if (have === null || !STRICT_VERSION.test(have)) return `the fork reports no ${what} version`
    if (client !== null && compareVersions(have, client.need) < 0) return `the fork runs ${what} ${have}, below the floor ${client.need}`
    return null
  }
  const old = below(report.mcp_version, run.mcp, 'platform MCP') ?? below(report.plugin_version, run.plugin, 'plugin')
  return old === null ? { ok: true } : { ok: false, reason: old }
}

// The recorded platform MCP version the plugin's server launcher starts (`<plugin data>/dashboard-mcp/current`, one `x.y.z` line); null for a text that is not one.
export function recordedMcpVersionOf(text: string | null): string | null {
  const v = text?.trim() ?? ''
  return STRICT_VERSION.test(v) ? v : null
}

// The person is told a failed restart in one toast: which step, and why. The session keeps working as it was.
export const failureToast = (step: RestartStep | null, reason: string): string =>
  `50 Arms restart onto the new version failed${step === null ? '' : ` at "${step}"`}: ${reason}. This session keeps running; restart it by hand.`

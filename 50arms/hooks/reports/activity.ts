// the activity rows a plan-connected session reports (`POST /api/plan-sessions/me/activity`), so the dashboard's running set
// opens and closes with the session's sub-agents and background shells. Pure: register.tsx decides when and calls the dashboard.
//
// The row is the stats wire's `ActivityChange` (the session-telemetry wire): the server parses it strictly
// (every one of these keys, no other) and merges it into the stored row: `startedAt` keeps the earliest, `lastActivityAt` the latest,
// and the latest `finishedAt` stands only while no activity is later than it by more than the server's resume grace (10 s): a sub-agent
// resumed after its finish (SendMessage) reopens its row with its next report, and a late write of an earlier finish never closes it.

import { subagentKey } from '../compaction/subagent-key'
import { reportedLabel } from './label'

export const ACTIVITY_PATH = '/api/plan-sessions/me/activity'

export type ActivityChange = {
  kind: 'agent' | 'bash'
  activityId: string
  agentType: string | null
  description: string | null
  startedAt: number
  lastActivityAt: number
  finishedAt: number | null
  parentActivityId: string | null
  effort: string | null
  currentActivity: string | null
  endStatus: null
  briefIssueId: string | null
}

// the closes owed before the session leaves its plan or moves to another are posted within this, so a dead dashboard never holds
// the leave; past it the leave goes on and the failure is one toast.
export const LEAVE_CLOSE_DEADLINE_MS = 3_000

// A running sub-agent re-posts its row at most this often from its own tool calls, so one working for minutes never reads as silent
export const LIVENESS_MS = 60_000

// The facts only a transcript knows (who spawned it, effort, its current tool call, how it ended, its card) are sent unknown; the server
// never lets an unknown erase a stored value, so a close sent with no label keeps the label its start carried.
const UNKNOWN_FACTS = { parentActivityId: null, effort: null, currentActivity: null, endStatus: null, briefIssueId: null } as const

function row(kind: ActivityChange['kind'], activityId: string, agentType: string | null, description: string | null, at: number, finishedAt: number | null): ActivityChange {
  return { kind, activityId, agentType, description, startedAt: at, lastActivityAt: at, finishedAt, ...UNKNOWN_FACTS }
}

// One sub-agent: running (`finishedAt` null) or finished at `finishedAt`. `activityId` is already the sub-agent's `subagentKey` (compaction/subagent-key.ts). A sub-agent's
// label is its transcript sidecar's, which the dashboard's own reader reports; the plugin sends none.
export function agentRow(activityId: string, agentType: string | null, at: number, finishedAt: number | null): ActivityChange {
  return row('agent', activityId, agentType, null, at, finishedAt)
}

// The report of a new process's live sub-agents that 50 Arms is still owed: when the process started, how many tries failed, and whether the person was told of one.
export type LiveAgentsReport = { processStartedAt: number; tries: number; told: boolean } | null
export const liveAgentsReportOf = (processStartedAt: number): LiveAgentsReport => ({ processStartedAt, tries: 0, told: false })

// A try with no answer within this has failed, and the next one is due.
export const LIVE_AGENTS_DEADLINE_MS = 3_000
export const REPORT_RETRY_MS = 2_000
export const REPORT_RETRY_MAX_MS = 60_000

// The wait after failed try number `tries` (1 for the first) of a report owed until 50 Arms takes it: doubled each time, up to the longest.
export const reportWaitMs = (tries: number): number => Math.min(REPORT_RETRY_MS * 2 ** (tries - 1), REPORT_RETRY_MAX_MS)

// The body that names the sub-agents this process has alive by their activity ids (`agent-<id>`), from the bare ids the engine gives: the dashboard ends every open sub-agent row of the
// session it leaves out (an empty list ends them all) that showed no sign of life since `processStartedAt`, so a copy that lands late ends no sub-agent this process runs. Sent only by a new process: inside
// one process (a /clear, a /compact) a background sub-agent is still alive whether this plugin saw it or not.
export function liveAgentsBody(runningBareIds: readonly string[], processStartedAt: number): { liveAgents: string[]; processStartedAt: number } {
  return { liveAgents: runningBareIds.map(subagentKey), processStartedAt }
}

// One background shell, keyed by its background task id: the id the Bash result names (`backgroundTaskId`) is the id the engine's
// `background_tasks` snapshot lists it under (observed live), which is what lets a Stop close it. `label`: the
// shell call's redacted description (label.ts `labelOf`), cut to the longest a row carries, on its start; null on its end, which keeps the start's.
export function shellRow(taskId: string, label: string | null, at: number, finishedAt: number | null): ActivityChange {
  return row('bash', taskId, null, label === null ? null : reportedLabel(label), at, finishedAt)
}

// The shells this session opened that the snapshot no longer lists as running: they ended (the engine's list holds only work in flight).
// Replaces the old "no event ends a background shell" rule (every start must get its end).
export function endedShells(opened: readonly string[], tasks: readonly { id: string; status: string }[]): string[] {
  const running = new Set(tasks.filter(t => t.status === 'running').map(t => t.id))
  return opened.filter(id => !running.has(id))
}

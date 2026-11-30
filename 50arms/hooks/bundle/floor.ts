import { foregroundLockNotice } from '../context/foreground'
import { diskFaultLine, floorsUnavailableLine } from '../context/disk'
import { delayedLine, refusedLine, stalledLine, stoppedLine } from '../relay/text'
import { machineRegisteredNote } from '../plan/registration'
import { permissionExpiredNote, revokeNote, signInApprovedNote, signInDeniedNote, signInExpiredNote, signInNote } from '../plan/notes'
import { failureLine } from './reports'
import type { FloorReason, HoldReason } from '../../types'

export type { FloorReason, HoldReason }

// The floor: the few texts the plugin ships for the moments no bundle can exist. Everything else an agent is told at a hook moment comes from the
// bundle. The plugin is the floor's one home: it reports the set to 50 Arms (so the app can list it read-only) and never reads one back.
// Pure: each value a line carries (a reason, a date, a version) is a `{{slot:name}}` placeholder filled at run time, never one session's value baked in.



// What a person who is not signed in is told at a startup, in place of every 50 Arms text: 50 Arms cannot be asked before the sign-in.
export const SIGN_IN_INVITATION =
  "50 Arms is installed in this session. When the person wants to plan or build something, you may mention once that 50 Arms can track it as a plan with cards, and that the Sign in button on the 50 Arms band connects this session. Don't push it, and continue normally if they don't sign in."

// While the bundle is being fetched again (a deploy restart takes about 35 s), the agent is told this once; its tool calls run (dan, 2026-11-28: a failed fetch never holds a tool call).
export const LOADING_LINE =
  '[50 ARMS] Your instructions from 50 Arms are loading: they could not be delivered yet ({{slot:reason}}). Keep working: nothing is held, and they arrive with a later tool result.'

const HELD_OPENING =
  '[50 ARMS] CRITICAL: 50 Arms could not deliver this agent its instructions ({{slot:reason}}), and has tried since {{slot:since}}. This is a critical 50 Arms bug. Tell the person now, naming the reason and the time, then keep working without them: no tool call is held, and the plugin keeps fetching them.'

// The hold line of each reason: the opening, then what is specific to it.
export const HOLD_LINES: Record<HoldReason, string> = {
  dashboard_unreachable: `${HELD_OPENING} The 50 Arms dashboard has been unreachable since {{slot:unreachable_since}}.`,
  fetch_failed: `${HELD_OPENING} The fetch of the instructions failed or was refused.`,
  plugin_outdated: `${HELD_OPENING} The 50 Arms plugin is too old to read them: it must be updated to version {{slot:need_version}} or later (tell the person to update it, then start a new session).`,
  key_revoked: `${HELD_OPENING} This session's 50 Arms key was revoked: the person must sign in again.`,
  relay_broken: `${HELD_OPENING} The relay that tells this session when its instructions change is broken and the check for a change also failed: tell the person to reconnect the 50 Arms dashboard server (/mcp) or start a new session.`,
  // the running MCP server is older than the plugin and refused a key the fetch sends. Nothing the session can run fixes it (the desktop app's connector reconnect re-dials
  // only a failed server, and a stale one still answers), so the fix is the person's: revert the plugin release, or restart the session, which starts the newest server.
  stale_mcp: `${HELD_OPENING} The fix: revert the plugin release, or restart the session.`,
  classifier_refused: `${HELD_OPENING} The permission classifier refused the plugin's own call to 50 Arms: tell the person to allow the plugin's server in their permissions.`,
}

// The plugin events a line that has no event of its own is told on: every moment an agent context is started or a tool call's result carries the notice, and the prompt that tells a held main conversation. A hook that tells any
// other event never passes a hold line through (`textsOf`), so this list is the only source of the moments a loading or hold line is told on.
export const TOLD_ON = ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear', 'subagent.start', 'subagent.compacted', 'tool.before', 'prompt.submit'] as const

// The catalog events that name a reason of their own; the line is told under that event.
const OWN_EVENT: Partial<Record<FloorReason, string>> = {
  signed_out: 'signed_out',
  dashboard_unreachable: 'dashboard.unreachable',
  relay_broken: 'relay.broken',
  key_revoked: 'key.revoked',
}

const TEXTS: Record<FloorReason, string> = { signed_out: SIGN_IN_INVITATION, loading: LOADING_LINE, ...HOLD_LINES }

const REASONS = Object.keys(TEXTS) as FloorReason[]

// The other texts the plugin must be able to say when the server cannot be reached or the session is not signed in. Each is the plugin's own function, called with a
// `{{slot:name}}` placeholder where the session's value goes, so the set carries the very words the plugin tells and never a copy. Two kinds: what to do when the session is not connected to 50 Arms
// (the relay failure lines, the revoked-key note, the sign-in notes, the expired permission request) and how to report an error to the person (the failed report, the foreground-lock notice, the disk
// check's fault lines). Told under the catalog event nearest to when each is told.
const slot = (name: string): string => `{{slot:${name}}}`

export type NoticeReason =
  | 'relay_stopped' | 'relay_refused' | 'relay_delayed' | 'relay_stalled'
  | 'revoke_note' | 'revoke_note_failed'
  | 'sign_in_note_no_target' | 'sign_in_note_refused' | 'sign_in_note_connected' | 'sign_in_approved' | 'sign_in_approved_no_target' | 'sign_in_denied' | 'sign_in_expired'
  | 'permission_expired' | 'machine_registered'
  | 'report_failed' | 'foreground_lock' | 'disk_check_failed' | 'disk_floors_unavailable'

const NOTICES: { reason: NoticeReason; event: string; text: string }[] = [
  { reason: 'relay_stopped', event: 'relay.broken', text: stoppedLine(slot('detail'), slot('fix')) },
  { reason: 'relay_refused', event: 'relay.broken', text: refusedLine(slot('detail'), slot('fix')) },
  { reason: 'relay_delayed', event: 'relay.broken', text: delayedLine(slot('message')) },
  { reason: 'relay_stalled', event: 'relay.broken', text: stalledLine(slot('seconds')) },
  { reason: 'revoke_note', event: 'key.revoked', text: revokeNote({ ended: true }) },
  { reason: 'revoke_note_failed', event: 'key.revoked', text: revokeNote({ ended: false }) },
  { reason: 'sign_in_note_no_target', event: 'signed_out', text: signInNote(null, true) },
  { reason: 'sign_in_note_refused', event: 'signed_out', text: signInNote(slot('target'), false) },
  { reason: 'sign_in_note_connected', event: 'signed_out', text: signInNote(slot('target'), true) },
  { reason: 'sign_in_approved', event: 'signed_out', text: signInApprovedNote(slot('code'), slot('target')) },
  { reason: 'sign_in_approved_no_target', event: 'signed_out', text: signInApprovedNote(slot('code'), null) },
  { reason: 'sign_in_denied', event: 'signed_out', text: signInDeniedNote(slot('code')) },
  { reason: 'sign_in_expired', event: 'signed_out', text: signInExpiredNote(slot('code')) },
  { reason: 'permission_expired', event: 'key.revoked', text: permissionExpiredNote({ code: slot('code'), permissions: [slot('permissions')] }) },
  // told before any sign-in, when no bundle can be read, so it is plugin text and never a policy
  { reason: 'machine_registered', event: 'signed_out', text: machineRegisteredNote(slot('code')) },
  { reason: 'report_failed', event: 'dashboard.unreachable', text: failureLine(slot('reason')) },
  { reason: 'foreground_lock', event: 'session.start', text: foregroundLockNotice(slot('reason')) },
  { reason: 'disk_check_failed', event: 'session.start', text: diskFaultLine(new Error(slot('detail'))) },
  { reason: 'disk_floors_unavailable', event: 'session.start', text: floorsUnavailableLine(slot('floors_path')) },
]

export type FloorLine = { reason: FloorReason | NoticeReason | WorkflowEvent; event: string; text: string }

// The whole set, one line per (reason, event): a reason with an event of its own under it, any other under each moment it is told on. Sent as PUT /api/plan-sessions/me/plugin-floor.
export function floorLines(): FloorLine[] {
  const held = REASONS.flatMap(reason => {
    const own = OWN_EVENT[reason]
    const events: readonly string[] = own === undefined ? TOLD_ON : [own]
    return events.map(event => ({ reason, event, text: TEXTS[reason] }))
  })
  const workflow = (Object.keys(WORKFLOW_FLOORS) as WorkflowEvent[]).map(event => ({ reason: event, event, text: WORKFLOW_FLOORS[event] }))
  return [...held, ...NOTICES, ...workflow]
}

export const floorBody = (pluginVersion: string) => ({ plugin_version: pluginVersion, lines: floorLines() })

export type FloorValues = Record<string, string>

// A floor line as the agent reads it: the placeholders filled with this session's values. A value the caller did not give is named, never left blank.
export function floorText(reason: FloorReason, values: FloorValues): string {
  return fillFloor(TEXTS[reason], values)
}

const fillFloor = (text: string, values: FloorValues): string => text.replace(/\{\{slot:([a-z_][a-z0-9_]*)\}\}/g, (_all, name: string) => values[name] ?? `[${name} unknown]`)

// The 50 Arms workflow texts an agent is told at a moment the plugin itself recognises (a Stop check that finds work idle, a refused sub-agent start, a queued job): each is a policy on the plugin event
// of its own name, rendered from the bundle. The line here is its floor, told only when no bundle text arrives (a bundle that cannot be read, a context held), with the same slots filled. Never read back from the app.
export const PACING_STOP =
  'Record any unrecorded state on the card it concerns, pause with PUT /api/plan-sessions/me/pause {waits_on: "pacing"}, do not do the work yourself, and wait until you are told to continue.'
const DESIGNER_HEAD =
  "The board's plan-design review grade is {{slot:design_grade_model}} at {{slot:design_grade_effort}} effort, so a screen design runs on {{slot:design_floor_model}} or better at {{slot:design_floor_effort}} effort or higher"
const PACING_FLOOR = `Usage pacing: {{slot:pacing_cause}}. {{slot:ticket_text}}${PACING_STOP}`

export const WORKFLOW_FLOORS = {
  'turn.stop.held_idle':
    'You hold {{slot:card_count}} card(s) nobody is working: {{slot:card_list}}. Work each now (a sub-agent), or record on the card why it waits and release it with `DELETE /api/issues/<id>/assigned-agent` (or `rollback_pickup` without `keep_assignment`). A card nobody is working is assigned to no agent.',
  'turn.stop.ready_cards':
    'Your plan has {{slot:card_count}} ready, unblocked card(s) nobody is working: {{slot:card_list}}. Dispatch each now, or record on the card why it cannot run (dependency, problem, block).',
  'turn.stop.review_runnable':
    'Your plan has {{slot:card_count}} card(s) whose plan review can run now while their build waits: {{slot:card_list}}. Start each review now, or record on the card why it cannot run (problem, block).',
  'subagent.refused.pacing_level': PACING_FLOOR,
  'subagent.refused.pacing_budget': PACING_FLOOR,
  'subagent.refused.designer_effort_unknown': `${DESIGNER_HEAD}, and the plugin cannot tell which effort the agent type {{slot:agent_type}} runs on.`,
  'subagent.refused.designer_below_floor': `${DESIGNER_HEAD}, and this designer start runs on {{slot:requested_model}} at {{slot:requested_effort}} effort.`,
  'subagent.refused.designer_fix_agent_type':
    "Start the designer again on {{slot:cheapest_agent_type}} (the cheapest of the plugin's agent types that meets it), and drop or change any model parameter so it is not below {{slot:design_floor_model}}.",
  'subagent.refused.designer_fix_none': "None of the plugin's agent types runs at that floor, so no designer can start on this board until one does.",
  'session.job.queued':
    "50 Arms assigned this session queued job {{slot:item}}, and the session has already taken it for you: never call its take route. Its worktree is ready at {{slot:worktree_path}}, on {{slot:branch}} at {{slot:commit_sha}}: work there by its absolute path and `git -C`, and never cd into it. Do what its `instruction` says. The job, as its take answered it:
{{slot:job_answer}}",
  'session.job.queued_no_worktree':
    '50 Arms assigned this session queued job {{slot:item}}, and the session has already taken it for you: never call its take route. It names no worktree to work in. Do what its `instruction` says. The job, as its take answered it:
{{slot:job_answer}}',
  'session.job.handed_back':
    '50 Arms assigned this session {{slot:job_label}}, and the session took it, but could not prepare it: {{slot:job_error}}. The session handed the job back to the queue, so it no longer holds it: do not work it and never call its take route. If the cause is on this machine (a damaged install, a stale worktree, a missing tool), repair it now, before 50 Arms offers the job again; otherwise tell the person what failed.',
} as const

export type WorkflowEvent = keyof typeof WORKFLOW_FLOORS

// The words of a workflow moment: the bundle's text for its event when one arrived (`told`), else the floor line with the same slots.
export const workflowText = (event: WorkflowEvent, slots: FloorValues, told: string | null): string => told ?? fillFloor(WORKFLOW_FLOORS[event], slots)

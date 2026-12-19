import { foregroundLockNotice } from '../context/foreground'
import { diskFaultLine, floorsUnavailableLine } from '../context/disk'
import { STALE_MCP_FIX, delayedLine, refusedLine, stalledLine, stoppedLine } from '../relay/text'
import { machineRegisteredNote } from '../plan/registration'
import { permissionExpiredNote, revokeNote, signInApprovedNote, signInDeniedNote, signInExpiredNote, signInNote } from '../plan/notes'
import { failureLine } from './reports'
import type { FloorReason, HoldReason } from '../../types'

export type { FloorReason, HoldReason }

// The floor: the few texts the plugin ships for the moments no bundle can exist. Everything else an agent is told at a hook moment comes from the
// bundle. The plugin is the floor's one home: it reports the set to 50 Arms (so the app can list it read-only) and never reads one back.
// Pure: each value a line carries (a reason, a date, a version) is a `{{slot:name}}` placeholder filled at run time, never one session's value baked in.



// What a session that is not signed in is told at a startup, in place of every 50 Arms text: 50 Arms cannot be asked before the sign-in. A plan or card named by its ref is an order
// to connect to it, so it connects at once with that ref as the target; a bare "ready" or mention of 50 Arms joins the ready queue (a sign-in with no target puts the session on its
// folder's ready list); work that 50 Arms could track, named by no ref, is asked about first; anything else is no 50 Arms matter.
export const SIGN_IN_INVITATION =
  '50 Arms is installed in this session but not signed in. When the person names a 50 Arms plan or card by its ref (`PLAN-` and its number, or a card id such as `ABC-123`), call `session_connect` with that ref as `target` at once, without asking first: it signs this session in (the person approves once) and connects it to that plan or card. When the person says "ready", "ready 50 arms" or otherwise mentions 50 Arms without saying what to do, call `session_connect` with no target at once: it signs this session in and puts it on this folder\'s ready list for queued work. When their message is about planning, cards or work that 50 Arms could track but names no plan or card ref, ask them once whether to connect to 50 Arms to plan it. Otherwise assume no 50 Arms connection and continue normally.'

// While the bundle is being fetched again (a deploy restart takes about 35 s), an agent that is owed texts is told this once; its tool calls run (dan, 2026-11-28: a failed fetch never holds a tool call).
export const LOADING_LINE =
  '[50 ARMS] Your instructions from 50 Arms are loading: they could not be delivered yet ({{slot:reason}}). Keep working: nothing is held, and they arrive with a later tool result.'

// The same, for an agent that is owed nothing: it has its instructions, and only whether they changed is unknown.
export const UNCONFIRMED_LINE =
  '[50 ARMS] 50 Arms could not be asked just now whether your instructions changed ({{slot:reason}}). The instructions you already have still apply: keep working, nothing is held.'

const HELD_OPENING =
  '[50 ARMS] CRITICAL: 50 Arms could not deliver this agent its instructions ({{slot:reason}}), and has tried since {{slot:since}}. This is a critical 50 Arms bug. Tell the person now, naming the reason and the time, then keep working without them: no tool call is held, and the plugin keeps fetching them.'

// The hold line of each reason: the opening, then what is specific to it.
export const HOLD_LINES: Record<HoldReason, string> = {
  dashboard_unreachable: `${HELD_OPENING} The 50 Arms dashboard has been unreachable since {{slot:unreachable_since}}.`,
  fetch_failed: `${HELD_OPENING} The fetch of the instructions failed or was refused.`,
  plugin_outdated: `${HELD_OPENING} The 50 Arms plugin is too old to read them: it must be updated to version {{slot:need_version}} or later. The fix: {{slot:fix}}.`,
  key_revoked: `${HELD_OPENING} This session's 50 Arms key was revoked: the person must sign in again.`,
  relay_broken: `${HELD_OPENING} The relay that tells this session when its instructions change is broken and the check for a change also failed. The fix: {{slot:fix}}.`,
  // the running MCP server is older than the plugin and refused a key the fetch sends. Nothing the session can run fixes it (the desktop app's connector reconnect re-dials
  // only a failed server, and a stale one still answers), so the fix is the person's, or the session's update in place.
  stale_mcp: `${HELD_OPENING} The fix: {{slot:fix}}.`,
  classifier_refused: `${HELD_OPENING} The permission classifier refused the plugin's own call to 50 Arms: tell the person to allow the plugin's server in their permissions.`,
}

// The `fix` slot of the hold lines a newer plugin or a new platform MCP server ends, in a session with no update under way (`fixFor` names the update in place of it while one is).
export const HOLD_FIXES: Partial<Record<HoldReason, string>> = {
  plugin_outdated: 'tell the person to update the plugin, then start a new session',
  relay_broken: 'tell the person to reconnect the 50 Arms dashboard server (/mcp) or start a new session',
  stale_mcp: STALE_MCP_FIX,
}

// What opens the system prompt of a sub-agent's own agent type, made for its start from a structured brief (hooks/builder/card-type.ts), before the agent profile instruction the plugin places after it: the sub-agent
// starts with its role and the behavior policies of its card or job (a plan, a behavior policy or group, the behavior library) already in hand, so it is told not to fetch them and not to hold the card or plan.
// No bundle event reaches a system prompt.
export const CARD_TYPE_BASE =
  "[50 ARMS] You are a sub-agent started by another agent for part of its work on a card or job. Your agent role and its behavior policies follow, below this line, as the agent profile instruction gives them: they are already yours, so never fetch that instruction, and never connect to, pick up or hold the card or plan. Your task is the brief you are given."

// The plugin events an unconfirmed, loading or hold line is told on: every moment an agent context is started or a tool call's result carries the notice, and the prompt that tells a held main conversation. A hook that tells any
// other event never passes a hold line through (`textsOf`), except the reason of a refused sub-agent start, which is itself the result of a tool call (`refusalWords`).
export const TOLD_ON = ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear', 'subagent.start', 'subagent.compacted', 'tool.before', 'prompt.submit'] as const

// The moments the floor send lists an unconfirmed, loading or hold line under: the main conversation's role moment (`session.bind`) and the sub-agent moments. The four retired session keys (start, resume, after_compaction, after_clear) are never named, nor `tool.before` and `prompt.submit`, which repeat the same
// texts. What an agent is told stays `TOLD_ON`; only the reported list is narrower. A reason that once had an event of its own is reported under these same moments.
export const REPORTED_ON = ['session.bind', 'subagent.start', 'subagent.compacted'] as const

const TEXTS: Record<FloorReason, string> = { signed_out: SIGN_IN_INVITATION, unconfirmed: UNCONFIRMED_LINE, loading: LOADING_LINE, ...HOLD_LINES }

const REASONS = Object.keys(TEXTS) as FloorReason[]

// Whether a text is a line that says a context's instructions are late (the unconfirmed, loading or hold line): each begins with its own words up to its first slot.
const LATE_OPENINGS = REASONS.filter(r => r !== 'signed_out').map(r => TEXTS[r].slice(0, TEXTS[r].indexOf('{{slot:')))
export const isLateLine = (text: string): boolean => LATE_OPENINGS.some(opening => text.startsWith(opening))

// The other texts the plugin must be able to say when the server cannot be reached or the session is not signed in. Each is the plugin's own function, called with a
// `{{slot:name}}` placeholder where the session's value goes, so the set carries the very words the plugin tells and never a copy. Two kinds: what to do when the session is not connected to 50 Arms
// (the relay failure lines, the revoked-key note, the sign-in notes, the expired permission request) and how to report an error to the person (the failed report, the foreground-lock notice, the disk
// check's fault lines). Each is reported under `session.bind` (set once in `floorLines`).
const slot = (name: string): string => `{{slot:${name}}}`

export type NoticeReason =
  | 'relay_stopped' | 'relay_refused' | 'relay_delayed' | 'relay_stalled'
  | 'revoke_note' | 'revoke_note_failed'
  | 'sign_in_note_no_target' | 'sign_in_note_refused' | 'sign_in_note_connected' | 'sign_in_approved' | 'sign_in_approved_no_target' | 'sign_in_denied' | 'sign_in_expired'
  | 'permission_expired' | 'machine_registered'
  | 'report_failed' | 'foreground_lock' | 'disk_check_failed' | 'disk_floors_unavailable'
  | 'card_type_base'

const NOTICES: { reason: NoticeReason; text: string }[] = [
  { reason: 'relay_stopped', text: stoppedLine(slot('detail'), slot('fix')) },
  { reason: 'relay_refused', text: refusedLine(slot('detail'), slot('fix')) },
  { reason: 'relay_delayed', text: delayedLine(slot('message')) },
  { reason: 'relay_stalled', text: stalledLine(slot('seconds')) },
  { reason: 'revoke_note', text: revokeNote({ ended: true }) },
  { reason: 'revoke_note_failed', text: revokeNote({ ended: false }) },
  { reason: 'sign_in_note_no_target', text: signInNote(null, true) },
  { reason: 'sign_in_note_refused', text: signInNote(slot('target'), false) },
  { reason: 'sign_in_note_connected', text: signInNote(slot('target'), true) },
  { reason: 'sign_in_approved', text: signInApprovedNote(slot('code'), slot('target')) },
  { reason: 'sign_in_approved_no_target', text: signInApprovedNote(slot('code'), null) },
  { reason: 'sign_in_denied', text: signInDeniedNote(slot('code')) },
  { reason: 'sign_in_expired', text: signInExpiredNote(slot('code')) },
  { reason: 'permission_expired', text: permissionExpiredNote({ code: slot('code'), permissions: [slot('permissions')] }) },
  // told before any sign-in, when no bundle can be read, so it is plugin text and never a policy
  { reason: 'machine_registered', text: machineRegisteredNote(slot('code')) },
  { reason: 'report_failed', text: failureLine(slot('reason')) },
  { reason: 'foreground_lock', text: foregroundLockNotice(slot('reason')) },
  { reason: 'disk_check_failed', text: diskFaultLine(new Error(slot('detail'))) },
  { reason: 'disk_floors_unavailable', text: floorsUnavailableLine(slot('floors_path')) },
  { reason: 'card_type_base', text: CARD_TYPE_BASE },
]

export type FloorLine = { reason: string; event: string; text: string }

// The whole set, one line per (reason, event): each reason under every moment in `REPORTED_ON`, each workflow line under its own event. Sent as PUT /api/plan-sessions/me/plugin-floor, which takes a reason only as a
// snake_case key, so a workflow line's reason is its event's key with underscores, and refuses a set of more than 100 lines whole.
export function floorLines(): FloorLine[] {
  const held = REASONS.flatMap(reason => REPORTED_ON.map(event => ({ reason, event, text: TEXTS[reason] })))
  const workflow = Object.entries(WORKFLOW_FLOORS).map(([event, text]) => ({ reason: event.replaceAll('.', '_'), event, text }))
  return [...held, ...NOTICES.map(n => ({ ...n, event: 'session.bind' })), ...workflow]
}

export const floorBody = (pluginVersion: string) => ({ plugin_version: pluginVersion, lines: floorLines() })

export type FloorValues = Record<string, string>

// A floor line as the agent reads it: the placeholders filled with this session's values. A value the caller did not give is named, never left blank.
export function floorText(reason: FloorReason, values: FloorValues): string {
  return fillFloor(TEXTS[reason], values)
}

const fillFloor = (text: string, values: FloorValues): string => text.replace(/\{\{slot:([a-z_][a-z0-9_]*)\}\}/g, (_all, name: string) => values[name] ?? `[${name} unknown]`)

// The 50 Arms workflow texts an agent is told at a moment the plugin itself recognises (a Stop check that finds work idle, a refused sub-agent start): each is a policy on the plugin event of its own name, rendered from the
// bundle. The line here is its floor, told only when no bundle text arrives (a bundle that cannot be read, a context held, an event with no policy on it), with the same slots filled. Never read back from the app.
const PACING_STOP = 'Put all outstanding work on its cards or plan, push unpushed code, pause with PUT /api/plan-sessions/me/pause {waits_on: "pacing"}, do not do the work yourself, and wait until you are told to continue.'
const DESIGNER_HEAD =
  "The board's plan-design review grade is {{slot:design_grade_model}} at {{slot:design_grade_effort}} effort, so a screen design runs on {{slot:design_floor_model}} or better at {{slot:design_floor_effort}} effort or higher"

export const WORKFLOW_FLOORS = {
  'turn.stop.held_idle':
    'You hold {{slot:card_count}} card(s) nobody is working: {{slot:card_list}}. Work each now (a sub-agent), or record on the card why it waits and release it with `DELETE /api/issues/<id>/assigned-agent` (or `rollback_pickup` without `keep_assignment`). A card nobody is working is assigned to no agent.',
  'turn.stop.ready_cards':
    'Your plan has {{slot:card_count}} ready, unblocked card(s) nobody is working: {{slot:card_list}}. Dispatch each now by adding it to the dispatch queue, or record on the card why it cannot run (dependency, problem). A card the queue already carries is never listed here: never open a problem or block a card because it waits in the queue for an agent.',
  'turn.stop.review_runnable':
    'Your plan has {{slot:card_count}} card(s) whose plan review can run now while the build of each waits: {{slot:card_list}}. Start each review now, or record on the card why it cannot run (problem).',
  'subagent.refused.pacing_level': `Usage pacing: this account is not on pace. ${PACING_STOP}`,
  'subagent.refused.pacing_budget': `Usage pacing: no sub-agent slot is free on this account. ${PACING_STOP}`,
  'subagent.refused.pacing_queue': `Usage pacing: tickets wait ahead of this spawn for a free slot. ${PACING_STOP}`,
  'subagent.refused.pacing_figures': 'Account figures: level {{slot:pacing_level}}, {{slot:running_sub_agents}} sub-agent(s) running, {{slot:pacing_budget_text}}; {{slot:pacing_reset_text}}.',
  'subagent.refused.pacing_ticket_waiting':
    'Your spawn is queued at place {{slot:pacing_ticket_place}} in the queue for this account. 50 Arms messages this session when its place is ready, and holds the slot for it for {{slot:pacing_hold_minutes}} minutes once it is ready.',
  'subagent.refused.pacing_ticket_ready':
    'Your place in the queue is ready, but its hold cannot be used now: 50 Arms returns it to the queue and messages this session when it is ready again.',
  'subagent.refused.designer_effort_unknown': `${DESIGNER_HEAD}, and this designer start's Agent call ({{slot:agent_type}}) names no effort.`,
  'subagent.refused.designer_below_floor': `${DESIGNER_HEAD}, and this designer start runs on {{slot:requested_model}} at {{slot:requested_effort}} effort.`,
  'subagent.refused.designer_fix_call':
    'Start the designer again with the Agent call naming a model of {{slot:design_floor_model}} or better and an effort of {{slot:design_floor_effort}} or higher.',
} as const

// One workflow event the plugin fires, with the slots it fills. A refusal or a Stop block is one or more of them, told in order.
export type WorkflowPart = { event: keyof typeof WORKFLOW_FLOORS; slots: FloorValues }

// The words of a workflow moment: the bundle's text for its event when one arrived (`told`), else the floor line with the same slots.
export const workflowText = (part: WorkflowPart, told: string | null): string => told ?? fillFloor(WORKFLOW_FLOORS[part.event], part.slots)

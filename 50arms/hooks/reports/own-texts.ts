import { briefRefusedReason, endedCallerNotice, gradeUnsetReason, instructionFailedReason, isolationRefusedReason, modelAndEffortReason, registerFailedReason, reportNotice, retiredBriefReason, startFailedReason, subAgentFailedReason, toolsFailedReason, typeCallFailedReason, typeFailedReason, waitingNotice, type Brief } from '../builder/card-type'
import { leaveFailedText, leftText, movedText, refusedText, wentOnText } from '../builder/worktree'
import { missingSlotsLine } from '../bundle/bundle'
import { floorLines } from '../bundle/floor'
import { OWED_ARRIVED } from '../bundle/hold'
import { versionFaultLine } from '../context/app-version'
import { restartFailureLine } from '../context/events'
import { releasedText } from '../context/interim-notice'
import { permissionShownNote, signInShownNote } from '../plan/approval'
import { claimFailedReason, designerGradeFailedReason } from '../plan/pacing-guard'
import { registrationShownNote } from '../plan/registration'
import { noAgentInstruction } from '../plan/sign-in'
import { SUBAGENT_CONNECT_REFUSAL } from '../plan/subagent-connect'
import { gaveBackLine, giveBackFailedLine, worktreeFailedLine, worktreeReadyLine } from '../ready/connect-job'
import { readyAgentRefusalNote, readyAgentsHoldClear, readyTasksHoldClear } from '../ready/loop'
import { FRONT_REFUSAL, OWN_TAB_REFUSAL, PANE_OPENED_LINE, PANE_OPENING_REFUSAL, guardFailedRefusal } from '../relay/browser-guard'
import { unreadNotesLine } from '../relay/delivery'
import { headDelayedLine } from '../relay/text'
import { updateErrorLine, updateNotAppliedLine, updateRowUnreadLine, updateUnreachableLine } from '../update/update-texts'
import { bashRunReason, spawnReason } from './bg-wait-guard'
import { OWN_TEXT_DATES } from './own-text-dates'
import { charsOf, type TextSize } from './text-sizes'

// Every text the plugin itself adds to an agent's context: a line it tells, a note beside a tool's answer and a refusal the agent reads. Each is the plugin's own function called with a `{{slot:name}}` placeholder where the
// session's value goes, so a size is the size of the words the plugin tells. A text 50 Arms sends through the plugin is 50 Arms' own and is not here; nor is a text only the person sees (a toast, the band).
// A text added to the plugin is added here, or to the floor set, whose lines are taken whole.
type Source = keyof typeof OWN_TEXT_DATES
const slot = (name: string): string => `{{slot:${name}}}`
const brief: Brief = { profile: slot('profile'), target: { kind: 'card', id: slot('card') } }
const failure = slot('failure')
const card = slot('card')
const approval = { url: slot('url'), code: slot('code') }

const TOLD: Partial<Record<Source, Record<string, string>>> = {
  'hooks/builder/card-type.ts': {
    brief_refused: briefRefusedReason(failure),
    brief_retired: retiredBriefReason(slot('line'), slot('form')),
    start_names_no_model_or_effort: modelAndEffortReason(brief, ['model', 'effort']),
    agent_call_names_no_model_or_effort: gradeUnsetReason(['model', 'effort']),
    start_instruction_failed: instructionFailedReason(brief, failure),
    start_tools_failed: toolsFailedReason(brief, failure),
    start_register_failed: registerFailedReason(brief, failure),
    start_check_failed: typeCallFailedReason(brief, failure),
    start_check_ran_out: typeFailedReason(brief),
    start_isolation_refused: isolationRefusedReason(brief, slot('isolation')),
    start_failed: startFailedReason(brief, failure),
    sub_agent_failed: subAgentFailedReason(slot('agent_id'), 'failed', slot('text')),
    sub_agent_report: reportNotice(slot('description'), slot('agent_id'), 'completed', slot('text')),
    sub_agent_waiting: waitingNotice(slot('description'), slot('agent_id'), slot('text')),
    sub_agent_caller_ended: endedCallerNotice(slot('agent_id'), slot('text')),
  },
  'hooks/builder/worktree.ts': {
    worktree_step_refused: refusedText(card, { kind: 'main', top: slot('path') }, slot('cause')),
    worktree_moved: movedText(card, slot('path')),
    worktree_went_on: wentOnText(card, slot('cause')),
    worktree_left: leftText(card, slot('from'), slot('to')),
    worktree_leave_failed: leaveFailedText(card, slot('cause')),
  },
  'hooks/bundle/bundle.ts': { slots_missing: missingSlotsLine(slot('event'), [slot('missing')]) },
  'hooks/bundle/hold.ts': { owed_arrived: OWED_ARRIVED },
  'hooks/context/app-version.ts': { checkout_version_fault: versionFaultLine(slot('dashboard_version'), slot('reason')) },
  'hooks/context/events.ts': { restart_notice_failed: restartFailureLine(slot('reason')) },
  'hooks/context/interim-notice.ts': { interim_notice_released: releasedText({ taskId: slot('agent_id'), text: slot('text'), heldAt: 0 }, 0) },
  'hooks/plan/approval.ts': { permission_shown: permissionShownNote(approval), sign_in_shown: signInShownNote(approval) },
  'hooks/plan/pacing-guard.ts': { designer_grade_failed: designerGradeFailedReason(card, failure), pacing_claim_failed: claimFailedReason(failure) },
  'hooks/plan/registration.ts': { registration_shown: registrationShownNote(approval) },
  'hooks/plan/sign-in.ts': { agent_needed: noAgentInstruction({ state: 'agent_needed' }), agent_limit_reached: noAgentInstruction({ state: 'agent_limit_reached' }) },
  'hooks/plan/subagent-connect.ts': { sub_agent_connect_refused: SUBAGENT_CONNECT_REFUSAL },
  'hooks/ready/connect-job.ts': {
    job_worktree_ready: worktreeReadyLine(card, slot('path'), { branch: slot('branch'), commit: slot('commit') }, false),
    job_worktree_ready_moved: worktreeReadyLine(card, slot('path'), { branch: slot('branch'), commit: slot('commit') }, true),
    job_worktree_failed: worktreeFailedLine(card, failure),
    job_worktree_failed_beside: worktreeFailedLine(card, failure, { giveBack: slot('give_back') }),
    job_give_back_failed: giveBackFailedLine(card, failure, slot('refusal')),
    job_given_back: gaveBackLine(card, failure, null),
    job_give_back_refused: gaveBackLine(card, failure, slot('refusal')),
  },
  'hooks/ready/loop.ts': {
    ready_tasks_hold_clear: readyTasksHoldClear(slot('tasks')),
    ready_agents_hold_clear: readyAgentsHoldClear(slot('agents')),
    ready_agent_refused: readyAgentRefusalNote({ instruction: slot('instruction') }),
  },
  'hooks/relay/browser-guard.ts': {
    pane_front_refused: FRONT_REFUSAL,
    pane_not_own_tab: OWN_TAB_REFUSAL,
    pane_opening: PANE_OPENING_REFUSAL,
    pane_opened: PANE_OPENED_LINE,
    pane_check_failed: guardFailedRefusal(slot('reason')),
  },
  'hooks/relay/delivery.ts': { notes_unread: unreadNotesLine(1) },
  'hooks/relay/text.ts': { relay_event_delayed: headDelayedLine(0, slot('reason'), null) },
  'hooks/reports/bg-wait-guard.ts': {
    background_run_open: bashRunReason([{ toolUseId: '', names: [slot('run')] }]),
    background_task_unread: spawnReason([{ toolName: slot('tool'), identifiers: [slot('id')] }]),
  },
  'hooks/update/update-texts.ts': {
    update_not_applied: updateNotAppliedLine(slot('reason'), 'session'),
    update_row_unread: updateRowUnreadLine(slot('reason')),
    update_error: updateErrorLine(slot('reason')),
    update_unreachable: updateUnreachableLine(slot('reason'), slot('fix')),
  },
}

// The floor lines whose words are held in a file other than the floor's own, by how their reason begins.
const FLOOR_SOURCES: readonly [string, Source][] = [
  ['relay_broken', 'hooks/bundle/floor.ts'],
  ['relay_', 'hooks/relay/text.ts'],
  ['revoke_note', 'hooks/plan/notes.ts'],
  ['sign_in_', 'hooks/plan/notes.ts'],
  ['permission_expired', 'hooks/plan/notes.ts'],
  ['machine_registered', 'hooks/plan/registration.ts'],
  ['report_failed', 'hooks/bundle/reports.ts'],
  ['foreground_lock', 'hooks/context/foreground.ts'],
  ['disk_', 'hooks/context/disk.ts'],
  ['node_missing', 'hooks/context/node.ts'],
]
const floorSource = (reason: string): Source => FLOOR_SOURCES.find(([start]) => reason.startsWith(start))?.[1] ?? 'hooks/bundle/floor.ts'

export function ownTextSizes(): TextSize[] {
  const size = (source: Source, name: string, text: string): TextSize => ({ kind: 'plugin_text', name, chars: charsOf(text), changed_at: OWN_TEXT_DATES[source] })
  // the floor set lists a line once for each event it is told on
  const floor = new Map(floorLines().map(l => [l.reason, l.text]))
  return [
    ...[...floor].map(([reason, text]) => size(floorSource(reason), reason, text)),
    ...Object.entries(TOLD).flatMap(([source, texts]) => Object.entries(texts).map(([name, text]) => size(source as Source, name, text))),
  ]
}

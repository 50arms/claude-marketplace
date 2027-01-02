import { atom, read, update } from 'claude-code'
import type { Register, SessionRateLimit } from 'claude-code'

import type { DiskFacts, AckInFlight, ClaimedRelease, CompactingState, ConnectedPlan, MomentAt, OutdatedStop, OwedEvent, PendingEvent, PlanView, PendingStart, PermissionRequest, WatchedPermissionRequest, ReadyLoop, RefreshGate, RelayState, ReportState, ShellStart, StampState, TurnState, AppVersionState, DiskHome, DiskMeasured, DiskTold } from '../types'
import { CONTEXT_DEADLINE_MS, DEADLINE_REASON, SERVER_NOT_CONNECTED_REASON, isSideSessionNotice, restartAsk, restartFailureLine, restartNoticeText, RESTART_NOTICE_TOOL, SIGN_IN_SOURCE, startMoment } from './context/events'
import type { RestartAsk, Told } from './context/events'
import { sha256Hex } from './bundle/sha256'
import { MCP_OUTDATED_REASON, UPDATE_READY_EVENT, UPDATE_FIX, UPDATE_READY_SLOTS, SERVER_RESTART_REASONS, fixFor, updateUnderWay, AFTER_END_POLL_MS, AFTER_END_WAIT_MS, INSTALL_TICK_MS, afterFailure, retryDue, owedReport, owesNotice, updateWaits, serverWaitMs, standsStill, stepsToDone, COMPACT_RESULT_POLL_MS, COMPACT_RESULT_WAIT_MS, END_TIMEOUT_MS, PROGRESS_PATH, RELOAD_CHECK_TIMEOUT_MS, REPORT_TIMEOUT_MS, SESSION_SELF_PATH, START_CHECK_TIMEOUT_MS, STEP_READ_TIMEOUT_MS, UPDATE_MARK_TTL_MS, UPDATE_TIMEOUT_MS, behindOf, currentEnd, enginePidOf, failureOutcome, holdOf, installOutcomeOf, isOutdatedRefusal, newRun, outdatedSignalOf, pointerPath, progressBody, progressOutcomeOf, readyAction, releaseOfClientVersions, rootFilePath, rootFileText, rowCheck, scriptOutcomeOf, startsUpdate, toolListCheck, updateMarkKey, updateMarkOf, installedServerFailure, versionNotPublished, owedReasonKey, owedReasonOf, loadAsksFor, loadMissed, loadWaitEnds, updateOrderDue, UPDATE_ORDER_PAUSE_MS, LOAD_ASKS_MAX, LOAD_CHECKS_MAX, LOAD_SETTLE_MS, LOAD_TICK_MS } from './update/session-update'
import type { OutdatedSignal, ProgressOutcome, ScriptOutcome, StepFailure, UpdateHold, UpdateRun, UpdateStep } from './update/session-update'
import { BUNDLE_PATH, BUNDLE_POLL_MS, BundleShapeError, callTimeReadQuery, FLOOR_PATH, MOMENT_EVENTS, REPORTS_PATH, ROLE_PATH, bundleFileOf, bundleQuery, changeSignalOf, decide, deliveredText, entriesOf, floorIsStale, isCurrent, mainContext, momentDeliveries, momentQuery, namedSlots, readBundleBody, readCallTimeBody, readMomentBody, readRoleBody, relayStreams, rewindTold, roleOfConnectReply, roleQuery, slotNames } from './bundle/bundle'
import { fitDelivery, type Item } from './bundle/fit'
import type { Bundle, BundleComputed, BundleFile, BundleReadSpec, BundleRead, ChangeSignal, Decision, Delivery, Entry, MomentAnswer, RoleRead, Told } from './bundle/bundle'
import { CARD_TYPE_BASE, SIGN_IN_INVITATION, floorBody, workflowText } from './bundle/floor'
import type { WorkflowPart } from './bundle/floor'
import { OWED_ARRIVED, dropRetell, failureOf as fetchFailureOf, holdOn, holdReport, isNoticeDue, leavesQueue, leavesReadyList, noticeLine, noticeOf, phaseOf, release, reportStepOf, timeoutFailure } from './bundle/hold'
import type { Failure, Hold, Notice, Retell } from './bundle/hold'
import { dueRequests, deliveryItem, enqueueDelivery, enqueueFloor, enqueueHold, enqueueTextSizes, failureLine, bandLine, hasFloorPending, settleFailure, settleOk, toTell } from './bundle/reports'
import type { Loud } from './bundle/reports'
import { HELD_AS_UNREADABLE, NO_BEHAVIOR, OLD_STATE_FIX, UNREADABLE_START, hasMomentId, heldNow, holdEndsDelivered, hookTold, isHeard, isRoleTold, keepItems, lacksMoments, momentTold, owe, promptRefused, roleRead, settleOwed, startArrived, startWaits, takeOwedMoment, takeRole, takeStart, textsWait, triesPutBack, tryForSignIn, tryOwed } from './bundle/state'
import type { Behavior, Delivered, MomentTry, OwedTaking, RoleClaim, Teller } from './bundle/state'
import { NO_PROMPTS, PERMISSION_PROMPT_PATH, REFUSED_EVENT, agentEnded, allEnded, bodyOf, decided, delivered, dueIn, failedSend, isFinalRefusal, opened, retryDelay, settled } from './permission/prompts'
import type { PromptReport, PromptState } from './permission/prompts'
import { stamp as nextStamp } from './context/stamp'
import { MAIN_CONVERSATION, RUNS_ON_UNKNOWN, callConversation, conversationOf, modelCallStatement, namedBeside, ownCallStamped, runsOnOf, staleToolUseFiles, type RunsOn, toolUseDir, toolUseFilePath } from './context/conversation'
import { announcedBy, changesPlanView, endedWithParent, endsByReport, endsRun, finishedAgentLabel, firstRunOver, heldOnlyByMessage, isEarlierRunsNotice, listedAlive, messageQueued, messageTaken, outlivesTurn, reportWaits, runStarted, spawnRecord, spawnedAfter, turnStopped, waitsForOwnWork, type SpawnedAgent } from './context/record'
import type { FinishedAgent, SpawnedAgents } from './context/record'
import { ENVIRONMENT_NODE, missingNodeLine } from './context/node'
import { taskNoticeOf } from './context/task-notice'
import { TOKEN_LEAK_ARGV, TOKEN_LEAK_CLAIM_KEY, TOKEN_LEAK_CLAIM_SETTLES_MS, TOKEN_LEAK_LIMIT_BYTES, TOKEN_LEAK_READ_TIMEOUT_MS, TOKEN_LEAK_TOLD_KEY, isSameClaim, parseTokenLeakAnswer, sessionHasReader, tokenLeakClaimOf, tokenLeakFault, tokenLeakLookDue, tokenLeakNotice } from './context/token-leak'
import type { TokenLeakReading } from './context/token-leak'
import type { TaskNotice } from './context/task-notice'
import { DISK_MEASURE_MS, MAIN_AGENT, NO_DISK_FACTS, diskDecision, diskFault, diskKey, diskNotice, freeSpaceArgv, hostKindOf, joinPath, parseFreeBytes, parseWindowsProfile } from './context/disk'
import type { DiskEnv, HostKind } from './context/disk'
import { APP_VERSION_FILE, checkoutBehind, versionFaultLine } from './context/app-version'
import { CARDS_SHOWN, COMPACTING_NOTE_TTL_MS, agentListSlot, cardListSlot, gitStatusSlot, owedListSlot, parseGitStatus, planIdSlot, planNameSlot } from './compaction/briefing'
import type { BriefingAgent, BriefingCard, BriefingCards, GitState, OwedComment, Source } from './compaction/briefing'
import { AGENT_FAULT_KEY_MAX, AGENT_FAULT_TOLD_KEEP, AGENT_SIZES_KEEP, CLEAR_MARK_TTL_MS, ENGINE_VERSION_NOTICE, clearMarkOf, compactionClearMarkKey, HELD_REASON, USED_RELEASE_PREFIX, agentVerdict, armedPercentOf, controlOf, parseControlFile, runsSessionCompact, sizeOfUsage, spentReleaseId, staleReleaseKeys, staleSessionKeys, underHandshake, usedReleaseKey, verdict } from './compaction/control'
import type { AgentSize, AgentVerdict, ControlFile, Verdict } from './compaction/control'
import { machineRegisteredNote, registrationFailedToast, registrationOf, registrationShownNote, registrationStep } from './plan/registration'
import { approvalRequestOf, permissionShownNote, signInShownNote } from './plan/approval'
import type { ApprovalRequest } from './plan/approval'
import type { ComputerConnect, ComputerMachine, ComputerProblem } from '../types'
import { renderBand } from './plan/band'
import { COMPUTER_CLAIM_PATH, COMPUTER_DONE_SHOWN_MS, COMPUTER_FAILURE_PATH, COMPUTER_REQUEST_WORKS_MS, COMPUTER_REQUESTS_PATH, COMPUTER_SECRET_BYTES, COMPUTER_USAGE, CONNECT_ARGUMENT, CONNECT_COMMAND, DOCKER_REPLY, DOCKER_VERSION_ARGS, DOCKER_VERSION_TIMEOUT_MS, MAX_COMPUTER_TEXT, NO_FEATURE, NO_TEAM_AGENT, NOT_ANSWERED, NOT_SIGNED_IN, OPEN_REPLY, alreadyReply, askedOf, askedReply, claimOf, computerPart, dockerCandidates, dockerFailureOf, isMissingProgram, isNameInUse, isPassing, secretFileFault, AskFault, SEE_WHY_WORDS, isWatched, machineSecretOf, secretOf, signedInOn, startArgvOf, systemWords } from './plan/computer'
import type { CannotAsk, DockerProblem } from './plan/computer'
import { AGENTS_HOLD_TOLD_MS, CLEARED_PATH, CLEAR_SPENT_PREFIX, FOUND_ENDED_FOR_MS, READY_NO_AGENT_AGAIN, READY_STOPPED, READY_TICK_MS, clearSpentKey, clearedAnswerOf, holdsWork, joiningLoop, parseGithubOrigin, readyAgentRefusalNote, readyAgentsHoldClear, readyFailed, readyJoined, readyRejoined, readyRevoked, readyTasksHoldClear, readyTitle, runningTask, serverLoopOf, sessionIdOf, stoppedByPerson } from './ready/loop'
import type { ClearedAnswer, ServerLoop } from './ready/loop'
import { sessionFilePath } from './relay/session-file'
import { asApproval, claimPath, permissionRequestOf, publicIdOf, refusalPermissionRequestOf, settle } from './plan/permission'
import type { Telling } from './plan/permission'
import { linkRefs } from './plan/card-links'
import { settleDetached } from './plan/detached'
import { renderFooter } from './plan/footer'
import type { Handlers } from './plan/handlers'
import { STARTUP_DEADLINE_MS, STARTUP_IDLE, STARTUP_POLL_MS, StartupFailure, shownStatus, startupControl } from './plan/startup'
import type { StartupState } from './plan/startup'
import { CONNECTED_TITLE_MARK, appTitle, eventsReason, eventsWarning, listenerStarting, footerLabel, footerTone, needsYouShown, sessionTitle, unmarkedTitle, wholeTitle, type TitleActivity } from './plan/words'
import {
  CALL_ERROR_MAX,
  COMMAND,
  FAILURE_TOAST_MAX,
  EMPTY,
  LISTENER_STARTING_RECHECK_MS,
  LOAD_DEADLINE_MS,
  LOAD_ORPHAN_WAIT_MS,
  LOCK_STALE_MS,
  MIN_GAP_MS,
  PERMISSION_POLL_MS,
  PERMISSION_TOLD_MAX,
  SIGN_IN_DENIED_TOAST,
  SIGN_IN_MIN_ROUND_MS,
  MIN_USAGE_TICK_MS,
  signInFailedToast,
  BLOCKED_LINE,
  SERVER,
  SERVER_POLL_MS,
  SIGN_IN_TOOLS_WAIT_MS,
  SIGNED_OUT_MARK,
  serverToolName,
  toolName,
  NOTE_MARKER,
  TOAST_ERROR_MAX,
  planUrl,
  busyKey,
  DESKTOP_SURFACE,
  ON_PLAN,
} from './plan/config'
import { serverOf } from './plan/server'
import { errText, loadPlan } from './plan/load'
import { blockedOrigin, optionDashboardUrl } from './plan/origin'
import type { Api } from './plan/load'
import { agentBlockOf, agentRefusalOf, connectToolOutcome, connectedCardOf, connectedPlanOf, isServerNotConnected, isSessionNotBound, isSignedOut, outcomeRevokedBy, refusalText, textOutcome, toolOutcome } from './plan/mcp'
import { AGENT_RELEASE_DEADLINE_MS, AGENT_RELEASE_PATH, AGENT_RELEASE_TIMEOUT_REASON, PERSON_DISCONNECT_PATH, readSessionHolds, releaseFailureToast, revokeFailure } from './plan/agent'
import { connectTargetOf, planTarget, type ConnectTarget } from './plan/target'
import { subagentApiConnectRefusal, subagentSessionConnectRefusal } from './plan/subagent-connect'
import { holdKey } from './plan/hold'
import type { BandHold } from './plan/hold'
import type { ToolOutcome } from './plan/mcp'
import { revokeNote, signInApprovedNote, signInDeniedNote, signInExpiredNote, signInNote } from './plan/notes'
import { AGENT_LIMIT_TOAST, NO_AGENT_STATES, noAgentInstruction, signInStep } from './plan/sign-in'
import { classifyText, readWaitAnswer, waitArgs } from './relay/answer'
import type { RelayEvent, WaitAnswer } from './relay/answer'
import { commandNotRun, failureWasTold, folderIsOtherRepo, folderIsRepoError, gaveBackLine, giveBackFailedLine, isAbsolute, jobPlanOf, jobRepoOf, type FolderRepo, withFailureTold, withoutFailuresOf, worktreeFailedLine, worktreePathOf, worktreeReadyLine, type JobFailureTold, type WorktreeFailure } from './ready/connect-job'
import { standingAskOf, type HeldAsk } from './relay/ask'
import { isCountedCall } from './relay/counted-call'
import { COMMAND_COUNTS_MS, COUNTED_AGAIN_MS, CURSOR_PREFIX, MIN_ROUND_MS, TOOL_GONE_AFTER_FAILURES, TOOL_GONE_AFTER_MS, OUTBOX_DELAY_MS, OUTBOX_HELD_MAX_MS, RELAY_CALL_MS, RELAY_OFF, RELAY_READ_DEADLINE_MS, RELAY_STALL_CHECK_MS, RELAY_STALL_MS, RELAY_START_RETRY_MS, RELAY_TOOL, QUEUE_PAUSE_MS, TURN_END_WAIT_MS, TURN_END_WAITS, WAIT_MS, backoffMs } from './relay/config'
import { NO_BROWSER_TABS, PANE_TOOLS, guardFailedRefusal, guardPaneCall, type BrowserTabs, type PaneGuardEnv } from './relay/browser-guard'
import { BROWSER_MISSING_LINE, BROWSER_SERVER, createdTab, failureOf, holdsPlanTab, paneState, type BrowserResult, type BrowserTool } from './relay/browser'
import { KEEPALIVE_GIVE_UP_MS, KEEPALIVE_IDLE_MS, KEEPALIVE_RETRY_MS, KEEPALIVE_RETRY_WINDOW_MS, KEEPALIVE_WAKE_CHECK_MS } from './relay/keepalive'
import { SHOWN_REPORT_DEADLINE_MS, shownOwed, shownSettled } from './reports/shown'
import { IDLE, noteAppended, notesCarried, relayLine, shownReportsOf, toolResultSent, turnEnded, turnStarted, unreadNotesLine, type UnreadNotes } from './relay/delivery'
import { NO_TURN_REPORT, TURN_ACTIVITY_PATH, USAGE_PATH, USAGE_TICK_MS, afterCompaction, candidateReleaseIds, idleOnlyStep, releaseOfReadyAnswer, turnActivityBody, turnWord, turnWordRefused, turnWordTaken, usageBody, useActiveTurn, waitingRelease } from './worker-core'
import type { ReadyRelease, TurnActivity, TurnReport, UsageAccount, UsageBody } from './worker-core'
import { cursorFor, cursorKey, staleCursorKeys } from './relay/cursor'
import { StalePendingError, ackedEventId, clearInFlight, fromPending, headDelay, holdOverran, isLateTick, isStalePending, isStalled, markInFlight, onlyPlan, pollCursor, putBack, shouldDropResend, toPending, watchHead } from './relay/outbox'
import type { HeadWatch, Queued } from './relay/outbox'
import { classifierRefusal, isStaleMcpRefusal, staleMcpLine, ownServerCheck, isModelLeave, namesThread, raisedByPlugin, renameScope, subagentOf, type ApiExtra, type Refusal } from './relay/refusal'
import { HELD_FOR_INPUT_BAND, HELD_FOR_INPUT_NOTICE, RELAY_ERROR_FIX, STALE_PENDING_DETAIL, STALE_PENDING_FIX, delayedLine, headDelayedLine, headDelayedNotice, heldForInput, notTakenLine, refusedLine, stalledLine, stalledNotice, stoppedLine } from './relay/text'
import { DESIGNER_PROFILE, designerCallCheck, isAgentTool, spawnGuard } from './plan/pacing-guard'
import { editInPlace, faultVerdict, isCheckedStart, isPlaceTaken, noteOwnMove, noteRefusedEntry, startFault, startInPlace, type CheckEnv } from './builder/guard'
import { stopOf } from './stop-signal'
import { besideWith, besideWithout, cardArgv, cardFormOf, gitBashCandidates, worktreeProgram, cardRowOf, GIT_QUESTION, heldCard, MAIN_CHECKOUT_QUESTION, mainCheckoutOf, leaveFailedText, leftText, movedCardOf, repoOfBoard, standingOf, standsInCardsPlace, unknownStanding, type CardForm, type CardWorktree, type Standing } from './builder/worktree'
import { CardTypes, HANDBACK_TOOL, inTurnTold, inTurnUntold, isUnreported, ownHandbackEnded, ownHandbackStarted, ownReportPutBack, ownReportReceived, ownReportSettled, ownReportsOwed, ownStartRecorded, owesReportTo, resumedRun, waitingNotice, type CardTypeEnv, type InstructionRead, type OwedReport, type OwnStartReport, type OwnStartReports } from './builder/card-type'
import { pacingLevel, pacingLine, refreshPacing, resetPacing, slotWaiting, withLine } from './plan/pacing-line'
import { withExitStatus, type UpdateFailureReport } from './reports/failure-codes'
import { TIP_QUESTION, changeQuestion, filesOf, filesQuestion, instructionFile, isConnected, textQuestion, textSizesItem, tipOf, type InstructionFile } from './reports/text-sizes'
import { RELAY_HOLD_PATH, relayHoldBody, relayHoldClearBody } from './reports/relay-hold'
import { movedOutputPaths, openWork, parseTranscript } from './reports/own-work'
import { ACTIVITY_PATH, LEAVE_CLOSE_DEADLINE_MS, LIVE_AGENTS_DEADLINE_MS, LIVENESS_MS, REPORT_RETRY_MS, agentRow, endedShells, liveAgentsBody, liveAgentsReportOf, reportWaitMs, shellRow, type LiveAgentsReport } from './reports/activity'
import { subagentKey } from './compaction/subagent-key'
import type { ActivityChange } from './reports/activity'
import { labelOf } from './reports/label'
import { BRIEFED_CARDS_DEADLINE_MS, BRIEFED_CARDS_PATH, NO_BRIEFS, briefEnded, briefRefsOf, briefResumed, briefSpawned, briefsDropped, cardShapedRefsIn, cardsAmong } from './reports/briefs'
import type { Briefs, Read } from './reports/briefs'
import { NO_PERSON_REPORT, PERSON_MESSAGE_PATH, PERSON_REPORT_PREFIX, PERSON_REPORT_WAIT_MS, contextAnswered, contextItems, contextsLeft, personNotToldLine, personMessageOf, personReportKey, personReportRefused, personReportRestored, personReportTaken, personTyped, storedMessageOf } from './reports/person-message'
import { DIALOG_WAIT_MS, NO_PRESENCE, PERSON_WROTE_PREFIX, QUESTION_PATH, dialogQuestionOf, lastWroteIn, messageAnswered, personSpoke, personWrote, personWroteKey, presenceFound, presenceNoTurn, presenceRecovered, presenceResumed, presenceTurnStarted, questionNotToldLine, questionOf, questionText, secondsSince, storedWroteAt, timeUnknownLine, voiceWordsAt, wroteAtRecord, type AskedThrough, type PersonPresence, type WroteAt } from './reports/question-asked'
import type { PersonMessage, PersonReport } from './reports/person-message'
import type { OwedReason } from './update/session-update'
import { storeDoor, type StoreCall, type StoreIo } from './store/recover'

// $.state atoms: the engine's scan reads an atom's plugin and key only from a const in the file that
// uses it, so they are declared here, not in ./plan/config.
const view = atom({ plugin: '50arms', key: 'view' } as const, EMPTY)
// the start-up step a call waits on, and the one still down at its deadline (startup.ts); laid over the view where the band draws
const startup = atom({ plugin: '50arms', key: 'startup' } as const, STARTUP_IDLE as StartupState)
// the one owner of every start-up step (startup.ts): a load, a call and a sign-in all report through it
const startupOf = ($: any) => startupControl({ read: () => read($, startup), update: change => update($, startup, change), toast: text => $.ui.toast(text), sleep: ms => $.clock.sleep(ms), now: () => $.clock.now() })
const gate = atom({ plugin: '50arms', key: 'gate' } as const, { inFlight: false, again: false, at: null } as RefreshGate)
// the band is hidden for the session: its own atom, since refresh replaces `view` whole
const dismissed = atom({ plugin: '50arms', key: 'dismissed' } as const, false)
const busy = atom({ plugin: '50arms', key: 'busy' } as const, [] as string[])
const title = atom({ plugin: '50arms', key: 'title' } as const, null as string | null)
// the plan the model's own successful session_connect named, kept for the `blocked` view (the plugin's own reads are refused by auto mode's
// classifier, so nothing else names the plan); null after any leave, a /clear or a resume, a session start, and every loaded view.
const modelPlan = atom({ plugin: '50arms', key: 'modelPlan' } as const, null as { id: number; name: string } | null)
// the sign-in request waiting for the person (its link and confirm code), set the moment it exists and cleared when it
// ends (approved, denied, expired and renewed, or the conversation ended). The band draws it as a Markdown link and the
// code the moment it exists. Also what tells a watch is running.
const signInRequest = atom({ plugin: '50arms', key: 'signInRequest' } as const, null as ApprovalRequest | null)
// when the window of a completed sign-in ends (epoch ms): until then a session whose tool list lacks the dashboard tools is not read as signed out (serverStanding). $.state, so a reload of the module keeps it.
const signInDueUntil = atom({ plugin: '50arms', key: 'signInDueUntil' } as const, null as number | null)
// the request of `/50arms connect`: $.state, so a /clear and a reload of the module go on with it
const computerConnect = atom({ plugin: '50arms', key: 'computerConnect' } as const, null as ComputerConnect | null)
// the machine's registration while the person has not accepted it (its link and claim code, drawn by the band; `noted`: the model was told to send the person to it,
// so it is woken once when the person accepts). The same answer on every session of the machine. Cleared when the machine is registered or the conversation ended.
const machineRegistration = atom({ plugin: '50arms', key: 'machineRegistration' } as const, null as { url: string; code: string; noted: boolean } | null)
// the permission requests not yet decided, oldest first: the model's `request_permission` requests and those a refusal of its own `50arms_api` call opened; the band counts them.
const permissionRequests = atom({ plugin: '50arms', key: 'permissionRequests' } as const, [] as WatchedPermissionRequest[])
// the main session's transcript path (the classic events carry it).
const transcript = atom({ plugin: '50arms', key: 'transcript' } as const, null as string | null)
// the text of the last usage report's failure (null while the reports are accepted), so a failure that repeats every tick is
// shown once, not every minute.
const usageError = atom({ plugin: '50arms', key: 'usageError' } as const, null as string | null)
// when the last API response arrived (epoch ms), the age of the usage figure; null until the session has seen one.
const measuredAt = atom({ plugin: '50arms', key: 'measuredAt' } as const, null as number | null)
// the plan event relay's state (what the events warning is built from). And the main loop's turn (TurnState).
const relay = atom({ plugin: '50arms', key: 'relay' } as const, RELAY_OFF as RelayState)
// the session's place in the ready-agent loop. $.state, so a module reload keeps it; a new process starts without, and starts the loop at its first load that finds the session signed in (ensureReadyLoop).
const readyLoop = atom({ plugin: '50arms', key: 'readyLoop' } as const, null as ReadyLoop | null)
const readyShells = atom({ plugin: '50arms', key: 'readyShells' } as const, [] as string[])
const shellStarts = atom({ plugin: '50arms', key: 'shellStarts' } as const, {} as Record<string, ShellStart>)
// the events warning last stored (null: none), so its reason is told once on the transition into it.
const eventsWarned = atom({ plugin: '50arms', key: 'eventsWarned' } as const, null as string | null)
// the session's newest turn activity, owed until 50 Arms takes it, and when it began, so the next one starts strictly later (50 Arms keeps only the newest start). $.state, so a reload keeps both.
const turnReport = atom({ plugin: '50arms', key: 'turnReport' } as const, NO_TURN_REPORT as TurnReport)
// The id the session's MCP server runs under, by the id the engine answers now. A /clear gives the session a new id while its MCP server keeps the id it booted with, and the server writes its
// per-session files (compaction control, connection record) under its own. `{id}`: the server's id as its row names it; `{failedAt, fault}`: the ask failed (`fault` names why, null when the dashboard answered with no row for the session), retried after MCP_ID_RETRY_MS.
type McpIds = Record<string, { id: string } | { failedAt: number; fault: string | null }>
const mcpIds = atom({ plugin: '50arms', key: 'mcpIds' } as const, {} as McpIds)
const MCP_ID_RETRY_MS = 30_000
// every tool of the plugin's own platform server
const PLATFORM_TOOLS = new RegExp(`^${toolName('')}`)
// the id the engine answered at the session's own start (a startup, resume or compaction; a /clear start reports the NEW id, so it is not one): the server booted under it, so it needs no ask
const bootEngineId = atom({ plugin: '50arms', key: 'bootEngineId' } as const, null as string | null)

const turn = atom({ plugin: '50arms', key: 'turn' } as const, IDLE as TurnState)
// the sub-agents (named by description, id and brief cards) that finished and whose finish the main session has not been told yet: it rides the main loop's next tool result or prompt, one text however many finished.
const finishedAgents = atom({ plugin: '50arms', key: 'finishedAgentRecords' } as const, [] as FinishedAgent[])
// what the plugin owes the main conversation for a start of its own, and a sub-agent for a run it resumed (builder/card-type.ts): from the start until its report is told (or its caller is found gone). Kept here so a reload of the module loses none of it; the one step that removes an entry is `deliverOwnReports`.
const ownStartReports = atom({ plugin: '50arms', key: 'ownStartReports' } as const, {} as OwnStartReports)
// the last time stamp handed to the model (a prompt's), which the next one counts its +delta and its date from.
const lastStamp = atom({ plugin: '50arms', key: 'lastStamp' } as const, null as StampState)
// the start texts this conversation is still owed: a start that found the session without a usable key (signed out, or its key revoked) could not ask 50 Arms for them. The first load that finds the
// session signed in turns this into a pending start (`source: 'sign-in'`), so the start texts reach the model on its next prompt or tool result, from the moment it signs in. A later start of the session takes its place (onClassicSessionStart).
const mantraOwed = atom({ plugin: '50arms', key: 'mantraOwed' } as const, false)
// the session whose text sizes were measured for 50 Arms: each session measures them once, and a reload keeps it
const textSizesOf = atom({ plugin: '50arms', key: 'textSizesOf' } as const, null as string | null)
// The machine's free-space notice (hooks/context/disk.ts). Told per agent (the main thread and each sub-agent), so a tool call repeats an unchanged
// notice to the same agent only after DISK_REPEAT_MS; measured at most once per DISK_MEASURE_MS; the Windows home found once per session.
const diskTold = atom({ plugin: '50arms', key: 'diskTold' } as const, {} as DiskTold)
const diskMeasured = atom({ plugin: '50arms', key: 'diskFacts' } as const, null as DiskMeasured)
const diskHome = atom({ plugin: '50arms', key: 'diskHome' } as const, null as DiskHome)
// the dashboard's app version (from its answers' `app_version`) and the version/folder pair whose checkout was last compared with it (hooks/context/app-version.ts). Carried across a /clear or a /resume like every atom; the start that opens the next conversation resets the comparison, so that conversation is told afresh.
const appVersion = atom({ plugin: '50arms', key: 'appVersion' } as const, { dashboard: null, checked: null } as AppVersionState)
// the session a /clear just ended: the session.end hook records its id and the SessionStart that follows takes it, so the restart notice
// asks about exactly that predecessor.
const endedSession = atom({ plugin: '50arms', key: 'endedSession' } as const, null as string | null)
// the desktop app hosts this session (see the keepalive); sticky for the session, raised by CLAUDE_CODE_ENTRYPOINT=claude-desktop or
// surfaces() at session.start, or by session.attach.
const desktopHosted = atom({ plugin: '50arms', key: 'desktopHosted' } as const, false)
// when the current keepalive idle period began (epoch ms): the last main-loop turn end, or the start of the plan connection. A reload
// of the module arms from it, so the period is not restarted by the reload; null while no plan is followed.
const idleSince = atom({ plugin: '50arms', key: 'idleSince' } as const, null as number | null)
// the person was told once that the Browser pane is not reachable from the plugin, so the plan tab is not kept open (a reload keeps it).
const browserMissingTold = atom({ plugin: '50arms', key: 'browserMissingTold' } as const, false)
// the percent CLAUDE_AUTOCOMPACT_PCT_OVERRIDE holds because the plugin armed it for the sub-agents (null: the plugin armed none). $.state because the variable lives in the process: a module reload keeps both.
const armedPercent = atom({ plugin: '50arms', key: 'armedPercent' } as const, null as number | null)
// this host runs `session.compact`: raised by the first such event of the session. $.state, so a module reload keeps it (a reload that forgot it would take the armed percent back
// until the next compaction event). It is one of two inputs to `hostRunsSessionCompact` (the other is the engine release from 2.1.299, `engineCompact`); when that holds, the classic PreCompact gate
// leaves an automatic proposal to `session.compact` (which judged it per agent) and the sub-agents' percent is armed (a host with neither has only the classic gate, which cannot tell the agents apart, so an early proposal there would hold every agent).
const sessionCompactSeen = atom({ plugin: '50arms', key: 'sessionCompactSeen' } as const, false)
// what the engine's release says about `session.compact`, read once per process (`$.session.version()`), $.state like the flag above: 'unread' until the first question, then 'runs' (a
// release from SESSION_COMPACT_FLOOR), 'older' (an earlier release), or 'unreadable' (the call threw or named no release: not known to run it, and the person is told once, `engineVersionTold`).
const engineCompact = atom({ plugin: '50arms', key: 'engineCompact' } as const, 'unread' as 'unread' | 'runs' | 'older' | 'unreadable')
// the release the plugin has claimed to start a compaction with. The claim is one compare-and-set on this atom, made before any other await of the start, so a turn's end, an idle
// check and a person's own /compact racing each other start (or spend) a ready exactly once. The same write says what the release starts and that it has not started: the update before it can
// take minutes, and a reload of the module in that time finds the compaction the agent agreed to still owed (resumeClaimedAct).
const claimedRelease = atom({ plugin: '50arms', key: 'claimedRelease' } as const, null as ClaimedRelease | null)
const ownCompactQueued = atom({ plugin: '50arms', key: 'ownCompactQueued' } as const, false)
// the targets the session held, while the plugin's own clear for a session that still holds work (a compaction by clear, a natural-break clear) runs its /clear, null otherwise: the conversation that opens inside it is the one to resume (a person's own /clear, or the ready loop's, is not). $.state, like the ready loop's
// phase, so a reload of the module at the turn's end cannot lose it
const compactionClear = atom({ plugin: '50arms', key: 'compactionClear' } as const, null as string[] | null)
// whether a session start has been seen by this process: false in a NEW process (it starts with no $.state), which is what makes its first start the one that may find a predecessor's clear mark; a reload
// of the module keeps it, and a /clear carries it
const startSeen = atom({ plugin: '50arms', key: 'startSeen' } as const, false)
// who is compacting, one entry per agent so overlapping compactions (parallel sub-agents crossing the one process-wide threshold together, or a main-agent compaction among them) never
// overwrite each other. Claude Code's classic SessionStart input names no agent (2.1.299), so a `session.compact` proposal that passed enters its agent here and the `compact` restart reads the
// entries to decide whether the MAIN agent is briefed. `main` is the main agent's entry (epoch ms of its proposal) or null. An agent's entry is `done` once core finished its compaction (the
// `session.compact` result), and its own briefing is then told on its first tool result; a proposal that was skipped or failed removes its entry. An entry older than COMPACTING_NOTE_TTL_MS, or of
// a sub-agent that stopped, is dropped. Residual risk, UNVERIFIED live: a compaction whose result never comes back (the engine dies mid-way) keeps its entry for up to the age bound, during which a restart
// that cannot be attributed (onPreCompact names which) is read as that sub-agent's and does not brief the main agent. The same holds while a sub-agent has finished compacting but has not yet made its next
// tool call (its entry stays until that call). Rare case: when the main agent and a sub-agent compact together, the sub-agent's restart can use up the main entry; if the main compaction then fails,
// the main agent gets a stray briefing.
const compacting = atom({ plugin: '50arms', key: 'compacting' } as const, { main: null, agents: {} } as CompactingState)
// the bare ids of the sub-agents running now: from a sub-agent's start until its run ends (noteRunEnded), which for a background one is not each turn's end (outlivesTurn, context/record.ts). The session title's building mark shows while it is not empty.
const runningAgents = atom({ plugin: '50arms', key: 'runningAgents' } as const, [] as string[])
// a new Claude Code process owes 50 Arms the list of its live sub-agents (sendLiveAgents), so the rows of the sub-agents the process before it lost stop counting as running. Set by the
// process's first start, emptied once 50 Arms took the list; a /clear carries it, so a clear before that still sends it. Never under the key `liveAgentsOwed`: a session updated in place may still hold an older plugin's true or false there.
const liveAgentsReport = atom({ plugin: '50arms', key: 'liveAgentsReport' } as const, null as LiveAgentsReport)
// the reports' memory between events (see ReportState).
const reports = atom({ plugin: '50arms', key: 'reports' } as const, { agents: {}, shells: [], planId: null } as ReportState)
// the relay's undelivered events, kept beside the module's own outbox (relay/outbox.ts says why): $.state outlives a reload of this module, the module variable does not.
// the card-shaped refs each sub-agent was briefed on, by agent id (reports/briefs.ts): its finish names the cards among them.
const agentBriefs = atom({ plugin: '50arms', key: 'agentBriefs' } as const, NO_BRIEFS as Briefs)
// what the plugin kept of each sub-agent when it spawned: its description, whether it runs in the background, whether the main loop spawned it (context/record.ts); the finish notice reads it.
const spawnedAgents = atom({ plugin: '50arms', key: 'spawnedAgents' } as const, {} as SpawnedAgents)
// the policy bundle's state: the bundle held, what each agent context was told, the holds, the start to be told, the owed start events and moments, and the report queue (hooks/bundle/state.ts).
// The start to be told (`pendingStart`): on a desktop or headless startup, resume and fork the engine has not bound the session when SessionStart runs, so `$.mcp.call` and `$.tool.list` throw there. SessionStart only records
// the start, and the next prompt.submit or tool result (bound) takes it and tells the model what the start has to say.
const behavior = atom({ plugin: '50arms', key: 'behavior' } as const, NO_BEHAVIOR as Behavior)
// what the session holds, for the role (`plan:<id>`, `card:<ref>`, `none` after a leave), as the last accepted connect that changed it named it (the model's or the plugin's own: `noteHeld`), or the dashboard's session row a start was
// told on when the stored view said otherwise (it has not loaded yet, or is older: `sessionContext`), until the first `ready` load that began after it shows the server's own (`applyLoaded`, the one place it is cleared, by `token`). It is reset where `modelPlan` is. While it is set, `roleKeyNow` reads it instead of the stored view, so the role key never changes under a connect.
const connectHeld = atom({ plugin: '50arms', key: 'connectHeld' } as const, null as { key: string; token: string } | null)
const relayOutbox = atom({ plugin: '50arms', key: 'relayOutbox' } as const, [] as PendingEvent[])
const shownReportsOwed = atom({ plugin: '50arms', key: 'shownReportsOwed' } as const, [] as string[])
// the held idle-only record, with what the session held as it came (`holds`, the role key): it names that job, so it is submitted only while the session's row still holds the same (submitHeldNudge)
const heldNudge = atom({ plugin: '50arms', key: 'heldNudge' } as const, null as HeldNudge | null)
// `countsFrom`: a call of the session made from then on is one the dashboard is sure to count after it decided the nudge (dropOutdatedNudge)
// `shownReport`: the record's own, made once its prompt entered the session; a nudge that is dropped makes none
type HeldNudge = { planId: number | null; text: string; holds: string; countsFrom: number; shownReport?: string }
// the held ask of the dispatch queue (relay/ask.ts)
const heldAsk = atom({ plugin: '50arms', key: 'heldAsk' } as const, null as HeldAsk | null)
// when the session or a sub-agent of it last called 50 Arms (the call's start, then its answer), the plugin's own calls left out; null before the first
const lastModelCallAt = atom({ plugin: '50arms', key: 'lastModelCallAt' } as const, null as number | null)
// the worktree failures of a connected fix job already told to the model (ready/connect-job.ts): a repeat of the same job's identical failure adds no line to its connect answer
const jobFailuresTold = atom({ plugin: '50arms', key: 'jobFailuresTold' } as const, [] as JobFailureTold[])
// the card 50 Arms last answered the session holds, and where it works on it (builder/worktree.ts `CardWorktree`): what the worktree check and the leave read, written by `noteCard`. $.state, so a reload keeps it; carried across a /clear, which keeps the card.
const cardWorktree = atom({ plugin: '50arms', key: 'cardWorktree' } as const, null as CardWorktree | null)
// the session's cards beside the held one: claimed with `pickup`, or a fix job accepted (builder/worktree.ts `besideWith`). $.state, so a reload keeps them; carried across a /clear, which hands none back.
const cardsBeside = atom({ plugin: '50arms', key: 'cardsBeside' } as const, [] as CardWorktree[])
// the cards let go of whose place the session has not been taken out of yet (`leaveOwed`). $.state, so a reload in the middle of a turn still finds them; carried across a /clear, which moves nobody.
const leavesOwed = atom({ plugin: '50arms', key: 'leavesOwed' } as const, [] as CardWorktree[])
// the events issued to the session that asked to be acknowledged and whose acknowledgement call has not succeeded (relay/outbox.ts, shouldDropResend). $.state, so a reload keeps it.
const ackInFlight = atom({ plugin: '50arms', key: 'ackInFlight' } as const, [] as AckInFlight)
// this session's update onto a new version (update/session-update.ts), once a release below the floor started one. $.state, so a reload in the middle of a step finds it.
const sessionUpdate = atom({ plugin: '50arms', key: 'sessionUpdate' } as const, null as UpdateRun | null)
// the event relay stopped because the session's platform MCP server is below the event stream's floor: such a server cannot hear the dashboard's request to compact for the update, so the plugin tells the
// agent the update is ready itself (told: it did). $.state, so a reload keeps it.
const outdatedStop = atom({ plugin: '50arms', key: 'outdatedStop' } as const, null as OutdatedStop | null)
// the release the answer to the agent's own ready call carried while the relay was stopped (no stream frame reaches such a server): acted on like the control file's, once. $.state, so a reload keeps it.
const heldRelease = atom({ plugin: '50arms', key: 'heldRelease' } as const, null as ReadyRelease | null)
// the Browser pane tabs sub-agents opened (relay/browser-guard.ts): $.state outlives a reload of this module, so a sub-agent keeps its tab across one
const browserTabs = atom({ plugin: '50arms', key: 'browserTabs' } as const, NO_BROWSER_TABS as BrowserTabs)

// Every $.state value of the plugin is carried across a /clear (a scan test holds the two lists below to the atoms declared above). claude.exe 2.1.317 empties a plugin's
// whole $.state when a /clear opens the next conversation (measured with a probe module: `session.end` still reads the ending conversation's values, `classic.SessionStart` (source `clear`)
// reads none, and what it writes stays), while the process, its MCP server, its loops and its timers go on. Each value belongs to the process: what a new conversation must not inherit is
// reset by the clear's own steps (onSessionEnd, onClassicSessionStart), as it was while $.state lived through a /clear. So one step carries them all, in a module variable: the clear's
// `session.end` reads every value (carryAcrossConversation) and the start that opens the next conversation writes every one back before anything else (restoreCarried). A /resume in the
// same process takes the same step. Each read and write names its atom, since the engine's scan lists a module's values only from such literal calls (a list of atoms refuses to load).

// what the ending conversation's `session.end` read, for the `classic.SessionStart` that opens the next one (restoreCarried); null at every other moment
let carriedState: Record<string, any> | null = null

// The last step of a /clear's or a /resume's `session.end`, after its own writes: every value the conversation holds, read while the engine still keeps them.
async function carryAcrossConversation($: any): Promise<void> {
  const reads: Record<string, Promise<unknown>> = {
    view: read($, view),
    gate: read($, gate),
    dismissed: read($, dismissed),
    busy: read($, busy),
    title: read($, title),
    startup: read($, startup),
    modelPlan: read($, modelPlan),
    connectHeld: read($, connectHeld),
    signInRequest: read($, signInRequest),
    computerConnect: read($, computerConnect),
    signInDueUntil: read($, signInDueUntil),
    machineRegistration: read($, machineRegistration),
    permissionRequests: read($, permissionRequests),
    transcript: read($, transcript),
    usageError: read($, usageError),
    measuredAt: read($, measuredAt),
    relay: read($, relay),
    readyLoop: read($, readyLoop),
    readyShells: read($, readyShells),
    shellStarts: read($, shellStarts),
    eventsWarned: read($, eventsWarned),
    turnReport: read($, turnReport),
    mcpIds: read($, mcpIds),
    bootEngineId: read($, bootEngineId),
    turn: read($, turn),
    finishedAgents: read($, finishedAgents),
    ownStartReports: read($, ownStartReports),
    lastStamp: read($, lastStamp),
    mantraOwed: read($, mantraOwed),
    textSizesOf: read($, textSizesOf),
    diskTold: read($, diskTold),
    diskMeasured: read($, diskMeasured),
    diskHome: read($, diskHome),
    endedSession: read($, endedSession),
    desktopHosted: read($, desktopHosted),
    idleSince: read($, idleSince),
    appVersion: read($, appVersion),
    browserMissingTold: read($, browserMissingTold),
    browserTabs: read($, browserTabs),
    armedPercent: read($, armedPercent),
    sessionCompactSeen: read($, sessionCompactSeen),
    engineCompact: read($, engineCompact),
    claimedRelease: read($, claimedRelease),
    compactionClear: read($, compactionClear),
    startSeen: read($, startSeen),
    compacting: read($, compacting),
    runningAgents: read($, runningAgents),
    liveAgentsReport: read($, liveAgentsReport),
    reports: read($, reports),
    agentBriefs: read($, agentBriefs),
    spawnedAgents: read($, spawnedAgents),
    relayOutbox: read($, relayOutbox),
    shownReportsOwed: read($, shownReportsOwed),
    heldNudge: read($, heldNudge),
    heldAsk: read($, heldAsk),
    lastModelCallAt: read($, lastModelCallAt),
    ackInFlight: read($, ackInFlight),
    jobFailuresTold: read($, jobFailuresTold),
    sessionUpdate: read($, sessionUpdate),
    outdatedStop: read($, outdatedStop),
    heldRelease: read($, heldRelease),
    cardWorktree: read($, cardWorktree),
    cardsBeside: read($, cardsBeside),
    leavesOwed: read($, leavesOwed),
    behavior: read($, behavior),
    permissionPrompts: read($, permissionPrompts),
    personReport: read($, personReport),
    personContexts: read($, personContexts),
    personPresence: read($, personPresence),
  }
  carriedState = Object.fromEntries(await Promise.all(Object.entries(reads).map(async ([key, value]) => [key, await value] as const)))
}

// The first step of a `classic.SessionStart`: a /clear's or a /resume's start writes back every value the ending conversation's `session.end` carried, then loads the view afresh. Taken
// once: any other start drops what was carried. A write some loop made in the moment between the engine emptying $.state and this start is overwritten by the value read just before
// (the module's own copies, such as the relay's outbox, write theirs again at their next change).
async function restoreCarried($: any, source: unknown): Promise<void> {
  const carried = carriedState
  carriedState = null
  if (carried === null || (source !== 'clear' && source !== 'resume')) return
  await Promise.all([
    update($, view, () => carried.view),
    update($, gate, () => carried.gate),
    update($, dismissed, () => carried.dismissed),
    update($, busy, () => carried.busy),
    update($, title, () => carried.title),
    update($, startup, () => carried.startup),
    update($, modelPlan, () => carried.modelPlan),
    update($, connectHeld, () => carried.connectHeld),
    update($, signInRequest, () => carried.signInRequest),
    update($, computerConnect, () => carried.computerConnect),
    update($, signInDueUntil, () => carried.signInDueUntil),
    update($, machineRegistration, () => carried.machineRegistration),
    update($, permissionRequests, () => carried.permissionRequests),
    update($, transcript, () => carried.transcript),
    update($, usageError, () => carried.usageError),
    update($, measuredAt, () => carried.measuredAt),
    update($, relay, () => carried.relay),
    update($, readyLoop, () => carried.readyLoop),
    update($, readyShells, () => carried.readyShells),
    update($, shellStarts, () => carried.shellStarts),
    update($, eventsWarned, () => carried.eventsWarned),
    update($, turnReport, () => carried.turnReport),
    update($, mcpIds, () => carried.mcpIds),
    update($, bootEngineId, () => carried.bootEngineId),
    update($, turn, () => carried.turn),
    update($, finishedAgents, () => carried.finishedAgents),
    update($, ownStartReports, () => carried.ownStartReports),
    update($, lastStamp, () => carried.lastStamp),
    update($, mantraOwed, () => carried.mantraOwed),
    update($, textSizesOf, () => carried.textSizesOf),
    update($, diskTold, () => carried.diskTold),
    update($, diskMeasured, () => carried.diskMeasured),
    update($, diskHome, () => carried.diskHome),
    update($, endedSession, () => carried.endedSession),
    update($, desktopHosted, () => carried.desktopHosted),
    update($, idleSince, () => carried.idleSince),
    update($, appVersion, () => carried.appVersion),
    update($, browserMissingTold, () => carried.browserMissingTold),
    update($, browserTabs, () => carried.browserTabs),
    update($, armedPercent, () => carried.armedPercent),
    update($, sessionCompactSeen, () => carried.sessionCompactSeen),
    update($, engineCompact, () => carried.engineCompact),
    update($, claimedRelease, () => carried.claimedRelease),
    update($, compactionClear, () => carried.compactionClear),
    update($, startSeen, () => carried.startSeen),
    update($, compacting, () => carried.compacting),
    update($, runningAgents, () => carried.runningAgents),
    update($, liveAgentsReport, () => carried.liveAgentsReport),
    update($, reports, () => carried.reports),
    update($, agentBriefs, () => carried.agentBriefs),
    update($, spawnedAgents, () => carried.spawnedAgents),
    update($, relayOutbox, () => carried.relayOutbox),
    update($, shownReportsOwed, () => carried.shownReportsOwed),
    update($, heldNudge, () => carried.heldNudge),
    update($, heldAsk, () => carried.heldAsk),
    update($, lastModelCallAt, () => carried.lastModelCallAt),
    update($, ackInFlight, () => carried.ackInFlight),
    update($, jobFailuresTold, () => carried.jobFailuresTold),
    update($, sessionUpdate, () => carried.sessionUpdate),
    update($, outdatedStop, () => carried.outdatedStop),
    update($, heldRelease, () => carried.heldRelease),
    update($, cardWorktree, () => carried.cardWorktree),
    update($, cardsBeside, () => carried.cardsBeside),
    update($, leavesOwed, () => carried.leavesOwed),
    update($, behavior, () => carried.behavior),
    update($, permissionPrompts, () => carried.permissionPrompts),
    update($, personReport, () => carried.personReport),
    update($, personContexts, () => carried.personContexts),
    update($, personPresence, () => carried.personPresence),
  ])
  // a resumed conversation has its own history: the time held, and one still being looked up, are of another
  if (source === 'resume') {
    lateWroteAt = null
    await update($, personPresence, presenceResumed)
  }
  // the new conversation's transcript does not hold when the person last wrote in the old one
  keepWroteAt($)
  if (lateWroteAt !== null) detach($, 'Finding when you last wrote', takeLateWroteAt($, lateWroteAt))
  // a fresh conversation (or another session taking this one's place) in the same process: what the dashboard shows may have moved while they were in the old one. Loaded from here, so
  // the load and its lock live in the new conversation's $.state, never across the emptying
  detach($, 'Plan refresh', refresh($, true))
}

// the engine follows `$` only into a function declared in the SAME file (`claude plugin
// validate` refuses it across an import), and refuses a closure that receives `$` declared
// inside `register`. So every function that takes `$` is a top-level declaration here; the
// drawing, shaping and constants live in ./plan/* as pure code, and this file hands the
// drawings their handlers (handlers()).

// the plan event relay's loop, at most one (a handle, so a module variable: a reload cancels the old environment's
// waits, ends its loop, and session.start starts the new one). `dead` ends a loop at its next step and makes whatever its pending
// call answers late be ignored.
// `told`: the last failure line of its waits told to the session by this run (the same text is told once until a wait succeeds): per run, so an ended run
// can never clear or set what the new run has told.
// `toolGone`: the run's failed waits in a row whose evidence is "the plugin server lists tools but not plan_events_wait" (count, and when the first came).
// `planId: null` is the relay of a signed-in session on no plan (session records only: pacing, auto-resume).
// `beat` is the wall-clock time of the loop's last step (0 before the first), what the stall watch judges.
// `shortWaits`: how many short waits are left since the last main turn ended; `isShort`: the last wait asked for was one; `endWait`: gives up the open wait, null when none is open.
type RelayRun = { planId: number | null; dead: boolean; told: string | null; toolGone: { count: number; since: number } | null; beat: number; shortWaits: number; isShort: boolean; endWait: (() => void) | null }
let relayRun: RelayRun | null = null
// the events the poll loop has taken and the pump has not delivered yet (relay/outbox.ts says why they are not delivered by the loop). Handles
// (the delivery promises), so a module variable: a reload starts with none, and `restoreOutbox` rebuilds it from the `relayOutbox` atom, the copy $.state keeps.
let outbox: Queued[] = []
// the stall watch, one per process (a handle), the run it last saw with the time it first saw it, and when its last tick ran.
let stallTicker: { cancel: () => void } | null = null
let stallSeen: { run: RelayRun; since: number } | null = null
let stallTickAt: number | null = null
// The plan whose relay the server stopped, or that is signed out: it is not started again until something asks (a connect, the
// model's session_connect, a sign-in), so a refresh cannot restart a stopped relay in a loop.
// boxed, because a halt on no plan (`planId: null`) is a halt too.
let relayHalted: { planId: number | null } | null = null
// the usage report's timer, one per session.
let usageTicker: { cancel: () => void } | null = null
// the idle check for an agent's ready that lands while no main turn is running (see idleCompactionCheck).
let compactionTicker: { cancel: () => void } | null = null
// the fast claim poll, running only while a permission request is open (syncPermissionPoll).
let permissionTicker: { cancel: () => void } | null = null
// a fast tick is skipped while the last one's claims are still out (slow answers must not stack claim traffic). A
// module variable: a reload starts with no claim of its own in flight.
let permissionTickBusy = false

// a dashboard call has succeeded in this session. Module state, cleared at every session start.
let dashboardAnswered = false

// the start-up steps themselves are the `startup` atom (startup.ts). Module state is only what a reload may lose: `sessionUp`: the desktop app has answered a call
// about this session, so its title sync need not wait. `titleSyncWaiting`: one title sync is already waiting for that, so another request adds nothing (it reads the latest view when it
// runs). `eventsToastHeld`: one held event-relay toast is already waiting out the grace period. `listenerRecheckHeld`: one reload of a listener that reads as
// starting is already waiting.
let sessionUp = false
let titleSyncWaiting = false
let eventsToastHeld = false
let listenerRecheckHeld = false

// One dashboard call through the session's own dashboard MCP server (the plugin's, SERVER, unless a caller names the one its session has: the pacing calls do, liveServer): same credential, same
// x-danx-session-id header. EVERY call here is the plugin's background work, never the agent's own, so it carries
// `background: true` (the MCP turns it into a request header): the dashboard keeps the session registered and live for it but does not take it as
// the agent acting, which would end the agent's pause. The agent's own 50arms_api calls never pass through here. Any rejection (including the engine's "no such server") is an error shown as one.
// A call on the plugin's own server names the conversation it is made for (`extra.conversation`, a sub-agent's id where the plugin acts for one, a start name where it reads the instruction of one that has not started, else the main conversation; hooks/context/conversation.ts).
// A platform server too old to take the argument refuses it, and that refusal is the "older than the plugin" failure, which tells the person the fix.
async function api($: any, method: string, path: string, extra: ApiExtra = {}, server: string = SERVER): Promise<Api> {
  const { conversation: given, ...rest } = extra
  const conversation = server === SERVER ? callConversation(true, undefined, given) : null
  let res
  try {
    res = await $.mcp.call(server, '50arms_api', { method, path, ...rest, background: true, ...(conversation === null ? {} : { conversation }) })
  } catch (err: any) {
    const failed = await failedCall($, err)
    // the engine's "no connected MCP tool" is the server absent, a session with no key, or a sign-in whose tool list is still due: serverStanding tells them apart, and only the second is signed out
    if (failed.unreachable === true && (await serverStanding($, server)) === 'signed-out') return { ok: false, status: 0, body: { error: SIGNED_OUT_MARK } }
    return failed
  }
  const outcome = await wholeAnswer($, toolOutcome(res), extra.reply_to_file === true)
  // a dashboard call that succeeded proves the session signed in; the spawn claim then refuses when the server is later unreachable
  if (outcome.ok) dashboardAnswered = true
  await noteOutdated($, outdatedSignalOf(method, path, outcome.status, outcome.body))
  // whichever call hears it first: a key a person revoked and one that lapsed both end the session's hold in 50 Arms
  if (outcomeRevokedBy(outcome) !== null || isSignedOut(outcome)) await noteCard($, null)
  return outcome
}

// Every call to the plugin's platform server names the conversation it is made in (hooks/context/conversation.ts). A call the plugin made names it in its arguments: the conversation it named,
// else the main conversation. The model's own call (a sub-agent the plugin started included: its calls are its model's) goes out exactly as the model sent it, since auto permission mode reviewed
// it so and a change voids its verdict for every other call of the response: its conversation, what that conversation runs on, the folder it works in, and on a call after which the plugin names the thread the thread's real title, are written beside it, to the file
// the server reads for that call by its tool use id, and the file is removed once the call has answered. Registered after every other tool.call hook, so it runs innermost, just before the call goes out.
async function onConversationStamp($: any, e: any, next: any) {
  if (!namedBeside(next.origin, e)) return next(ownCallStamped(e, await conversationRunsOn($, callConversation(true, e.agentId, e.conversation))))
  const path = await writeCallStatement($, e, next.origin)
  const startedAt = await $.clock.now()
  await update($, lastModelCallAt, () => startedAt)
  try {
    const ran = await next(e)
    await dropOutdatedNudge($, e, startedAt, answerOf(ran).ok)
    return ran
  } finally {
    if (path !== null) detach($, 'Removing a 50 Arms call\'s conversation file', $.fs.remove(path))
  }
}

// The statement of the model's call `e`, written to its file before the call goes out; the file's path, or null when none could be written. A call that cannot be named still runs (the server
// then counts it as the whole session's): the fault is told once per cause, never a reason to refuse the agent's call.
const callNamingFaultsTold = new Set<string>()
async function writeCallStatement($: any, e: any, origin: { plugin: string }): Promise<string | null> {
  try {
    const home = await homeDir($)
    if (home === null) throw new Error('no home directory')
    const path = toolUseFilePath(home, e.tool_use_id)
    if (path === null) throw new Error(`the call's tool use id ${JSON.stringify(e.tool_use_id)} names no file`)
    // a connect, or a pickup, which connects a session that holds nothing: the server reads the title's presence as "the plugin names this thread", and orders the model no rename
    const title = e.tool === toolName('session_connect') || isPickup(e) ? await realTitleOf($, e, origin) : null
    await $.fs.write(path, JSON.stringify(modelCallStatement(e.agentId, await callFolder($), await conversationRunsOn($, conversationOf(e.agentId)), title ?? undefined)))
    return path
  } catch (err) {
    tellCallNamingFault($, `A 50 Arms call could not name its conversation, so 50 Arms counts it as the whole session's: ${errMessage(err)}`)
    return null
  }
}

function tellCallNamingFault($: any, fault: string): void {
  const text = fault.slice(0, TOAST_ERROR_MAX)
  if (callNamingFaultsTold.has(text)) return
  callNamingFaultsTold.add(text)
  $.ui.toast(text)
}

// What the main conversation's last model request ran on, noted as the request starts (`noteStep`), so before any call its response makes. The effort is the one the request asked for: a limit
// that lowers it on the way out is not seen here, as it is in a sub-agent's `lastRequest`. Module state: a reload knows nothing until the next request,
// and a call made in between names neither.
let mainRunsOn: RunsOn = RUNS_ON_UNKNOWN

const conversationRunsOn = async ($: any, conversation: unknown): Promise<RunsOn> => (conversation === MAIN_CONVERSATION ? mainRunsOn : agentRunsOn($, conversation))

// What a sub-agent runs on: its last request as the engine sent it, after a pacing move, a fallback or a cap. The list's own `effort` is only the one set for the agent and is absent for one that takes a default.
async function agentRunsOn($: any, agentId: unknown): Promise<RunsOn> {
  try {
    const listed: { id: string; lastRequest?: { model: string; effort?: string | number } }[] = await $.agent.list()
    return runsOnOf(listed.find(a => a.id === agentId)?.lastRequest)
  } catch (err) {
    tellCallNamingFault($, `A 50 Arms call could not name the model and effort it runs on, so 50 Arms records them as unavailable: ${errMessage(err)}`)
    return RUNS_ON_UNKNOWN
  }
}

// The absolute folder the conversation making the call works in now: inside a hook `$.session.cwd()` is the calling loop's own, a sub-agent's included, where `$.session.root()` is the session's.
// Null when it cannot be read: the call then names no folder, never a guessed one.
async function callFolder($: any): Promise<string | null> {
  try {
    const folder: unknown = await $.session.cwd()
    if (typeof folder !== 'string' || !isAbsolute(folder)) throw new Error(`the working folder read as ${JSON.stringify(folder)}, which is no absolute path`)
    return folder
  } catch (err) {
    tellCallNamingFault($, `A 50 Arms call could not name its folder, so 50 Arms' file tools act in the folder last named: ${errMessage(err)}`)
    return null
  }
}

// The files of calls whose hook never removed one (the process ended mid-call), once they are older than any call runs.
async function pruneCallStatements($: any): Promise<void> {
  const home = await homeDir($)
  if (home === null) return
  const dir = toolUseDir(home)
  if (!(await $.fs.exists(dir))) return
  const stale = staleToolUseFiles(await $.fs.list(dir), await $.clock.now())
  for (const name of stale) await $.fs.remove(`${dir}/${name}`)
}

// The names of the server's own tools in the session's tool list; null when the list cannot be read (not bound).
async function ownToolNames($: any, server: string): Promise<string[] | null> {
  try {
    return (await $.tool.list()).map((t: any) => t.name).filter((name: string) => name.startsWith(serverToolName(server, '')))
  } catch {
    return null
  }
}

// What the session's tool list says about the dashboard server: the ONE place the three states are told apart, because the engine words a tool a connected server lacks the same as a server that is
// not connected ("no connected MCP tool"). `absent`: none of the server's tools are listed (not connected yet, or gone). `signed-out`: it lists tools but not `50arms_api`, which is what a session with no
// key is served (only `session_connect` and `restart_notice`), whatever the session did before. `sign-in-due`: that same list, within the window of a sign-in that has just been completed (signInCompleted),
// whose tools the app lists a little later. `ready`: `50arms_api` is listed, or the list cannot be read (the call itself will say).
type ServerStanding = 'absent' | 'signed-out' | 'sign-in-due' | 'ready'
async function serverStanding($: any, server: string): Promise<ServerStanding> {
  const own = await ownToolNames($, server)
  if (own === null) return 'ready'
  if (own.length === 0) return 'absent'
  if (own.includes(serverToolName(server, '50arms_api'))) {
    // the list shows the key: the window is over
    if ((await read($, signInDueUntil)) !== null) await update($, signInDueUntil, () => null)
    return 'ready'
  }
  // asked of the newest value (`tryNow` says why that takes an `update`): a hook that began before the sign-in was completed finds its window too
  const due = await update($, signInDueUntil, cur => cur)
  return due !== null && (await $.clock.now()) < due ? 'sign-in-due' : 'signed-out'
}

// A sign-in completed (the key is stored): until the app lists the dashboard tools, or SIGN_IN_TOOLS_WAIT_MS has passed, a call that finds none answers unreachable (the relay retries, the spawn claim stays
// strict) and not signed out. It is $.state, so a reload of the module in the middle finds it, and it ends by the clock alone when the list never changes.
async function signInCompleted($: any): Promise<void> {
  const until = (await $.clock.now()) + SIGN_IN_TOOLS_WAIT_MS
  await update($, signInDueUntil, () => until)
}

// The ONE wait on the session's tool list, polled every SERVER_POLL_MS until `done` accepts the standing or `deadlineAt` passes (the standing then). 'unloaded': the wait rejected because the plugin's
// environment was unloaded (a reload), which ends the caller's work with it.
async function untilStanding($: any, deadlineAt: number, done: (standing: ServerStanding) => boolean): Promise<ServerStanding | 'unloaded'> {
  for (;;) {
    const standing = await serverStanding($, SERVER)
    if (done(standing)) return standing
    const left = deadlineAt - (await $.clock.now())
    if (left <= 0) return standing
    try {
      await $.clock.sleep(Math.min(SERVER_POLL_MS, left))
    } catch {
      return 'unloaded'
    }
  }
}

// the plan refresh that follows a sign-in, once the app lists the dashboard tools (or the sign-in's window is over)
async function refreshAfterSignIn($: any): Promise<void> {
  const due = await read($, signInDueUntil)
  if (due !== null && (await untilStanding($, due, standing => standing !== 'sign-in-due')) === 'unloaded') return
  await refresh($, true)
}

// A 50arms_api answer comes as `reply_file` with no body when the call asked for a file (`reply_to_file`) or the answer was over the MCP's 40,000-character inline limit: its body is read from that file and checked against
// the file's sha256 the answer names, so every reader of an answer reads the whole of it and exactly what the MCP wrote. A file that cannot be read, or whose hash differs, is a failure that names it, never an answer with no body.
// A call that asked for a file and got a body inline (a dashboard answer with status; status 0 is the MCP's own failure text) is a failure too: the plugin never takes a bundle from a tool result, which Claude Code refuses above its size limit.
async function wholeAnswer($: any, outcome: Api, askedForFile: boolean): Promise<Api> {
  if (outcome.replyFile === undefined) {
    if (!askedForFile || outcome.status === 0) return outcome
    return { ok: false, status: outcome.status, body: { error: 'the answer carried its body inline although the call asked for a reply file' } }
  }
  const failed = (why: string): Api => ({ ok: false, status: outcome.status, body: { error: `the answer's reply file ${outcome.replyFile} could not be read (${why})` } })
  if (outcome.replySha256 === undefined) return failed('the answer names no sha256')
  let text: string | null
  try {
    text = await $.fs.read(outcome.replyFile)
  } catch (err: any) {
    return failed(errMessage(err))
  }
  if (typeof text !== 'string') return failed('no such file')
  const sha = sha256Hex(text)
  if (sha !== outcome.replySha256) return failed(`its sha256 ${sha} is not the ${outcome.replySha256} the answer names`)
  try {
    return { ok: outcome.ok, status: outcome.status, body: JSON.parse(text) }
  } catch {
    return failed('not JSON')
  }
}

// what a thrown call to the plugin's server means, never in the engine's raw words
async function failedCall($: any, err: any): Promise<Api> {
  const message = String(err?.message ?? err)
  // `unreachable` is the engine's "no such server" and nothing else: the plugin's own server is not connected (yet). The plan
  // load carries it on its error view (the start-up record then waits for the MCP tools, startup.ts `afterLoad`); the pacing and usage readers
  // stay quiet about it until a read has succeeded.
  const notConnected = isServerNotConnected(message)
  // a classifier refusal shows the person's sentence and fix wherever the error is shown (toasts, lines), never the engine's raw words; those are kept whole on `refusal` for the relay's start and the load's blocked view
  const refusal = classifierRefusal(message)
  // a 50 Arms MCP older than the plugin refuses a key the hooks send; its failure is one whole sentence naming the fix (`sentence`, so errText adds no prefix)
  const failed: Api =
    refusal !== null ? { ok: false, status: 0, body: { error: BLOCKED_LINE }, refusal, sentence: true }
    : isStaleMcpRefusal(message) ? { ok: false, status: 0, body: { error: staleMcpLine(await isUpdating($)) }, sentence: true, staleMcp: true }
    : { ok: false, status: 0, body: { error: message.slice(0, CALL_ERROR_MAX) } }
  if (!notConnected) return failed
  failed.unreachable = true
  return failed
}

const DASHBOARD_ORIGIN_KEY = 'dashboardOrigin'

// the one door to $.store (hooks/store/recover.ts holds the wait for another session's lock on the store file and the recovery of a zeroed one; this is its only wiring to the engine's `$`). Every `$.store`
// call of the plugin is made here, in `storeIo`, and reached through `storeOp`.
function storeIo($: any): StoreIo {
  return {
    run: async call => {
      if (call.op === 'get') return $.store.get(call.key)
      if (call.op === 'set') return $.store.set(call.key, call.value)
      if (call.op === 'delete') return $.store.delete(call.key)
      return $.store.keys()
    },
    probe: async () => void (await $.store.keys()),
    readBase64: async path => ((await $.fs.read(path, { as: 'bytes' })) as { base64: string }).base64,
    write: (path, text) => $.fs.write(path, text),
    now: async () => $.clock.now(),
    sleep: ms => $.clock.sleep(ms),
    toast: text => void $.ui.toast(text),
  }
}

async function storeOp($: any, call: StoreCall): Promise<any> {
  return storeDoor(storeIo($), call)
}

async function loadView($: any) {
  const refreshedAt = await isoNow($)
  const loaded = await loadPlan((method, path, extra) => api($, method, path, extra), refreshedAt)
  // the band's links need the dashboard origin even when this load could not read it (signed out, a failed call, a
  // session just started): the last origin a plan list answered is kept in $.store (across sessions) and stands in for it.
  const seen = await storeOp($, { op: 'get', key: DASHBOARD_ORIGIN_KEY })
  if (loaded.dashboardUrl !== null) {
    // written on a change only: a write rewrites the whole file every session shares, under its lock, and every refresh of every session comes here
    if (seen !== loaded.dashboardUrl) await storeOp($, { op: 'set', key: DASHBOARD_ORIGIN_KEY, value: loaded.dashboardUrl })
    return loaded
  }
  return typeof seen === 'string' ? { ...loaded, dashboardUrl: seen } : loaded
}

// the plan the session was on is kept through every view that does not know it (a failed load, a signed-out one) for Sign in to ask
// for again; a loaded view knows its own.
async function applyLoaded($: any, loaded: any, heldAtStart: { key: string; token: string } | null): Promise<void> {
  // each failure is told once, on the load that makes it appear; the change is decided inside the update, so overlapping loads toast once
  let told: string[] = []
  // the plan the model's own session_connect named stands in for what the refused reads could not say
  const named = loaded.phase === 'blocked' ? await read($, modelPlan) : null
  // a link is never built on a null origin: the load's (or the stored) one, else DANXBOT_DASHBOARD_URL, else the plugin's dashboard_url option; with none, the plan is not named
  const origin = named === null ? null : blockedOrigin({ loaded: loaded.dashboardUrl, env: await $.env.get('DANXBOT_DASHBOARD_URL'), option: dashboardOption })
  // a loaded view knows the plan itself: what the model named is stale from here
  if (loaded.phase === 'ready') await update($, modelPlan, () => null)
  // signed in, with its team agent: whatever the session's start could not tell it, it is told now. Before the view says so: a hook that finds the session signed in then finds the start waiting, and reads no role by itself
  if (isSignedInWithAgent(loaded)) {
    await giveOwedMantra($)
    void settleDetached(reportTextSizes($)).catch(err => logTextSizesDropped($, errMessage(err)))
  }
  await update($, view, cur => {
    told = []
    if (loaded.phase === 'load-failed' && cur.phase !== 'load-failed') told.push(`Plan load failed: ${loaded.error}`)
    if (loaded.needsYouError && cur.needsYouError !== loaded.needsYouError) told.push(`Plan cards unavailable: ${loaded.needsYouError}`)
    if (loaded.phase === 'ready') return loaded
    const base = { ...loaded, resumePlan: cur.connected?.id ?? cur.resumePlan }
    return named === null || origin === null ? base : { ...base, dashboardUrl: origin, connected: { id: named.id, ref: `PLAN-${named.id}`, name: named.name, dashboardUrl: origin } }
  })
  // a loaded view that began after the connect knows what the session holds, whatever it names (the server may have moved since): the connect's key is stale from here. Cleared only once that view is stored, so
  // the role key never reads the view before it does; one conditional update, so a connect noted while this load ran (another token) is kept for the load that follows it
  if (loaded.phase === 'ready' && heldAtStart !== null) await update($, connectHeld, cur => (cur !== null && cur.token === heldAtStart.token ? null : cur))
  // a load that read the session's row says which card it holds; any other (a failed one, one the agent gate answered) says nothing of it
  if (loaded.phase === 'ready' && loaded.agentBlock === null) await noteCard($, await cardNow($))
  for (const t of told) $.ui.toast(t.slice(0, TOAST_ERROR_MAX))
  // what this load proves about the start-up steps (the MCP tools not connected yet or down at the deadline, the dashboard answering)
  await startupOf($).afterLoad(loaded.phase)
  // the app's title follows the count as each load lands, not only at the next prompt
  requestTitleSync($)
  // a write path, never the draw: the events warning's reason is told on the change into it
  await noteEventsWarning($)
  // the view says which plan this session is on, so it says whether a relay runs and for which
  await syncRelay($)
  // a signed-out session reads the machine's registration (registration_only: the call makes no access request); a working connection has none to show
  // a watch that stopped on an error is not started again by every load: each restart would toast the failure again
  if (loaded.phase === 'signed-out' && !(await registrationRecentlyStopped($))) detach($, 'Machine registration', watchRegistration($))
  else if (loaded.phase === 'ready') await abortRegistrationWatch($)
  // what the person typed before the sign-in, or while the dashboard could not be reached, is reported now that the session is signed in
  if (loaded.phase === 'ready') detach($, PERSON_TASK, sendPersonReport($))
  // so is the list of live sub-agents a sign-in was still missing for
  if (loaded.phase === 'ready') detach($, LIVE_AGENTS_TASK, sendLiveAgents($))
  // and the newest turn activity, when it changed before this load or 50 Arms has not taken it yet
  if (loaded.phase === 'ready') detach($, TURN_TASK, sendTurnReport($))
  // and the shown reports 50 Arms has not taken yet
  if (loaded.phase === 'ready') detach($, SHOWN_TASK, sendShownReports($))
  // the session waits on the ready list from its sign-in on: the loop that clears it after a job starts with it
  await ensureReadyLoop($)
}

// A conversation whose start found the session without a usable key is owed the mantra once the session is signed in (and can ask for it). The owing is taken
// here and becomes a pending start, told with the next prompt or tool result like a session start: a sign-in the person made at the band, the model's own approved
// `session_connect` and a ready command's all end in a load, so this is the one place they meet.
async function giveOwedMantra($: any): Promise<void> {
  let owed = false
  await update($, mantraOwed, cur => {
    owed = cur
    return false
  })
  if (!owed) return
  const start: NonNullable<PendingStart> = { sessionId: String(await $.session.id()), source: SIGN_IN_SOURCE, transcriptPath: null, predecessorId: null, momentId: mintMomentId() }
  await settleMoments($)
  await update($, behavior, cur => startWaits(cur, start))
}

// a load that failed outside the load itself (its deadline, a throw): the view goes to the error phase, told once on the change into it.
// `deadline`: the load missed its deadline. The first load missing it is the dashboard start-up step down at its deadline, told by the start-up model (the band's red line and one toast).
async function failView($: any, error: string, deadline = false): Promise<void> {
  let first = false
  await update($, view, cur => {
    first = cur.phase !== 'load-failed'
    return { ...cur, phase: 'load-failed', error }
  })
  if (first) {
    if (deadline && (await startupOf($).isWaiting('dashboard'))) await startupOf($).failed('dashboard')
    else $.ui.toast(`Plan load failed: ${error}`.slice(0, TOAST_ERROR_MAX))
  }
  requestTitleSync($)
}

// The desktop app keeps its own session title, which a hook's `sessionTitle` (onTitle) does not reach: the app's own session server renames it.
// The title carries the connection mark and the Needs You mark as the view and the relay say (sessionTitle); a title already right is left alone.
// A terminal session has no such server, so its title follows at each prompt only.
async function syncTitleMark($: any): Promise<void> {
  if (!(await read($, desktopHosted))) return
  await underTitleLock($, async () => {
    let held = await readAppTitle($)
    // The title is read again right before the write, and a title that changed in between (a rename racing this sync) is the new base. Bounded: a
    // title that keeps changing is left to the next sync.
    for (let tries = 0; held !== null && tries < TITLE_WRITE_TRIES; tries++) {
      const whole = await rememberTitle($, held)
      const want = sessionTitle(whole, await read($, view), await read($, relay), await titleActivity($))
      if (appTitle(want) === held) return
      const again = await readAppTitle($)
      if (again !== held) {
        held = again
        continue
      }
      await setAppTitle($, want)
      return
    }
  })
}

const TITLE_WRITE_TRIES = 3
// how long one title write holds the lock before the next writer goes on
const TITLE_LOCK_MS = 30_000

// Every writer of the desktop app's title runs one at a time, so a sync and a rename never interleave their read and write. A failure of one
// step reaches its own caller only. A step that has not finished within TITLE_LOCK_MS gives the lock up (it goes on, and its caller still awaits it): the desktop app
// can hold a rename for a person's approval, or a call can never answer, and either would otherwise stall every other title write of the session.
let titleChain: Promise<unknown> = Promise.resolve()
function underTitleLock<T>($: any, step: () => Promise<T>): Promise<T> {
  let release = () => {}
  const held = new Promise<void>(resolve => void (release = resolve))
  const previous = titleChain
  titleChain = held
  return previous.then(async () => {
    let timer: { cancel(): void } | null = null
    try {
      timer = $.clock.after(TITLE_LOCK_MS, release)
      return await step()
    } finally {
      timer?.cancel()
      release()
    }
  })
}

// the desktop app's title of this session, trimmed; null when it is empty or unreadable as a title
async function readAppTitle($: any): Promise<string | null> {
  const got = await desktopCall($, 'get_session', { session_id: 'self' })
  const held = JSON.parse(mcpText(got))?.title
  return typeof held === 'string' && held.trim() !== '' ? held.trim() : null
}

// `to` is the whole title with its mark: the app is given what it can hold of it, and the whole one is remembered.
async function setAppTitle($: any, to: string): Promise<void> {
  await desktopCall($, 'set_session_title', { session_id: 'self', title: appTitle(to) })
  await rememberTitle($, to)
}

// One call to the desktop app's session server. The app holds no state for a session that has only just started and refuses every call of it until it does
// ("Session state unavailable"): inside the start-up window the call waits for that step and a refusal past the deadline fails loudly; after it the call is made once, as any
// other, and a refusal then is told by its caller. An answer at any time marks the session up, which clears a session step that failed at the deadline.
async function desktopCall($: any, tool: string, args: object): Promise<any> {
  const got = await startupOf($).whenUpInWindow('session', async () => {
    const r = await $.mcp.call(DESKTOP_SESSION_SERVER, tool, args)
    if (r.isError) throw new Error(`${tool}: ${mcpText(r)}`)
    return r
  }, true)
  sessionUp = true
  return got
}

// The title sync is asked for by every load, prompt and relay change. Until the desktop app has answered about this session one waiting sync stands for
// them all (it reads the latest view when it runs); after that each request runs.
function requestTitleSync($: any): void {
  if (!sessionUp) {
    if (titleSyncWaiting) return
    titleSyncWaiting = true
    detach($, 'The session title mark', syncTitleMark($).finally(() => void (titleSyncWaiting = false)))
    return
  }
  detach($, 'The session title mark', syncTitleMark($))
}

// The plugin's remembered title (the one a later sign-in sends to session_connect) is the app's latest, never a name from before a rename, and whole where the app holds
// it cut (wholeTitle). Answers the whole title, with the mark `held` carries. It is remembered at the length 50 Arms and the app take.
async function rememberTitle($: any, held: string): Promise<string> {
  let whole = held
  await update($, title, cur => {
    whole = wholeTitle(held, cur)
    return appTitle(unmarkedTitle(whole)) || cur
  })
  return whole
}

// A connect answer (a session_connect, or a pickup that connected) whose `naming` block is `needed` carries the exact thread title. On a desktop
// session the plugin sets it itself (with the state mark), then connects again with that title so the server records it. A terminal session has
// no title tool and keeps the model's instruction. Returns what was done or failed, or null when there was nothing to name.
// The server orders the model nothing about a title the plugin sets, so a rename that failed is told to the model here: nothing else tells it.
// The title is set marked as connected (the answer that named it proves the session holds the work with its agent); the sync that follows moves the mark on to what the view says.
// The second connect is a connect like the model's: the server hands it the events held for the session between the two connects (`missedEvents`) and marks them received, so the model,
// who never sees this answer, is given them in the note (`withNamedNote`). An answer that cannot be read whole, or has no events list, is a failed second connect: the events it took are unknown.
// Its owed comments are not read here: the owed-comments reminder brings them to the model.
type Named = { title: string; missed: unknown[] } & ({ failed: null } | { failed: 'rename' | 'connect'; why: string })
const notRenamed = (title: string, why: string): Named => ({ title, missed: [], failed: 'rename', why })
// the exact title a `naming` block asks for, or null when it asks for none
const neededTitle = (naming: any): string | null =>
  naming?.status === 'needed' && typeof naming.title === 'string' && naming.title.trim() !== '' ? naming.title.trim() : null
async function applyNaming($: any, target: unknown, naming: any): Promise<Named | null> {
  const exact = neededTitle(naming)
  if (exact === null || !(await read($, desktopHosted))) return null
  // the model's connect already succeeded on the server: a failure here is told, never thrown out of the hook
  // The connect just succeeded, so the session holds the agent the title names: the exact title is set as 50 Arms gave it, never run through
  // the view (which can still read signed out when this same call signed the session in, e.g. a launched session's first connect, which signs in by its grant). The mark
  // follows from the sync the connect's own view refresh runs.
  try {
    await underTitleLock($, () => setAppTitle($, `${CONNECTED_TITLE_MARK}${exact}`))
  } catch (err) {
    // a StartupFailure was told with the red band (the start-up record); a second toast for it would name the same failure
    if (!(err instanceof StartupFailure)) $.ui.toast(`Setting the thread title failed: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
    return notRenamed(exact, errMessage(err))
  }
  let why: string | null = null
  let missed: unknown[] = []
  try {
    // an `$.mcp.call` answer is the tool's result (content blocks), read as the tool's own envelope
    const result = await $.mcp.call(SERVER, 'session_connect', { ...(typeof target === 'string' && target !== '' ? { target } : {}), title: exact })
    const again = textOutcome(mcpText(result), result.isError === true)
    if (again.ok) {
      const whole = await wholeAnswer($, again, false)
      const events = whole.body?.missedEvents?.events
      if (!whole.ok) why = errMessage(whole.body?.error ?? whole.status)
      else if (Array.isArray(events)) missed = events
      else why = 'its answer carried no list of the events it took'
    } else {
      why = errMessage(again.body?.error ?? again.status)
    }
  } catch (err) {
    why = errMessage(err)
  }
  if (why !== null) $.ui.toast(`Telling 50 Arms the thread title failed: ${why}`.slice(0, TOAST_ERROR_MAX))
  return why === null ? { title: exact, missed, failed: null } : { title: exact, missed, failed: 'connect', why }
}

// what the model is told of the thread's name: that the plugin set it, or the one step left to the model because the plugin's own failed
function namedLine(named: Named): string {
  if (named.failed === null) return `The plugin set this thread's title to "${named.title}" and connected again with it; do not rename the thread.`
  if (named.failed === 'rename')
    return `The plugin could not set this thread's title (${named.why}). Rename this thread to exactly "${named.title}" with the set_session_title tool, then call session_connect again for what you hold with that title, so 50 Arms records it.`
  return `The plugin set this thread's title to "${named.title}" but its second connect with that title failed (${named.why}); do not rename the thread, and connect again yourself with the title "${named.title}" so 50 Arms records it. 50 Arms may already have marked events held for this session as received that you never saw: after you connect again, read this card's or plan's recent events.`
}

// the line above, and the events the plugin's second connect took, which are handed on
const withNamedNote = (ran: any, named: Named) => ({
  ...ran,
  context: [
    ...(ran.context ?? []),
    namedLine(named),
    ...(named.missed.length > 0 ? [`The plugin's second connect took these events held for this session before you saw them: ${JSON.stringify(named.missed)}`] : []),
  ],
})

// The model's own rename of the desktop thread runs under the same lock as the plugin's title writers, so a title-mark sync's read and write
// never straddle it, and the plugin remembers the title the model set. The sync that follows puts the state mark back. The plugin's own calls to the
// tool pass straight through: they already hold the lock.
async function onModelSetTitle($: any, e: any, next: any) {
  // another session's rename (the desktop tool takes any session) is no write of this session's title: it neither takes the lock nor is remembered
  if ((renameScope(next.origin, e, [await hostSessionId($)])) !== 'own') return next(e)
  const ran = await underTitleLock($, async () => {
    const done = await next(e)
    if (done.isError !== true && done.deny === undefined && typeof e.title === 'string') await rememberTitle($, e.title.trim())
    return done
  })
  requestTitleSync($)
  return ran
}

// the desktop app's session server (its `get_session` / `set_session_title` tools)
const DESKTOP_SESSION_SERVER = 'ccd_session_mgmt'

// ---- The update of an outdated session onto a new version, in place (update/session-update.ts holds the rules and the reasoning; every `$` call is here) ----
// The session's own row read saying the "Upgrade required" toast lists it starts it (a refusal below an endpoint's floor asks for that row read), once per release, on a
// desktop session: the newest plugin and platform MCP are installed in the background and, once the session runs that plugin, `waiting` is reported, which makes 50 Arms tell the agent. The session goes on working
// and nobody is asked anything. At the main agent's next compaction (its ready's, Claude Code's own or the person's), or the clear the agent or the ready list chose, `updateBeforeAct` replaces the
// session's server first (step `server`), and the compaction or clear then runs (step `compact`, then `done`). Whatever goes wrong, the compaction or clear runs.
// The run is the `sessionUpdate` atom ($.state); a reload of the module finds it and fails or goes on from it (resumeUpdate).
const UPDATE_TASK = '50 Arms update'
// this module instance works on the run under way (it started a step, or took it up after a reload): a session start inside the same instance (a /clear's) leaves it alone
let updateDriven = false
// what a step's compaction or clear is: one the plugin starts (`compact`, `clear`), or one it holds (`hooked`, compactMain)
type ActHow = NonNullable<UpdateRun['how']>
// an update run exists in this session (noteOutdated started one, or a load found one): until then a ready's compaction or clear starts at once, with no read of the run before it
let updateKnown = false
// main-loop turns ended, counted for untilLoadMissed
let mainTurnEnds = 0
// a row read a refusal asked for is under way: another refusal asks for none
let rowReadAsked = false
// the longest wait before an owed report is sent again
const OWED_REPORT_WAIT_MAX_MS = 15 * 60_000
const UPDATE_ERROR_MARKER = '[50 ARMS] Update error:'
const UPDATE_NOT_APPLIED_MARKER = '[50 ARMS] Update not applied yet:'
// what tries the update again: at `waiting` the session makes no try of its own (retryDue), so only the next compaction does
const UPDATE_TRIED_BY_SESSION = 'The session tries again by itself.'
const UPDATE_TRIED_AT_COMPACTION = 'Its next compaction tries the update again.'
// what a person does about a server no try of the session could bring to answer
const SILENT_SERVER_FIX = 'reconnect the 50 Arms server in /mcp, or restart the session'
// the event stream refused the session's server as outdated and the versions the session must run are not known yet
const STOP_UNREAD = "the event stream needs a newer 50 Arms server than this session's, and the session's required versions could not be read yet"

// What a dashboard answer the session got says about its versions (the plugin's own call or the model's; `outdatedSignalOf`). Its own row read naming a
// release starts the update. A refusal below one endpoint's floor names only that endpoint's floor, so it asks for the row read, which names the floors the
// session must reach: the one key a release starts a run under, whichever trigger saw it first.
async function noteOutdated($: any, signal: OutdatedSignal | null): Promise<void> {
  if (signal === null) return
  const desktop = await read($, desktopHosted)
  if (signal.kind === 'refused') {
    if (desktop) askRowRead($)
    return
  }
  if (signal.kind === 'current') return endCurrentUpdate($)
  const release = signal.release
  let started = false
  await update($, sessionUpdate, cur => {
    started = startsUpdate(cur, release, desktop)
    return started ? newRun(release, cur) : cur
  })
  if (!started) return
  updateDriven = true
  updateKnown = true
  detach($, UPDATE_TASK, guardUpdate($, release.key, installUpdate($, release.key)))
}

// The session's own row, read for its update. The read has a time limit, so a server that never answers holds up no step.
function readOwnRow($: any): Promise<Api> {
  return withinDeadline($, STEP_READ_TIMEOUT_MS, api($, 'GET', SESSION_SELF_PATH), (): Api => ({ ok: false, status: 0, body: { error: `no answer within ${STEP_READ_TIMEOUT_MS / 1000} s` }, sentence: true }))
}

// One row read for a refusal: its answer goes through api(), whose check starts the run when the row names a release.
function askRowRead($: any): void {
  if (rowReadAsked) return
  rowReadAsked = true
  detach($, UPDATE_TASK, readOwnRow($).finally(() => void (rowReadAsked = false)))
}

// Every update task ends its step as failed on a throw, so a fault never leaves the run busy for ever (which would hold every later release).
async function guardUpdate($: any, release: string, task: Promise<void>): Promise<void> {
  try {
    await task
  } catch (err) {
    await failStep($, release, { report: 'unknown', reason: errMessage(err) })
  }
}

// Every step's write lands only on the run of the release the step belongs to (one owner per step): a step whose run another release replaced writes nothing and reports nothing.
async function updateOwned($: any, release: string, change: (cur: UpdateRun) => UpdateRun): Promise<UpdateRun | null> {
  let applied: UpdateRun | null = null
  await update($, sessionUpdate, cur => {
    if (cur === null || cur.release !== release) return cur
    applied = change(cur)
    return applied
  })
  return applied as UpdateRun | null
}

// The reports go out one after another, in the order their steps were taken: two tasks taking consecutive steps never race their reports, which the route would refuse out of
// order. Each has a time limit: a report that gets no answer holds up nothing.
let updateReports: Promise<void> = Promise.resolve()

// the last report the dashboard did not take, as told: the session tries again by itself, and the same fault again is not told again
let reportFaultTold: string | null = null

// One step, or its failure, reported to the dashboard's progress route (the "Upgrade required" toast shows it). A step the session's row already holds is taken as reported;
// any other refusal is told in a toast and the update carries on: the report shows the operator where it stands. The two the session depends on are owed until they are taken (reportOwed).
function reportProgress($: any, step: UpdateStep, failed: UpdateFailureReport | null = null, installed: UpdateRun['installed'] = null): Promise<ProgressOutcome['kind']> {
  const sent = updateReports.then(async () => {
    const answer = await withinDeadline($, REPORT_TIMEOUT_MS, api($, 'POST', PROGRESS_PATH, { body: progressBody(step, failed, installed) }), (): Api => ({ ok: false, status: 0, body: { error: 'the dashboard did not answer the progress report in time' }, sentence: true }))
    const { kind } = progressOutcomeOf(step, failed, answer.ok, answer.status, answer.body)
    const fault = kind === 'refused' ? `50 Arms could not report the update step "${step}" to the dashboard: ${refusalText(answer)}`.slice(0, FAILURE_TOAST_MAX) : null
    if (fault !== null && fault !== reportFaultTold) $.ui.toast(fault)
    reportFaultTold = fault
    return kind
  })
  updateReports = sent.then(() => {}, () => {})
  return sent
}

// Two reports are owed, not only sent: `waiting` makes 50 Arms order the compaction, and the failure of a step with no try left is the error itself. A dashboard that does not take one, as
// while a release deploys it or the session's team agent has lapsed, would leave the session with neither, so it stays owed on the run (`at`: UpdateRun.unreported) until it is taken. When the
// `update` report before a `waiting` was lost, that one is sent again first. True when nothing is owed any more, also because the run stands elsewhere now.
async function reportOwed($: any, release: string, at: number): Promise<boolean> {
  const run: UpdateRun | null = await update($, sessionUpdate, cur => cur)
  const owed = run === null || run.release !== release || run.unreported !== at ? null : owedReport(run)
  if (owed === null) return true
  let kind = await reportProgress($, owed.step, owed.failed, owed.installed)
  if (kind === 'update_missing') {
    await reportProgress($, 'update')
    kind = await reportProgress($, owed.step, owed.failed, owed.installed)
  }
  if (kind !== 'recorded' && kind !== 'already') return false
  await updateOwned($, release, cur => (cur.unreported === at ? { ...cur, unreported: null } : cur))
  return true
}

// Sends an owed report until it is taken, each wait longer than the one before. `failed`: how often it was sent in vain already.
async function untilReported($: any, release: string, at: number, failed: number): Promise<void> {
  for (; ; failed++) {
    if (failed > 0) await $.clock.sleep(Math.min(serverWaitMs(failed), OWED_REPORT_WAIT_MAX_MS))
    if (await reportOwed($, release, at)) return
  }
}

// The session's own row says it runs the versions it must (any row read, the plugin's or the model's): an update that holds a failure, or still waits for a compaction, is over, with the
// reports that clear the failure on the dashboard (currentEnd). The run is dropped, not kept as done: a row that lists the session behind later starts an update again, at the same floors
// too. A run a step is working on is left to that step, which judges its own end. A relay that stopped for the outdated server starts again on the one that runs now.
// An owed reason is dropped by every such read, with or without a run: it outlives the process, and a new one can start on the new server.
async function endCurrentUpdate($: any): Promise<void> {
  await dropOwedReason($)
  let reports: UpdateStep[] | null = null
  await update($, sessionUpdate, cur => {
    reports = currentEnd(cur)
    return reports === null ? cur : null
  })
  const ended = reports as UpdateStep[] | null
  if (ended === null) return
  for (const step of ended) await reportProgress($, step)
  if ((await update($, outdatedStop, cur => cur)) !== null) await resumeRelayAfterReplace($)
}

// The session's own row read for judging a failure: behind (true), running the versions it must (false), or no verdict (null: the read failed or got no answer in time, or the row said neither). A throw is
// told, and is no verdict: the step being judged must still end, or the run would stay busy and hold every later release.
async function rowBehind($: any): Promise<boolean | null> {
  try {
    const row = await readOwnRow($)
    return row.ok ? behindOf(row.body) : null
  } catch (err) {
    $.ui.toast(`50 Arms could not read this session's row to judge a failed update step: ${errMessage(err)}`.slice(0, FAILURE_TOAST_MAX))
    return null
  }
}

// The run's current step failed with `failure`, judged from the session's state now (failureOutcome): only a behind session no automatic step can move on
// (`stuck`) stays reported failed; one that runs the versions it must ends `done`; a behind one at `server` or `compact` reports the failed step and then goes back to `waiting`
// through the install, so the next compaction tries again; a failed install, and a step whose failure a silent server left unjudged, waits for the session's own next try
// (retryStepAt) until none is left, which is an error too. A failed server step or compaction, and a compaction that tried nothing, owe the agent the reason (oweReason).
// `lands`: the judgement is written only on a run it holds for, so of two that judge the same step (a reload, a ready beside the session's own try) one writes and reports.
// `rejudged`: `failure` was judged and told before, so it is not owed to the agent again.
async function failStep($: any, release: string, failure: StepFailure, stuck = false, lands: (cur: UpdateRun) => boolean = () => true, rejudged = false): Promise<void> {
  const behind = await rowBehind($)
  let step: UpdateStep | null = null
  let outcome: ReturnType<typeof failureOutcome> | null = null
  let due: number | null = null
  // a compaction or clear is still to come after this server step, and would summarise away what is told now
  let actFollows = false
  const now = await $.clock.now()
  await updateOwned($, release, cur => {
    step = null
    outcome = null
    due = null
    actFollows = false
    if (cur.step === 'done' || !lands(cur)) return cur
    step = cur.step
    actFollows = cur.step === 'server' && cur.how !== null
    const retry = cur.step === 'waiting' ? cur.retry : afterFailure(cur, now, stuck)
    const judged = failureOutcome(cur.step, behind, stuck, (retry?.at ?? null) !== null)
    outcome = judged
    if (judged.kind === 'current') return { ...cur, step: 'done', failed: null, busy: false }
    // the install runs again, busy from this very write, so no ready or row read takes the run in between
    if (judged.kind === 'retry') return { ...cur, step: 'update', failed: null, installed: null, busy: true, retry: null }
    const kept = { ...cur, failed: failure, busy: false, retry, unreported: judged.kind === 'error' ? now : cur.step === 'waiting' ? cur.unreported : null }
    due = retryDue(kept)
    return kept
  })
  const at = step as UpdateStep | null
  const judged = outcome as ReturnType<typeof failureOutcome> | null
  if (at === null || judged === null) return
  if (judged.kind === 'current') {
    await dropOwedReason($)
    for (const s of judged.report) await reportProgress($, s)
    return
  }
  // owed before the report, so a reload in between loses neither
  if (!rejudged && at !== 'update' && judged.kind !== 'error') await oweReason($, `${UPDATE_NOT_APPLIED_MARKER} ${failure.reason}. ${at === 'waiting' ? UPDATE_TRIED_AT_COMPACTION : UPDATE_TRIED_BY_SESSION}`)
  if (judged.kind === 'retry') {
    updateDriven = true
    // the reports go out in the order they are made: the failed step is queued before the install's `update`
    const reported = reportProgress($, at, failure.report)
    detach($, UPDATE_TASK, guardUpdate($, release, installUpdate($, release)))
    await reported
    return
  }
  const next = due as number | null
  if (next !== null) detach($, UPDATE_TASK, retryStepAt($, release, next))
  if (judged.kind !== 'error') return
  await dropOwedReason($)
  await tellUpdateError($, failure.reason, behind === null, actFollows)
  if (!(await reportOwed($, release, now))) detach($, UPDATE_TASK, untilReported($, release, now, 1))
  if (at === 'update') await tellHeldStop($)
}

// The update cannot go on. The dashboard and its "Upgrade required" toast show only the kind of failure (its code), so the agent is told here what went wrong. When the session's own row
// could not be read (`unreachable`), they can show nothing at all: then the person is told too (a toast). Before a compaction or clear (`actFollows`) the agent's words are owed
// instead, since it would summarise them away; a session with no desktop session id has no place to keep them, and is told at once.
async function tellUpdateError($: any, reason: string, unreachable: boolean, actFollows: boolean): Promise<void> {
  const line = unreachable
    ? `${UPDATE_ERROR_MARKER} this session's update could not be finished, and 50 Arms does not answer through its server: ${reason}. No try of the session is left. Fix: ${await fixNow($, SILENT_SERVER_FIX)}.`
    : `${UPDATE_ERROR_MARKER} this session's update could not be finished: ${reason}. No try of the session is left, and its next compaction tries the update again. 50 Arms got only a code of this failure, so tell your person what it says.`
  if (unreachable) $.ui.toast(line.slice(0, FAILURE_TOAST_MAX))
  if (!actFollows || !(await oweReason($, line))) await tellModel($, line)
}

// ---- why the update still waits, owed to the agent: kept in $.store (OwedReason) and told once, by the next prompt that enters (onPromptStamp) or the main conversation's next tool result (onToolStamp) ----
// Both, because Claude Code does not run the plugin's prompt hook on a prompt the plugin submits itself, and that is what wakes an idle agent after a compaction: its first tool result tells it.

// a hook is telling the reason: another that lands meanwhile, as parallel tool results do, tells none
let isReasonBeingTold = false
// how many reasons this module instance wrote, and that count when the store was last found to hold none: while they are equal nothing is owed, and a tool result reads no store
let reasonWrites = 0
let noReasonAt = -1

// The newest reason replaces an older one. False when it could not be kept. Never throws: a fault here must not leave the update's step unfinished. A store fault of these three is
// toasted: nothing else on screen shows that the agent will not hear why, or may hear an outdated reason.
async function oweReason($: any, text: string): Promise<boolean> {
  try {
    const host = await hostSessionId($)
    if (host === null) return false
    const until = (await $.clock.now()) + UPDATE_ORDER_PAUSE_MS
    await storeOp($, { op: 'set', key: owedReasonKey(host), value: { text, until } })
    // after the write: a read that began before it and found nothing says nothing of it
    reasonWrites++
    return true
  } catch (err) {
    $.ui.toast(`50 Arms could not keep why the update waits: ${errMessage(err)}`.slice(0, FAILURE_TOAST_MAX))
    return false
  }
}

// A reason whose update has since been applied, or has ended in an error told on its own, is dropped untold.
async function dropOwedReason($: any): Promise<void> {
  try {
    const host = await hostSessionId($)
    if (host === null) return
    const key = owedReasonKey(host)
    if (owedReasonOf(await storeOp($, { op: 'get', key })) !== null) await storeOp($, { op: 'delete', key })
  } catch (err) {
    $.ui.toast(`50 Arms could not drop an outdated reason of the update: ${errMessage(err)}`.slice(0, FAILURE_TOAST_MAX))
  }
}

// The reason a prompt or tool result can carry now, claimed for the caller, who gives the claim back (`isReasonBeingTold`) once it was told or was not. Null, and nothing claimed, when there is none.
async function claimOwedReason($: any): Promise<OwedReason | null> {
  if (isReasonBeingTold || noReasonAt === reasonWrites) return null
  isReasonBeingTold = true
  let found: OwedReason | null = null
  try {
    found = await owedReasonNow($)
  } finally {
    if (found === null) isReasonBeingTold = false
  }
  return found
}

// The reason for the tool result about to go to the model, no longer owed then.
async function takeOwedReason($: any): Promise<string | null> {
  const reason = await claimOwedReason($)
  if (reason === null) return null
  try {
    await reasonTold($, reason)
  } finally {
    isReasonBeingTold = false
  }
  return reason.text
}

// Null when none is owed, and while a compaction or clear is under way or owed, which would summarise it away: the next prompt or tool result is asked again.
async function owedReasonNow($: any): Promise<OwedReason | null> {
  if (!(await read($, desktopHosted)) || clearInProgress || (await mainIsCompacting($))) return null
  if ((await update($, claimedRelease, cur => cur))?.started === false) return null
  const run: UpdateRun | null = await update($, sessionUpdate, cur => cur)
  if (run !== null && run.step === 'compact' && run.busy) return null
  try {
    const host = await hostSessionId($)
    if (host === null) return null
    const writes = reasonWrites
    const reason = owedReasonOf(await storeOp($, { op: 'get', key: owedReasonKey(host) }))
    if (reason !== null && reason.until > (await $.clock.now())) return reason
    if (reason !== null) await dropOwedReason($)
    noReasonAt = writes
  } catch (err) {
    $.ui.toast(`50 Arms could not read why the update waits: ${errMessage(err)}`.slice(0, FAILURE_TOAST_MAX))
  }
  return null
}

// The reason `told` reached the conversation: the record is deleted, unless a newer reason has replaced it.
async function reasonTold($: any, told: OwedReason): Promise<void> {
  try {
    const host = await hostSessionId($)
    if (host === null) return
    const now = owedReasonOf(await storeOp($, { op: 'get', key: owedReasonKey(host) }))
    if (now !== null && now.text === told.text && now.until === told.until) await dropOwedReason($)
  } catch (err) {
    $.ui.toast(`50 Arms could not note that the agent was told why the update waits: ${errMessage(err)}`.slice(0, FAILURE_TOAST_MAX))
  }
}

// The run moves on to `step` (not failed), reported.
async function takeStep($: any, release: string, step: UpdateStep): Promise<boolean> {
  if ((await updateOwned($, release, cur => ({ ...cur, step, failed: null }))) === null) return false
  await reportProgress($, step)
  return true
}

// The Node a machine names for the plugin (context/node.ts), null where it names none; `isMissing`: there is no file at that path.
async function namedNode($: any): Promise<{ path: string; isMissing: boolean } | null> {
  const path = await $.env.get('FIFTY_ARMS_NODE')
  if (typeof path !== 'string') return null
  return { path, isMissing: path === '' || !(await $.fs.exists(path)) }
}

// The program every script of the plugin is started with. Throws the line naming the variable and the path when the named Node is missing, and never falls back to another.
async function nodeProgram($: any): Promise<string> {
  const named = await namedNode($)
  if (named === null) return ENVIRONMENT_NODE
  if (named.isMissing) throw new Error(missingNodeLine(named.path))
  return named.path
}

// At every session start: a named Node that is missing is told to the person and the agent, because the platform server cannot start then and no other text says why.
async function tellMissingNode($: any): Promise<void> {
  const named = await namedNode($)
  if (named === null || !named.isMissing) return
  const line = missingNodeLine(named.path)
  $.ui.toast(line)
  await tellModel($, line)
}

// One of the plugin's scripts (`node <script> <args>`), its last printed line read as its outcome.
async function runUpdateScript($: any, args: string[], env: unknown, timeoutMs: number, what: string): Promise<ScriptOutcome> {
  try {
    const r = await $.process.run([await nodeProgram($), ...args], { env, timeoutMs })
    return scriptOutcomeOf(what, r.exitCode, r.stdout)
  } catch (err) {
    return { ok: false, reason: `${what} could not run: ${errMessage(err)}` }
  }
}

// Whether the session's update in place is still to be applied (`updateUnderWay`), asked inside an `update`: a `read` answers what stood as the hook began, and an update another hook started since must be seen.
// One that waits while the session's tool list is already that of a server at the version to reach has nothing left to apply: its server was started again some other way. The list is the
// host's own, so this asks nothing of a server that may be the very thing at fault.
async function isUpdating($: any): Promise<boolean> {
  const run: UpdateRun | null = await update($, sessionUpdate, cur => cur)
  if (run === null || !updateWaits(run) || run.minimum === null) return updateUnderWay(run)
  return !toolListCheck(await listedTools($), run.minimum).ok
}

// The same, with the session's own row read first when an update waits: a row that says the session runs the versions it must ends the update (endCurrentUpdate).
async function updateIsComing($: any): Promise<boolean> {
  if (updateWaits(await update($, sessionUpdate, cur => cur))) await rowBehind($)
  return isUpdating($)
}

// The session's tool list, or null when it could not be read in time.
async function listedTools($: any): Promise<unknown> {
  try {
    return await withinDeadline<unknown>($, STEP_READ_TIMEOUT_MS, $.tool.list(), () => null)
  } catch {
    return null
  }
}

// The fix a message names now: `fix`, or the update in place while one is under way
const fixNow = async ($: any, fix: string): Promise<string> => fixFor(await updateIsComing($), fix)

// Step `update`: the newest plugin and platform MCP are installed (scripts/update-for-restart.mjs, detached from whatever found the release). A failure is the step's: the session
// tries it again by itself, and a ready does so at once. What was installed is kept on the run: a reload that finds it goes on from there (resumeUpdate).
async function installUpdate($: any, release: string): Promise<void> {
  await reportProgress($, 'update')
  const outcome = await runInstall($)
  if (!outcome.ok) return failStep($, release, { report: withExitStatus('install_failed', outcome.exitStatus), reason: outcome.reason }, outcome.final)
  // a server older than the one the session must run is never reported `waiting`: 50 Arms would order a compaction that cannot apply it, and no other one for hours
  const run = await updateOwned($, release, cur => cur)
  if (run === null) return
  const unusable = installedServerFailure(outcome.installed, run.minimum)
  if (unusable !== null) return failStep($, release, unusable)
  if ((await updateOwned($, release, cur => ({ ...cur, installed: outcome.installed }))) === null) return
  await finishInstall($, release)
}

// The end of step `update`: once this session runs the installed plugin, `waiting` is reported, which is what makes 50 Arms order the agent to compact. A compaction before that could
// not do the update (the new server starts from the plugin folder this module was loaded from), so the session would compact for nothing, again and again. The load ends this module,
// and the one it starts goes on here. A session the app never loads the plugin into is reported failed, since no step of its own can move it on.
async function finishInstall($: any, release: string): Promise<void> {
  const loaded = await untilLoaded($, release)
  if (!loaded.ok) return failStep($, release, { report: 'plugin_not_loaded', reason: loaded.reason }, true)
  // whatever the agent was told before, of an earlier install or of one that failed, is not the notice of this one. Before the write that makes a notice due: after it, the idle check may
  // have told this one already, and it would be told twice
  await owesNoticeAgain($)
  const at = await $.clock.now()
  if ((await updateOwned($, release, cur => ({ ...cur, step: 'waiting', failed: null, busy: false, retry: null, unreported: at }))) === null) return
  const taken = await reportOwed($, release, at)
  await noteUpdateReady($)
  await watchOwedNotice($)
  if (!taken) await untilReported($, release, at, 1)
}

// Whether this session runs the installed plugin now (`pending`: not yet), asked for its project folder, which decides the install Claude Code loads: its shell can stand anywhere. A check that failed for a reason that may pass is made again (LOAD_CHECKS_MAX).
async function pluginLoaded($: any): Promise<ScriptOutcome> {
  const root = String($.plugin.root)
  for (let checks = 1; ; checks++) {
    const loaded = await runUpdateScript($, [`${root}/scripts/check-reload.mjs`, root, await $.session.root()], await $.process.hookEnv(), RELOAD_CHECK_TIMEOUT_MS, 'the reload check')
    if (loaded.ok || loaded.pending !== undefined || loaded.final || checks >= LOAD_CHECKS_MAX) return loaded
    await $.clock.sleep(LOAD_TICK_MS)
  }
}

// Waits until this session runs the installed plugin, the app asked again each time its reload was missed, up to LOAD_ASKS_MAX times: it sends the reload once for an install, so a
// session that missed it would never get it. A version installed meanwhile has a reload of its own, so its wait and its asks start over. A check or an ask that fails ends nothing unless no later one can end otherwise (`final`): a check that says nothing counts as
// "not loaded", and a failed ask as one of the tries. Not ok when the plugin cannot be loaded, with why.
async function untilLoaded($: any, release: string): Promise<ScriptOutcome> {
  let missed: string | null = null
  // why the last ask failed, when it did
  let askFault = ''
  for (;;) {
    const loaded = await pluginLoaded($)
    if (loaded.ok || loaded.final) return loaded
    const run = await updateOwned($, release, cur => cur)
    if (run === null) return { ok: false, reason: 'another release took the update over' }
    // a check that failed names no version: the tries go on for the one they were made for, else for the one the install got
    const version = loaded.pending ?? run.load?.version ?? run.installed?.plugin ?? ''
    const load = loadAsksFor(run, version)
    if (missed !== version) {
      await untilLoadMissed($, loadWaitEnds(load))
      missed = version
      continue
    }
    const asks = load?.asks ?? 0
    if (asks >= LOAD_ASKS_MAX) {
      const what = loaded.pending === undefined ? 'It cannot be told whether the Claude app loaded the installed plugin' : 'The Claude app did not load the installed plugin'
      return { ok: false, reason: `${what}, asked ${asks} more times: ${loaded.reason}${askFault}` }
    }
    const askedAt = await $.clock.now()
    if ((await updateOwned($, release, cur => ({ ...cur, load: { version, asks: asks + 1, askedAt } }))) === null) continue
    const root = String($.plugin.root)
    const asked = await runUpdateScript($, [`${root}/scripts/ask-reload.mjs`, root], await $.process.hookEnv(), RELOAD_CHECK_TIMEOUT_MS, 'the ask for a reload')
    if (!asked.ok && asked.final) return asked
    askFault = asked.ok ? '' : `; the last ask failed: ${asked.reason}`
    missed = null
  }
}

// Returns once the app's reload is missed (loadMissed) and the clock has reached `until` (epoch ms). A reload that comes ends this module, and with it this wait. The turn is asked
// inside an `update`: it is written by other hooks, which a `read` of this one never sees.
async function untilLoadMissed($: any, until: number): Promise<void> {
  await $.clock.sleep(LOAD_SETTLE_MS)
  const endsBefore = mainTurnEnds
  let idleMs = 0
  while (!loadMissed(idleMs, mainTurnEnds - endsBefore) || (await $.clock.now()) < until) {
    await $.clock.sleep(LOAD_TICK_MS)
    const now: TurnState = await update($, turn, cur => cur)
    if (!now.isRunning) idleMs += LOAD_TICK_MS
  }
}

async function runInstall($: any): Promise<ReturnType<typeof installOutcomeOf>> {
  try {
    const env = await $.process.hookEnv()
    const r = await $.process.run([await nodeProgram($), `${$.plugin.root}/scripts/update-for-restart.mjs`, await $.session.root()], { env, timeoutMs: UPDATE_TIMEOUT_MS })
    return installOutcomeOf(r.exitCode, r.stdout)
  } catch (err) {
    return { ok: false, reason: `the update step could not run: ${errMessage(err)}` }
  }
}

// The event stream refused the session's platform MCP server for being below its floor: the relay stops, and that server cannot hear the dashboard's request to compact for the
// update, so the plugin tells the agent the update is ready itself (noteUpdateReady). The stop is kept for that, whatever the update's state is now (an install that finishes later
// tells it then). 'updates' when the stop is handled here: the update is installing or waiting, so the server's own words ("restart this session, or reconnect in /mcp") are held back
// (the one way to update a running session is in place, so no text may send the agent to do that by hand); 'other' leaves the stop's own handling, which tells them. A session under no
// compaction handshake is told too: its agent's ready is answered with a release like any other's (noteReadyAnswer).
// The stop can be the first the session hears of a new version, and an idle session may hear of nothing else: its own row is read at once, which starts the update. 'unread' when that read gave
// no verdict, or a step of an earlier update still works: the relay asks again on its backoff, so the next try waits for no event.
async function stoppedForUpdate($: any, run: RelayRun, got: { detail: string; fix: string }): Promise<'updates' | 'unread' | 'other'> {
  // the relay stopped again (a connect or a load started it again) is the same stop: a notice it already claimed is not claimed a second time, which would only enter beside the first
  await update($, outdatedStop, cur => (cur === null ? { detail: got.detail, fix: got.fix, told: false } : { ...cur, detail: got.detail, fix: got.fix }))
  if (!(await updateIsComing($))) {
    // no session but the desktop's is updated
    if (!(await read($, desktopHosted))) return 'other'
    const behind = await rowBehind($)
    const now: UpdateRun | null = await update($, sessionUpdate, cur => cur)
    if (!(await isUpdating($))) return behind === null || (behind && now?.busy === true) ? 'unread' : 'other'
  }
  if (!(await setRelay($, run, 'stopped', UPDATE_FIX))) return 'updates'
  relayHalted = { planId: run.planId }
  await noteUpdateReady($)
  return 'updates'
}

// Once the relay stopped for an outdated server and the update is installed and waiting, the agent is told, with the bundle's own text of the event, that the update is ready and the compaction
// for it is mandatory (UPDATE_READY_EVENT). Once at the stop, and again once at each main-loop turn the session begins (updateNoticeAtTurn), until a ready is accepted; none for a while after a compaction that left the update waiting (updateOrderDue). The claim is one
// step in this module's memory (noticeOnItsWay), held until Claude Code's prompt call is made; `told` is written then, as the relay counts an event: the call itself can settle as late as the end of a
// running turn, or never after a reload, while Claude Code keeps the prompt. A reload before the call finds the notice still owed. One that was not told, because the bundle could not be
// read or the call was refused, is owed again, and the next compaction sync (every turn end and idle check) tells it (the check runs while a notice is owed, owesNotice). No toast: the
// idle check runs every few seconds, so a toast per failed try would repeat for as long as the cause lasts.
let noticeOnItsWay = false
// how often in a row Claude Code refused the notice's prompt, and until when (epoch ms) it is not sent again: each wait is twice the one before
let noticeRefusals = 0
let noticeHeldUntil = 0
async function noteUpdateReady($: any): Promise<void> {
  if (!updateOrderDue(await read($, sessionUpdate), await $.clock.now()) || (await read($, heldRelease)) !== null) return
  const stop = await update($, outdatedStop, cur => cur)
  if (stop === null || stop.told || noticeOnItsWay || (await $.clock.now()) < noticeHeldUntil) return
  noticeOnItsWay = true
  detach($, 'Telling the session its update is ready', tellUpdateReady($).finally(() => void (noticeOnItsWay = false)))
}

async function tellUpdateReady($: any): Promise<void> {
  const outcome = await tellEvent($, UPDATE_READY_EVENT, null, await hookBudget($, null), { extra: UPDATE_READY_SLOTS, mechanisms: ['plugin.prompt'] })
  const texts = outcome.kind === 'texts' ? outcome.entries : []
  if (texts.length === 0) return owesNoticeAgain($)
  // into the running turn: the agent must not go on for the rest of a long one before it hears that it has to compact
  const calls = await Promise.all(texts.map(text => handToCourier(relayLine(text), { entersTurn: true })))
  await update($, outdatedStop, cur => (cur === null ? cur : { ...cur, told: true }))
  detach($, 'Telling the session its update is ready', Promise.all(calls.map(call => call.done)).then(ends => noteNoticeEnd($, ends.some(refused => refused !== null))))
}

// The notice's prompt entered the session, or was refused: a refused one is owed again, after a wait.
async function noteNoticeEnd($: any, refused: boolean): Promise<void> {
  noticeRefusals = refused ? noticeRefusals + 1 : 0
  noticeHeldUntil = refused ? (await $.clock.now()) + Math.min(serverWaitMs(noticeRefusals), OWED_REPORT_WAIT_MAX_MS) : 0
  if (refused) await owesNoticeAgain($)
}

// The notice told before no longer counts, so the next compaction sync tells it when an order is due (updateOrderDue).
async function owesNoticeAgain($: any): Promise<void> {
  await update($, outdatedStop, cur => (cur === null ? cur : { ...cur, told: false }))
  await watchOwedNotice($)
}

// Starts the idle check for a notice still owed: an idle session under no handshake has none running.
async function watchOwedNotice($: any): Promise<void> {
  if (owesNotice(await update($, sessionUpdate, cur => cur), await update($, outdatedStop, cur => cur))) syncCompactionTicker($, true)
}

// A main-loop turn begun by anything but the plugin's own prompt (a person, another session, a finished sub-agent or command) while the stopped stream cannot carry the dashboard's
// request: the notice is told once more. Its text says it comes again on every turn until the update is applied, and a ready refused because the dashboard had not asked yet (it had
// no compaction request open) must not use it up. The plugin's own prompt arms nothing, so the notice never starts a turn that tells it again.
async function updateNoticeAtTurn($: any): Promise<void> {
  if (!updateOrderDue(await read($, sessionUpdate), await $.clock.now()) || (await read($, heldRelease)) !== null) return
  await update($, outdatedStop, cur => (cur === null || !cur.told ? cur : { ...cur, told: false }))
  await noteUpdateReady($)
}

// An install that failed with no try left leaves a stop whose own words were held back for it: they are told now, since no update is coming to say anything else.
async function tellHeldStop($: any): Promise<void> {
  let stop: OutdatedStop | null = null
  await update($, outdatedStop, cur => {
    stop = cur !== null && !cur.told ? cur : null
    return stop === null ? cur : { ...cur!, told: true }
  })
  const held = stop as OutdatedStop | null
  if (held !== null) await tellModel($, stoppedLine(held.detail, held.fix))
}

// A failed install starts again: at a ready (whose compaction or clear runs alone), or as the try due at `due`, which a ready, another release or a later failure may have replaced.
async function retryInstall($: any, due: number | null = null): Promise<void> {
  let taken: string | null = null
  await update($, sessionUpdate, cur => {
    taken = null
    if (cur === null || cur.step !== 'update' || cur.failed === null || cur.busy || (due !== null && retryDue(cur) !== due)) return cur
    taken = cur.release
    return { ...cur, failed: null, installed: null, busy: true }
  })
  const release = taken as string | null
  if (release === null) return
  updateDriven = true
  detach($, UPDATE_TASK, guardUpdate($, release, installUpdate($, release)))
}

// Waits until the session's own next try of its failed step is due (epoch ms, by the wall clock: a computer's sleep counts; null: at once) and makes it. Nothing else would: 50 Arms orders the
// agent to compact only once an install succeeded, and a ready is a call through the session's own server, which a server that stays silent never carries. A session no longer behind tries
// nothing: the row read ends its update. A server that answers again lets the failure be judged after all; one that still answers nothing is replaced once more.
async function retryStepAt($: any, release: string, due: number | null): Promise<void> {
  while (due !== null && (await $.clock.now()) < due) await $.clock.sleep(INSTALL_TICK_MS)
  const behind = await rowBehind($)
  if (behind === false) return
  const isDue = (cur: UpdateRun): boolean => cur.failed !== null && !cur.busy && retryDue(cur) === due
  const run: UpdateRun | null = await update($, sessionUpdate, cur => cur)
  if (run === null || run.release !== release || !isDue(run)) return
  if (run.step === 'update') return retryInstall($, due)
  updateDriven = true
  if (run.step === 'server' && behind === null) return retryServer($, release)
  if (run.failed !== null) await failStep($, release, run.failed, false, isDue, true)
}

// The server step once more, with no ready and no compaction after it: the compaction of the ready that began it has run. Once it passes the session runs the new version and the update ends.
async function retryServer($: any, release: string): Promise<void> {
  if (!(await replaceServer($, release, null, null))) return
  await updateOwned($, release, cur => ({ ...cur, step: 'done', failed: null, busy: false }))
  await dropOwedReason($)
  for (const step of stepsToDone('server')) await reportProgress($, step)
}

// The update's step at a compaction or clear (item 101903): at one the plugin starts for a ready or the ready list (`startReadyCompaction`, `runReset`, through actWithUpdate), and
// at the main agent's compaction Claude Code or the person started (`hooked`, compactMain). What it does is readyAction's. True when the compaction or clear that follows reports `compact`
// and `done`: only after a server step that passed its checks, or a compaction tried again. After a failed or skipped update the compaction or clear runs alone and reports nothing.
async function updateBeforeAct($: any, release: string, how: ActHow): Promise<boolean> {
  // the row read goes through api(), whose check starts the install of a higher release once no step works (readyAction then finds it busy: not while installing)
  const row = await readOwnRow($)
  const run = await read($, sessionUpdate)
  // another release took the run over meanwhile: this ready's update is not its
  if (run === null || run.release !== release) return false
  const behind = row.ok ? behindOf(row.body) : null
  const action = readyAction(run, behind)
  // the update waits and this compaction tries no step of it, so no failed step is reported: the agent is still told why
  if (action === 'none' && run.step === 'waiting' && behind === null) {
    await oweReason($, `${UPDATE_NOT_APPLIED_MARKER} no step of it was tried at this compaction, because the session's own record at 50 Arms could not be read: ${row.ok ? 'it names no version' : refusalText(row)}. ${UPDATE_TRIED_AT_COMPACTION}`)
  }
  if (action === 'none') return false
  if (action === 'install') {
    await retryInstall($)
    return false
  }
  if (action === 'server' && !(await replaceServer($, release, row.body, how))) return false
  return takeCompactStep($, release, how, action === 'server' ? 'server' : 'failed_compact')
}

// The new server is the one that serves the event stream: a relay that stopped for the old one starts again as soon as the old one has ended (its stop is no longer true).
async function resumeRelayAfterReplace($: any): Promise<void> {
  await update($, outdatedStop, () => null)
  relayHalted = null
  // the new server sends every event past the stored cursor again, so a kept queue this plugin cannot read, which would stop the relay again, is dropped with the old server
  await update($, relayOutbox, cur => (isStalePending(cur) ? [] : cur))
  await syncRelay($)
}

// Step `server`: the new version is started once as a check, the session's own server alone is ended, and the new one is checked. False when it did not pass (the failure is the
// step's, judged by failStep). `how` is the compaction or clear that follows, null for the session's own try. Never throws.
async function replaceServer($: any, release: string, rowBody: any, how: ActHow | null): Promise<boolean> {
  let taken = false
  // kept on the run: a later try whose row cannot be read still knows the version to reach
  const named = releaseOfClientVersions(rowBody)?.mcp?.need ?? (typeof rowBody?.clientVersions?.mcp?.version === 'string' ? rowBody.clientVersions.mcp.version : null)
  const run = await updateOwned($, release, cur => {
    taken = !cur.busy
    return taken ? { ...cur, busy: true, before: holdOf(rowBody), how, minimum: named ?? cur.minimum } : cur
  })
  if (run === null || !taken) return false
  updateDriven = true
  // what a throw means: the old server stands, or once it was ended, the new one was not shown to run
  let thrown: UpdateFailureReport = 'server_not_replaced'
  try {
    const env = await $.process.hookEnv()
    const root = String($.plugin.root)
    if (!(await takeStep($, release, 'server'))) return false
    const minimum = run.minimum
    if (minimum === null) return await serverFailed($, release, { report: 'server_not_replaced', reason: 'the session row names no platform MCP version the new server must reach' })
    const started = await runUpdateScript($, [`${root}/scripts/check-server-start.mjs`, root, minimum], env, START_CHECK_TIMEOUT_MS, 'the start check')
    if (!started.ok) return await serverFailed($, release, started.version !== undefined ? versionNotPublished(started.version, minimum) : { report: withExitStatus('server_start_failed', started.exitStatus), reason: started.reason })
    // once more right before the end, so the start the end causes finds this module's root under the id current at that moment (item 101830)
    await writeRootFile($)
    const host = await hostSessionId($)
    const home = await homeDir($)
    const pointer = host === null || home === null ? null : pointerPath(home, host)
    const engine = enginePidOf(env)
    // none of the three changes while this process runs, so no later try can name the server either: the one failure that stops the update
    if (pointer === null || engine === null) return await serverFailed($, release, { report: 'server_not_replaced', reason: 'the session has no desktop session id, home folder or engine pid to name its own server by, so no update step can replace its server' }, true)
    const ended = await runUpdateScript($, [`${root}/scripts/end-own-server.mjs`, pointer, String(engine)], env, END_TIMEOUT_MS, 'the end of the server')
    if (!ended.ok) return await serverFailed($, release, { report: withExitStatus('server_not_replaced', ended.exitStatus), reason: ended.reason })
    thrown = 'server_not_current'
    // at once, before the checks: a new platform MCP server sends no heartbeat and opens no event stream until the relay's first wait, and the dashboard keeps the session's
    // team agent only while one of them (or the agent's own call) stamps it alive within a minute, so a relay started only after the checks lost the agent while they ran
    await resumeRelayAfterReplace($)
    const found = await checkNewServer($, (await read($, sessionUpdate))?.before ?? null, minimum)
    if (found !== null) return await serverFailed($, release, { report: 'server_not_current', reason: found })
    return true
  } catch (err) {
    return await serverFailed($, release, { report: thrown, reason: errMessage(err) })
  }
}

async function serverFailed($: any, release: string, failure: StepFailure, stuck = false): Promise<false> {
  await failStep($, release, failure, stuck)
  return false
}

// The checks after the end (item 101831), each tried until AFTER_END_WAIT_MS has passed: one own call gets an answer from the new server (Claude Code starts it by itself for the
// call), the session's row names the same agent and hold, and its tool list is the new server's, at `minimum` or newer (the version marker in `restart_notice`, the new server's own
// answer and the only proof that counts that the server switched; the row's versions lag it). Null when they pass, else what was found last.
async function checkNewServer($: any, before: UpdateHold | null, minimum: string): Promise<string | null> {
  const until = (await $.clock.now()) + AFTER_END_WAIT_MS
  let found = 'the new server answered nothing'
  for (;;) {
    const row = await readOwnRow($)
    if (!row.ok) found = `the session's own call after the end failed: ${refusalText(row)}`
    else {
      const checked = rowCheck(before, row.body)
      if (!checked.ok) found = checked.reason
      else {
        let tools: unknown = null
        try {
          tools = await withinDeadline<unknown>($, STEP_READ_TIMEOUT_MS, $.tool.list(), () => null)
          if (tools === null) found = `the session's tool list did not come within ${STEP_READ_TIMEOUT_MS / 1000} s`
        } catch (err) {
          found = `the session's tool list could not be read: ${errMessage(err)}`
        }
        if (tools !== null) {
          const listed = toolListCheck(tools, minimum)
          if (listed.ok) return null
          found = listed.reason
        }
      }
    }
    if ((await $.clock.now()) >= until) return found
    await $.clock.sleep(AFTER_END_POLL_MS)
  }
}

// Step `compact`: reported before the compaction or clear starts. A clear can end the session's process, which takes `$.state` with it, so what the step needs is kept in `$.store`
// under the desktop session's host id as the clear's own mark is; the new process's first start judges it (finishMarkedUpdate).
// `after`: what the step follows. A passed server step holds the run busy itself; a compaction tried again takes it only when no other task (the session's own try) works on it.
async function takeCompactStep($: any, release: string, how: ActHow, after: 'server' | 'failed_compact'): Promise<boolean> {
  const idBefore = String(await $.session.id())
  let taken = false
  await updateOwned($, release, cur => {
    taken = after === 'server' || (cur.step === 'compact' && !cur.busy)
    return taken ? { ...cur, step: 'compact', failed: null, busy: true, retry: null, idBefore, how, acted: how === 'hooked', compacted: null } : cur
  })
  if (!taken) return false
  updateDriven = true
  await reportProgress($, 'compact')
  const host = how === 'clear' ? await hostSessionId($) : null
  if (host !== null) {
    const now = await $.clock.now()
    await storeOp($, { op: 'set', key: updateMarkKey(host), value: { release, at: now, until: now + UPDATE_MARK_TTL_MS } })
    // the clear can end this process, whose successor may take a prompt before it reads the mark: an older reason must not reach it
    await dropOwedReason($)
  }
  return true
}

// The compaction or clear a ready starts, with the update before it. `act` is that compaction or clear: it answers which one it ran (a clear a turn made unsafe becomes a compaction),
// or null when it ran none, and throws when it failed. It ALWAYS runs: an update that fails, or one that is not due, never holds it back. When the update's server step passed (or a
// failed compaction is tried again), what came back is judged after it and reported (`done`, or the failure of step `compact`).
async function actWithUpdate($: any, how: 'compact' | 'clear', act: (hasRun: boolean) => Promise<'compact' | 'clear' | null>): Promise<void> {
  // no update in this session: the compaction or clear starts at once, as it did before updates existed
  if (!updateKnown) {
    await act(false)
    return
  }
  // `hasRun` (the act's argument) says this session has an update run, so time may have passed since the ready: the act judges again whether its clear is still safe
  const release = (await read($, sessionUpdate))?.release ?? null
  const follows = release !== null && (await updateFirst($, release, how))
  // a session id that cannot be read must not keep the compaction or clear from running, nor leave the step busy: the step fails with it, and finishCompact ends it
  let idBefore = ''
  let idFault: string | null = null
  try {
    idBefore = String(await $.session.id())
  } catch (err) {
    idFault = `the session id could not be read: ${errMessage(err)}`
  }
  let ran: 'compact' | 'clear' | null = null
  let thrown: unknown = null
  // a reload after this write finds the compaction or clear started and judges it by what comes back; one before it finds it owed and starts it
  if (follows && release !== null) await markActed($, release)
  try {
    ran = await act(true)
  } catch (err) {
    thrown = err
  }
  if (follows && release !== null) await finishCompact($, release, () => compactionFailure($, release, ran, idBefore, thrown === null ? idFault : errMessage(thrown)))
  if (thrown !== null) throw thrown
}

// The update's part before a compaction or clear. True when that compaction or clear then reports `compact` and `done`. Never throws.
async function updateFirst($: any, release: string, how: ActHow): Promise<boolean> {
  try {
    const at = await $.clock.now()
    // at `update` nothing installed can be applied yet, so this compaction or clear tries nothing
    await updateOwned($, release, cur => (cur.step === 'update' ? cur : { ...cur, tried: { installed: cur.installed, at } }))
    // the notice told before this compaction is not the one that is due when it leaves the update waiting (updateOrderDue)
    await owesNoticeAgain($)
    return await updateBeforeAct($, release, how)
  } catch (err) {
    await failStep($, release, { report: 'unknown', reason: errMessage(err) }).catch(() => {})
    return false
  }
}

// ---- the main agent's compaction that Claude Code or the person started ----

// the wait for the update's step inside the `session.compact` hook: short, since a helper process still running holds the next turn back
const UPDATE_WAIT_STEP_MS = 2_000

// A main agent's compaction that goes ahead applies the waiting update first and waits for it; it runs whatever came of the update. The plugin's own /compact tries nothing
// more: the ready that started it has tried. With no update to apply, the compaction starts at once.
async function compactMain($: any, e: any, next: any) {
  // first, so a ready that arrives meanwhile is spent with no second /compact (startReadyCompaction)
  await noteCompacting($, null)
  const compact = (): Promise<any> => settledCompaction($, null, next, e)
  if (e.trigger === 'manual' && (await takeOwnCompact($))) return compact()
  if (!updateKnown) return compact()
  const run = await read($, sessionUpdate)
  // `busy`: another task works on the update now
  if (run === null || run.step === 'done' || run.busy) return compact()
  // no await between the decision and the flag: no /clear starts beside this compaction
  const took = !clearInProgress
  clearInProgress = true
  let cameBack = () => {}
  const over = Promise.race([new Promise<void>(resolve => (cameBack = resolve)), stopOf(next.signal)])
  // detached: the step waits on the clock, longer than the hook's own time
  const applied = updateFirst($, run.release, 'hooked')
  detach($, UPDATE_TASK, judgeHooked($, run.release, applied, over, took))
  try {
    await waitForHook($, applied, UPDATE_WAIT_STEP_MS)
    const r = await compact()
    // a ready that arrived while this compaction was held is answered by it, also where no turn end or idle check looked meanwhile
    if (r?.skip === undefined) await spendAnsweredReady($)
    return r
  } finally {
    cameBack()
  }
}

// After a hooked compaction came back, or the engine gave its hook up (`over`): the guard is given back and step `compact` judged, so the run never stays busy.
async function judgeHooked($: any, release: string, applied: Promise<boolean>, over: Promise<unknown>, took: boolean): Promise<void> {
  const follows = await applied
  await over
  if (took) clearInProgress = false
  if (follows) await finishCompact($, release, () => actOutcome($, release, 'compact', null))
}

// The plugin's own /compact, marked so its `session.compact` event is known from a person's: the mark is used up by that one event (takeOwnCompact). $.state, so a reload
// keeps it with the queued command. The command ends once its compaction is over, or at once with no event when there is nothing to compact: no mark outlives it.
async function runOwnCompact($: any): Promise<void> {
  try {
    await Promise.all([update($, ownCompactQueued, () => true), $.command.run({ command: 'compact' })])
  } finally {
    await update($, ownCompactQueued, () => false)
  }
}

async function takeOwnCompact($: any): Promise<boolean> {
  let own = false
  await update($, ownCompactQueued, cur => {
    own = cur
    return false
  })
  return own
}

// The step's compaction or clear is about to start: what an earlier one came back with no longer counts.
async function markActed($: any, release: string): Promise<void> {
  await updateOwned($, release, cur => ({ ...cur, acted: true, compacted: null }))
}

// What the main agent's compaction came back with, kept on the run whose step `compact` started it. $.state, never the module: the desktop reloads the module into every open session
// whenever a new plugin version is installed, and a reload while the compaction runs must still find what it came back with, whichever instance's hook saw it.
async function noteStepCompaction($: any, compacted: { ok: boolean; reason: string | null }): Promise<void> {
  await update($, sessionUpdate, cur => (cur !== null && cur.step === 'compact' && cur.busy && cur.acted ? { ...cur, compacted } : cur))
}

// What came back from the act this instance ran, judged: a clear by the session's id changing (the clear has settled), a compaction by the result `session.compact` settled (a skip or an
// error is a failed step, never a done one).
async function compactionFailure($: any, release: string, ran: 'compact' | 'clear' | null, idBefore: string, actError: string | null): Promise<string | null> {
  if (actError !== null) return `the ${ran ?? 'compaction'} failed: ${actError}`
  if (ran === null) return 'the compaction or clear did not run: the session had work again'
  if (ran === 'clear') return String(await $.session.id()) !== idBefore ? null : 'the clear did not change the session id'
  return actOutcome($, release, 'compact', null)
}

// What the step's compaction or clear came back with, waited for up to COMPACT_RESULT_WAIT_MS: a compaction by the result kept on the run (noteStepCompaction), a clear by the
// session's id moving off `idBefore` (a clear the session was not idle for runs as a compaction, so that result counts too). The run is asked inside an `update`: the result is
// written by another hook, which a `read` of this one never sees.
async function actOutcome($: any, release: string, how: 'compact' | 'clear', idBefore: string | null): Promise<string | null> {
  const until = (await $.clock.now()) + COMPACT_RESULT_WAIT_MS
  for (;;) {
    if (how === 'clear' && idBefore !== null && String(await $.session.id()) !== idBefore) return null
    const run: UpdateRun | null = await update($, sessionUpdate, cur => cur)
    const result = run !== null && run.release === release ? run.compacted : null
    if (result !== null) return result.ok ? null : (result.reason ?? 'the compaction was skipped')
    if ((await $.clock.now()) >= until) return how === 'clear' ? 'the clear did not change the session id' : 'the compaction came back with no result'
    await $.clock.sleep(COMPACT_RESULT_POLL_MS)
  }
}

// The end of step `compact`, `done` or judged as a failure (failStep), written and reported only by the one that takes the step's busy flag: the instance that started the act and the
// one a reload loaded may both judge it, and the step is reported once.
async function endCompactStep($: any, release: string, failure: string | null): Promise<void> {
  if (failure !== null) return failStep($, release, { report: 'compaction_failed', reason: failure }, false, cur => cur.step === 'compact' && cur.busy)
  let owned = false
  await updateOwned($, release, cur => {
    owned = cur.step === 'compact' && cur.busy
    return owned ? { ...cur, step: 'done', failed: null, busy: false } : cur
  })
  if (!owned) return
  await dropOwedReason($)
  await reportProgress($, 'done')
}

async function finishCompact($: any, release: string, judge: () => Promise<string | null>): Promise<void> {
  try {
    const failure = await judge()
    const host = await hostSessionId($)
    if (host !== null) await storeOp($, { op: 'delete', key: updateMarkKey(host) })
    await endCompactStep($, release, failure)
  } catch (err) {
    // the step ends failed on its own release, whatever threw: a step left busy would hold every later release
    $.ui.toast(`50 Arms could not finish the update's last step: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
    await failStep($, release, { report: 'compaction_failed', reason: `the update's last step could not be finished: ${errMessage(err)}` }).catch(() => {})
  }
}

// The first start of a new process (a clear that ended the process took `$.state` with it): the update's compact step was reported by the old process, and the start of this one is
// the proof the clear came, so `done` is reported, once, from the mark the old process left in `$.store` under this desktop session's host id.
async function finishMarkedUpdate($: any): Promise<void> {
  const host = await hostSessionId($)
  if (host === null) return
  const key = updateMarkKey(host)
  const mark = updateMarkOf(await storeOp($, { op: 'get', key }))
  if (mark === null) return
  await storeOp($, { op: 'delete', key })
  if (mark.until <= (await $.clock.now())) return
  await dropOwedReason($)
  await reportProgress($, 'done')
}

// Goes on sending the report a run still owes, whose sender the reload ended.
function resumeOwedReport($: any, run: UpdateRun | null): void {
  if (run !== null && run.unreported && owedReport(run) !== null) detach($, UPDATE_TASK, untilReported($, run.release, run.unreported, 0))
}

// After a reload of the module (the desktop reloads the plugin into every open session whenever a new plugin version is installed): the run's busy step belonged to the earlier
// instance. At `update` the install runs again (what is installed is skipped); one that had failed runs when its next try is due, or at once when
// none was left, since a reload says that an install on this computer just worked; when it had ended, the step goes on from there: this
// reload is the one it waited for, also when the wait had been given up. Another step that failed waits on for the session's own next try of it. At `server` the step's failure is judged (failStep) and the compaction or clear the ready chose,
// which that instance never started, starts now. At `compact` the reload is no failure: the compaction or clear starts if that instance had not started it, and the step is judged by what it comes back with
// (actOutcome). At `waiting` an owed report goes on being sent. A compaction or clear a ready agreed to and no step had begun is started by resumeClaimedAct.
async function resumeUpdate($: any): Promise<void> {
  if (updateDriven) return
  const run = await read($, sessionUpdate)
  if (run === null) return
  updateKnown = true
  resumeOwedReport($, run)
  if (updateWaits(run)) return
  if (run.failed !== null && !run.busy) {
    const due = retryDue(run)
    if (run.step === 'update' && due === null && run.installed !== null) {
      detach($, UPDATE_TASK, resumeGivenUpLoad($, run.release))
      return
    }
    // a server step with no try left stays an error: a reload of the plugin says nothing about the server
    if (run.step !== 'update' && due === null && run.retry !== null) return
    updateDriven = true
    detach($, UPDATE_TASK, retryStepAt($, run.release, due))
    return
  }
  if (!run.busy) return
  updateDriven = true
  if (run.step === 'update') {
    detach($, UPDATE_TASK, guardUpdate($, run.release, run.installed === null ? installUpdate($, run.release) : finishInstall($, run.release)))
    return
  }
  // the server step set busy and `how` while the run was still at `waiting` (it moves to `server` in its next write), so nothing of it has happened: a ready's claim runs the whole update and its
  // compaction again (resumeClaimedAct); with no claim (the ready list's clear) what was agreed starts alone
  if (run.step === 'waiting' && run.how !== null) {
    resumeOwedReport($, await updateOwned($, run.release, cur => ({ ...cur, busy: false })))
    if (run.how !== 'hooked' && (await update($, claimedRelease, cur => cur))?.started !== false) await startOwedAct($, run.how)
    return
  }
  if (run.step === 'compact' && run.how !== null) {
    const how = run.how === 'clear' ? 'clear' : 'compact'
    // a hooked compaction is never owed a start: its step is `acted` from its first write
    if (!run.acted) {
      await markActed($, run.release)
      await startOwedAct($, how)
    }
    detach($, UPDATE_TASK, finishCompact($, run.release, () => actOutcome($, run.release, how, run.idBefore)))
    return
  }
  // cut off at an unknown point of the step, so no code says how far it came. A compaction or clear the step still owes is guarded from before the judgement, which owes the
  // agent the reason: no prompt may take it in between
  const owed = run.how === 'hooked' ? null : run.how
  const owes = owed !== null && run.step === 'server' && !clearInProgress
  if (owes) clearInProgress = true
  let handedOn = false
  try {
    await failStep($, run.release, { report: 'unknown', reason: `the plugin reloaded during step "${run.step}"` })
    if (owes) {
      handedOn = true
      await startOwedAct($, owed, true)
    }
  } finally {
    if (owes && !handedOn) clearInProgress = false
  }
}

// A reload after the wait for the installed plugin was given up and reported failed: the step goes on when that reload loaded it, unless the session is no longer behind (the row read
// then ends the update). One that did not load it leaves the failure as it was reported.
async function resumeGivenUpLoad($: any, release: string): Promise<void> {
  if (!(await pluginLoaded($)).ok || (await rowBehind($)) !== true) return
  let taken = false
  await updateOwned($, release, cur => {
    taken = cur.step === 'update' && cur.failed !== null && !cur.busy
    return taken ? { ...cur, failed: null, busy: true } : cur
  })
  if (!taken) return
  updateDriven = true
  await guardUpdate($, release, finishInstall($, release))
}

// The compaction or clear the cut-off server step still owed. It holds `clearInProgress` until the command comes back, so no other clear starts beside it and no prompt takes what
// the compaction would summarise away. `guarded`: the caller took the guard already, and it is this function's to free from here on.
async function startOwedAct($: any, how: 'compact' | 'clear', guarded = false): Promise<void> {
  if (!guarded) {
    if (clearInProgress) return
    clearInProgress = true
  }
  let started = false
  try {
    if (await mainIsCompacting($)) return
    await noteActStarted($)
    const clears = how === 'clear' && (await sessionIsIdleForClear($))
    const holds = clears ? await heldTargets($) : []
    const act = async (): Promise<void> => {
      try {
        if (clears) await clearForCompaction($, 'update-reload', holds)
        else await runOwnCompact($)
      } finally {
        clearInProgress = false
      }
    }
    started = true
    detach($, clears ? 'Compaction clear' : 'Compaction', act())
  } finally {
    if (!started) clearInProgress = false
  }
}

// ---- the session's root file (item 101830) ----
// `<CLAUDE_PLUGIN_DATA>/session-roots/<session id>`: the plugin folder the session runs and the engine's pid, one line. The fixed start entry's script reads it to find the launcher of the
// plugin version this session runs. Written at every load, whenever the session's id changes and right before step `server` ends the server; deleted by scripts/session-roots.mjs.
let rootFileFaultTold = false

async function pluginDataDir($: any, env: any): Promise<string | null> {
  const fromHook = typeof env?.CLAUDE_PLUGIN_DATA === 'string' && env.CLAUDE_PLUGIN_DATA !== '' ? env.CLAUDE_PLUGIN_DATA : null
  if (fromHook !== null) return fromHook
  const own = await $.env.get('CLAUDE_PLUGIN_DATA')
  return typeof own === 'string' && own !== '' ? own : null
}

// Writes the root file under `sessionId` (else the session's current id), whole in one write. Throws what it could not do.
async function writeRootFile($: any, sessionId?: string): Promise<void> {
  const env = await $.process.hookEnv()
  const data = await pluginDataDir($, env)
  const engine = enginePidOf(env)
  const id = sessionId ?? String(await $.session.id())
  const path = data === null ? null : rootFilePath(data, id)
  if (data === null) throw new Error('CLAUDE_PLUGIN_DATA is not set')
  // an id that names no file (the start script refuses such an id at once, naming it) gets none
  if (path === null) return
  if (engine === null) throw new Error('CLAUDE_PID is not set')
  await $.fs.write(path, rootFileText(String($.plugin.root), engine))
}

// The write a load or an id change makes: a failure never stops what called it, and is told once.
async function noteRootFile($: any, sessionId?: string): Promise<void> {
  try {
    await writeRootFile($, sessionId)
  } catch (err) {
    if (rootFileFaultTold) return
    rootFileFaultTold = true
    $.ui.toast(`50 Arms could not write the session's root file, so a restarted platform server may not start: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
}

// Every load deletes the root files whose writer no longer runs; a session.end that ends the process deletes every file its own engine wrote. Both through the script (`$.fs` has no delete).
async function tidyRootFiles($: any, mode: 'sweep' | 'drop'): Promise<void> {
  try {
    const env = await $.process.hookEnv()
    const data = await pluginDataDir($, env)
    const engine = enginePidOf(env)
    if (data === null || (mode === 'drop' && engine === null)) return
    await $.process.run([await nodeProgram($), `${$.plugin.root}/scripts/session-roots.mjs`, mode, data, ...(mode === 'drop' ? [String(engine)] : [])], { env, timeoutMs: 10_000 })
  } catch {
    // housekeeping: a file left behind is swept by the next load
  }
}

// The engine swapped this process's own conversation (/resume, /clear, /branch, /btw, /rewind, a plan): the new id needs a root file too, because a server started later in this process
// (the update's own) gets the new id, while the running server keeps the old one. Pass-through: a failed write never vetoes the swap.
async function onSessionLoad($: any, e: any, next: any) {
  const loaded = await next(e)
  if (typeof loaded?.id === 'string') await noteRootFile($, loaded.id)
  return loaded
}

function mcpText(r: any): string {
  return (Array.isArray(r?.content) ? r.content : []).filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('')
}

// One load in flight at a time, at least MIN_GAP_MS apart unless forced. A forced refresh asked
// while one runs makes it run once more, so a write's result is never left unread. The gate is
// $.state, not module variables (lost on reload).
async function refresh($: any, force = false): Promise<void> {
  const now = await $.clock.now()
  let go = false
  await update($, gate, cur => {
    // a lock held past LOCK_STALE_MS belongs to a step that never settled: any request, forced or not, takes it over
    const stale = cur.inFlight && cur.at !== null && now - cur.at > LOCK_STALE_MS
    if (cur.inFlight && !stale) {
      go = false
      return force ? { ...cur, again: true } : cur
    }
    go = force || cur.at === null || now - cur.at >= MIN_GAP_MS
    return go ? { inFlight: true, again: false, at: now } : cur
  })
  if (!go) return
  // The lock is released in `finally`, so a throw out of any step below cannot leave it held and
  // stop every later refresh.
  try {
    let again = true
    while (again) {
      try {
        // EVERY load (not only the first) is an error shown at LOAD_DEADLINE_MS, so a hung call does not hold the view's state or the relay's
        // start. The call itself is not abandoned to run beside the next load: this refresh keeps the lock for up to LOAD_ORPHAN_WAIT_MS more and
        // applies its answer if it comes then, so at most one load runs (through that wait; past it the call is given up).
        // the connect this load began after: only a load that began after it may clear it
        const heldAtStart = await read($, connectHeld)
        const load = loadView($)
        let v = await withinDeadline($, LOAD_DEADLINE_MS, load, () => null)
        if (v === null) {
          await failView($, `the plan did not load within ${LOAD_DEADLINE_MS / 1000}s`, true)
          v = await withinDeadline($, LOAD_ORPHAN_WAIT_MS, load, () => null)
        }
        if (v !== null) await applyLoaded($, v, heldAtStart)
      } catch (err: any) {
        await failView($, String(err?.message ?? err))
      }
      await settlePermissionRequests($)
      await update($, gate, cur => {
        // `at` is this claim's token: a load whose stale lock was taken over must not touch the new holder's
        if (cur.at !== now) {
          again = false
          return cur
        }
        again = cur.again
        return { ...cur, again: false }
      })
    }
  } finally {
    await update($, gate, cur => (cur.at === now ? { ...cur, inFlight: false, again: false } : cur))
  }
}

// a request leaves the list once its claim (the key's own route) decides it (settle): granted, denied,
// expired, unknown to the dashboard, or the session lost its key. A claim that fails for any other reason keeps it for the next
// poll: a request has no expiry clock of its own. The model is told each decision once, waking it when it is idle (tellModelAwake), and only in the conversation that opened the request:
// one a /clear ended made a call the current conversation never made, and the current one works on something else.
async function settlePermissionRequests($: any): Promise<void> {
  const tellings = new Map<string, Telling | null>()
  const granted = new Map<string, string[]>()
  for (const r of await read($, permissionRequests)) {
    const settled = settle(r, await api($, 'POST', claimPath(r)))
    if (settled.kind === 'drop') tellings.set(r.publicId, settled.telling)
    if (settled.kind === 'drop' && settled.granted !== undefined) granted.set(r.publicId, settled.granted)
  }
  // only what this run takes out of the list is told by it: a settle running beside it (the fast poll and a refresh) takes
  // none of the same requests
  let taken: WatchedPermissionRequest[] = []
  await update($, permissionRequests, cur => {
    taken = cur.filter(r => tellings.has(r.publicId))
    return cur.filter(r => !tellings.has(r.publicId))
  })
  const conversation = String(await $.session.id())
  for (const r of taken) {
    const telling = tellings.get(r.publicId)
    if (telling === null || telling === undefined || r.conversation !== conversation || !(await markToldOnce($, r.publicId))) continue
    if (telling.kind === 'note') tellModelAwake($, telling.text)
    else await tellEventToModel($, telling.event, telling.extra, 'plugin.prompt')
  }
  await syncPermissionPoll($)
}

// one fast-poll tick; skipped while the last one is still out (permissionTickBusy).
async function permissionTick($: any): Promise<void> {
  if (permissionTickBusy) return
  permissionTickBusy = true
  try {
    await settlePermissionRequests($)
  } finally {
    permissionTickBusy = false
  }
}

// the told-once guard, in $.store so it outlives a reload and a restart (the request list itself may come back, or the
// model may be answered the same request again): true the first time a request's decision is to be told, false ever after.
// Marked before the telling, so a telling that fails is toasted (notToldToast) and never repeated. The read-then-write is not atomic:
// two settles marking different ids at once can lose one id, which only matters if that request comes back into the list later.
// Each telling is exclusive anyway: a settle tells only the requests its own `update` took out of the list.
const PERMISSION_TOLD_KEY = 'permissionTold'

async function markToldOnce($: any, publicId: string): Promise<boolean> {
  const seen = await storeOp($, { op: 'get', key: PERMISSION_TOLD_KEY })
  const told: string[] = Array.isArray(seen) ? seen.filter((id: unknown): id is string => typeof id === 'string') : []
  if (told.includes(publicId)) return false
  await storeOp($, { op: 'set', key: PERMISSION_TOLD_KEY, value: [...told, publicId].slice(-PERMISSION_TOLD_MAX) })
  return true
}

// the claim is polled every PERMISSION_POLL_MS while a request is open, so the model hears the decision within
// seconds; the timer stops once none is (the refresh tick's own settle is all that runs then, and it claims nothing).
async function syncPermissionPoll($: any): Promise<void> {
  const open = (await read($, permissionRequests)).length > 0
  if (open && permissionTicker === null) permissionTicker = $.clock.every(PERMISSION_POLL_MS, () => permissionTick($))
  else if (!open && permissionTicker !== null) {
    permissionTicker.cancel()
    permissionTicker = null
  }
}

// A user-role row the model reads and the person does not see typed ($.session.append's argument).
const modelRow = (text: string) => ({ message: { type: 'user' as const, content: [{ type: 'text' as const, text }] } })

// The model did not make this call, so tell it (it reads this, the person does not).
async function tellModel($: any, text: string): Promise<void> {
  try {
    const r = await $.session.append(modelRow(text))
    if (r.deny) throw new Error(r.deny)
  } catch (err: any) {
    notToldToast($, err?.message ?? err, text)
  }
}

// tell the model something it must ACT on while the person types nothing (a permission decision, a sign-in's outcome): by a prompt
// of its own (submitEvent), which wakes an idle session and queues behind a running turn, or enters it (`entersTurn`).
// `tellModel`'s append is only read on the session's next turn, which an idle agent waiting on the person never starts.
// The caller never waits for it: the prompt enters during the running turn or when it ends, and a hook waiting for that would hold the very turn. A text that did not enter is a toast.
function tellModelAwake($: any, text: string, options: SubmitOptions = {}): void {
  detach($, 'Telling the session', tellAwakeNow($, text, options))
}

async function tellAwakeNow($: any, text: string, options: SubmitOptions): Promise<void> {
  const failure = await submitEvent(relayLine(text), options)
  if (failure !== null) notToldToast($, failure, text)
}

// What a moment the model did not cause (a person's button, a decided request, a changed agent) tells it: the bundle's texts for the event, each told the way the event's mechanism
// carries it. True when a text was told. A `plugin.prompt` text wakes an idle session; a `plugin.context` one is a row the model reads on its next turn. A hold line, or a session no bundle can be read for, is a toast
// that carries what the model was not told, never silence.
async function tellEventToModel($: any, event: string, extra: Record<string, string>, mechanism: 'plugin.prompt' | 'plugin.context'): Promise<boolean> {
  let outcome = await tellEvent($, event, null, await hookBudget($, null), { extra, mechanisms: [mechanism] })
  // a text the bundle could not be read for, or a sign-in not made, while the start-up is still waiting for a step is that step not being up yet: wait for it, then tell once more
  if (outcome.kind !== 'texts' && !(await startupOf($).settled())) {
    await startupOf($).untilSettled()
    outcome = await tellEvent($, event, null, await hookBudget($, null), { extra, mechanisms: [mechanism] })
  }
  if (outcome.kind === 'signed-out') {
    notToldToast($, `the "${event}" text was not told: ${outcome.kind}`, '')
    return false
  }
  if (outcome.kind === 'held') {
    notToldToast($, `the "${event}" text could not be read`, outcome.text ?? '')
    return false
  }
  for (const text of outcome.entries) {
    if (mechanism === 'plugin.prompt') tellModelAwake($, text)
    else await tellModel($, text)
  }
  return outcome.entries.length > 0
}

// The write the operator asked for already happened: say the model was not told, and carry the row it was meant to read (the
// operator can paste it), never hide it.
function notToldToast($: any, cause: unknown, text: string): void {
  $.ui.toast(`Could not tell the model: ${String(cause).slice(0, TOAST_ERROR_MAX)}${NOTE_MARKER}${text}`)
}

// the tool answer, with the note that the person already has the link and code, as context the model reads after the result.
const withPermissionNote = (ran: any, approval: ApprovalRequest) => ({ ...ran, context: [...(ran.context ?? []), permissionShownNote(approval)] })

// a sign-in request, drawn the moment it exists: the band reads it from $.state and draws its link and confirm
// code (the band is the only place they show, never a toast). The plugin opens no page: the person follows the link.
async function showSignInRequest($: any, approval: ApprovalRequest): Promise<void> {
  await update($, signInRequest, () => approval)
}

// the machine registration watch, one at a time and shared by whoever asks (the load, the model's session_connect, a press of Sign in): it
// repeats `session_connect` with `registration_only: true` (a call that makes no access request and claims no team agent, and waits about 45 s while the
// registration is open) until the answer is `machine_registered`. Nothing else calls session_connect without that flag from a timer.
let registrationGeneration = 0
let registrationWatchRun: Promise<'registered' | 'stopped'> | null = null

// the registration is drawn by the band the moment it exists; `noted`: the model was told to send the person to it (never unset by a later look)
async function showRegistration($: any, request: { url: string; code: string }, noted: boolean): Promise<void> {
  await update($, machineRegistration, cur => ({ url: request.url, code: request.code, noted: noted || (cur !== null && cur.code === request.code && cur.noted) }))
}

// When the watch last stopped on an error. A load starts no watch for REGISTRATION_RETRY_MS after it (long enough for a rate limit to pass); a press of Sign in,
// the end of the conversation (a new MCP starts with the next one) or a registered machine clears it.
const REGISTRATION_RETRY_MS = 5 * 60_000
let registrationStoppedAt: number | null = null

async function registrationRecentlyStopped($: any): Promise<boolean> {
  return registrationStoppedAt !== null && (await $.clock.now()) - registrationStoppedAt < REGISTRATION_RETRY_MS
}

async function markRegistrationStopped($: any): Promise<void> {
  registrationStoppedAt = await $.clock.now()
}

// ends the watch that is running, if any, and draws no registration
async function abortRegistrationWatch($: any): Promise<void> {
  registrationStoppedAt = null
  registrationGeneration++
  registrationWatchRun = null
  await update($, machineRegistration, () => null)
}

// the person accepted: the link goes from this session's band, and the model that was told about it is woken. The telling is taken out of this session's own
// atom in the same update that clears it, so it is per session and per telling: another session's model is woken by its own watch, and a later registration
// (the server keeps the claim code) wakes a model that was told about it again.
async function onMachineRegistered($: any): Promise<void> {
  let shown = null as { url: string; code: string; noted: boolean } | null
  await update($, machineRegistration, cur => {
    shown = cur
    return null
  })
  if (shown === null) return
  const { code, noted } = shown
  if (noted) tellModelAwake($, machineRegisteredNote(code))
  await refresh($, true)
}

// One `session_connect` round of a watch (the sign-in's and the registration's): the call, and null when it threw (`onFailure` says so, unless the watch ended meanwhile)
// or the watch ended while it waited. `startedAt` is for holdMinRound.
async function watchCall($: any, args: object, ended: () => boolean, onFailure: (err: any) => void | Promise<void>): Promise<{ r: any; startedAt: number } | null> {
  const startedAt = await $.clock.now()
  let r
  try {
    // inside the session start's window the plugin's server may not be connected yet: the call waits for it, through the one start-up record the load reports to. Past the
    // window a press that meets a server still down is the person's own action: it fails as it always did, every time, and the start-up record is not touched.
    r = await startupOf($).whenUpInWindow('mcp', () => $.mcp.call(SERVER, 'session_connect', args))
  } catch (err: any) {
    // a StartupFailure was told where it was decided (the start-up record): the band is red and one toast said it
    if (!ended() && !(err instanceof StartupFailure)) await onFailure(err)
    return null
  }
  return ended() ? null : { r, startedAt }
}

// an answer that came back sooner than the MCP's own wait must not turn a watch into a tight loop
async function holdMinRound($: any, startedAt: number): Promise<void> {
  const took = (await $.clock.now()) - startedAt
  if (took < SIGN_IN_MIN_ROUND_MS) await $.clock.sleep(SIGN_IN_MIN_ROUND_MS - took)
}

// The shared watch: its outcome is 'registered', or 'stopped' (it failed, or the conversation ended it).
function watchRegistration($: any): Promise<'registered' | 'stopped'> {
  if (registrationWatchRun === null) {
    const generation = registrationGeneration
    const run: Promise<'registered' | 'stopped'> = runRegistrationWatch($, () => generation !== registrationGeneration).finally(() => {
      // an aborted watch's slot was freed at the abort; a new watch may hold it by now
      if (registrationWatchRun === run) registrationWatchRun = null
    })
    registrationWatchRun = run
  }
  return registrationWatchRun
}

async function runRegistrationWatch($: any, ended: () => boolean): Promise<'registered' | 'stopped'> {
  for (;;) {
    const round = await watchCall($, { registration_only: true }, ended, async err => {
      $.ui.toast(registrationFailedToast(String(err?.message ?? err)))
      await markRegistrationStopped($)
    })
    if (round === null) return 'stopped'
    const step = registrationStep(round.r)
    if (step.kind === 'registered') {
      await onMachineRegistered($)
      return 'registered'
    }
    if (step.kind === 'stop') {
      $.ui.toast(registrationFailedToast(step.message))
      await markRegistrationStopped($)
      await update($, machineRegistration, () => null)
      return 'stopped'
    }
    await showRegistration($, step.request, false)
    await holdMinRound($, round.startedAt)
    if (ended()) return 'stopped'
  }
}

// the tool answer, with the note that the person already has the link and code, as context the model reads after the result.
const withSignInNote = (ran: any, approval: ApprovalRequest) => ({ ...ran, context: [...(ran.context ?? []), signInShownNote(approval)] })

// One write per key at a time: the claim is a compare-and-set on $.state, so two presses landing
// together (a double click, a key repeat) cannot both win. The loser does nothing.
// `release`: false when something else already freed the key and a newer holder may own it now (an aborted sign-in watch)
async function withBusy($: any, key: string, work: () => Promise<void>, release: () => boolean = () => true): Promise<void> {
  let won = false
  await update($, busy, cur => {
    won = !cur.includes(key)
    return won ? [...cur, key] : cur
  })
  if (!won) return
  try {
    await work()
  } finally {
    if (release()) await update($, busy, cur => cur.filter(k => k !== key))
  }
}

// a leave pressed on a band that went stale: the key is gone since the band drew. The person is told
// in the view's words, never the server's (a revoked key's answer is the agent's stop order), and the view reloads to say so.
// True when that was the answer.
async function accessEnded($: any, outcome: ToolOutcome): Promise<boolean> {
  const by = outcomeRevokedBy(outcome)
  if (by === null && !isSignedOut(outcome)) return false
  detach($, 'Plan refresh', refresh($, true))
  return true
}

// the one way to run a task apart from the event that started it (a press, a hook, a tick). A press ends as soon as its own
// outcome is known and shown; what follows (the model's note, the full refresh with its relay and live syncs, a second forced pass)
// runs here, so the busy label never waits on reads that are not the action's own. The task's failures are shown, never swallowed: a
// refresh reports its own load failures in the view, and anything it throws past that is a toast. Only the environment ending under
// it escapes (settleDetached). `what` names the task in that toast.
// a failure toasts once until the same task succeeds again (an identical text never stacks), and a StartupFailure (a step still down at its deadline) was
// already told, with the band's line, where it was decided (the start-up record).
const toldFailures = new Map<string, string>()
function detach($: any, what: string, task: Promise<unknown>): void {
  void settleDetached(task)
    .then(() => void toldFailures.delete(what))
    .catch(err => {
      if (err instanceof StartupFailure) return
      const text = `${what} failed: ${String(err?.message ?? err).slice(0, FAILURE_TOAST_MAX)}`
      if (toldFailures.get(what) === text) return
      toldFailures.set(what, text)
      $.ui.toast(text)
    })
}

// a call the plugin raised itself failed: a classifier refusal is told in the person's words (cause and fix) and the view reloads to
// show the same state; any other failure keeps its own words.
function toastCallFailedAndReload($: any, what: string, err: any): void {
  const message = String(err?.message ?? err)
  if (classifierRefusal(message) === null) {
    $.ui.toast(`${what}: ${message.slice(0, FAILURE_TOAST_MAX)}`)
    return
  }
  $.ui.toast(BLOCKED_LINE)
  detach($, 'Plan refresh', refresh($, true))
}

const isoNow = async ($: any): Promise<string> => new Date(await $.clock.now()).toISOString()

// what a session_connect answer for a plan settles, drawn at once from EMPTY, so nothing of the plan the session was on (its cards,
// listener) stays under the new one. Kept: what is not plan-specific (the dashboard origin, the session's team agent). A leave puts the session on no plan.
const planIndependent = (cur: any) => ({ ...EMPTY, dashboardUrl: cur.dashboardUrl, agent: cur.agent })
function leftView(cur: any): any {
  return { ...planIndependent(cur), phase: 'ready', refreshedAt: cur.refreshedAt }
}

// The band's Disconnect: takes the session off the plan or the card it holds and nothing else. The session stays signed in with its team agent, so no sign-in is asked of the person and
// no call of the plugin's own joins anything again. `session_connect` with `disconnect: true`, its `target` the guard: the plan or card we think we are on. It runs under its own busy key, and not while a Revoke runs.
// A refusal is shown, never swallowed: a 409 means the band was stale (the server names what the session really holds), so it also refreshes; a 404 or any other failure carries its status and message.
function disconnect($: any, hold: BandHold): Promise<void> {
  return withBusy($, busyKey.disconnect(holdKey(hold)), async () => {
    if (busyKey.isRevoking(await read($, busy))) return
    const left = hold.plan !== null ? await leavePlan($, hold.plan) : hold.card !== null ? await leaveCard($, hold.card) : null
    if (left === null) {
      $.ui.toast('Disconnect failed: the session holds no plan or card')
      return
    }
    if (left === 'refused') return
    // the band goes to no work at once (the agent stays), then reads the truth; the model, which did not make the call, is told in its chat
    await update($, view, cur => leftView(cur))
    detach($, 'Plan update', tellEventToModel($, 'band.disconnect', { left_ref: left.ref, left_name: left.name }, 'plugin.context').then(() => refresh($, true)))
  })
}

// The band's Revoke: ends the session's sign-in with `POST /me/person-disconnect`, which frees the team agent and revokes the key, so no call of the session's own reconnects it; only the person's Sign in does.
// It makes no leave call: the revoke alone is its job. It runs under its own busy key, and not while a Disconnect runs. A failed call changes nothing and is shown.
function revoke($: any, hold: BandHold): Promise<void> {
  return withBusy($, busyKey.revoke, async () => {
    if (busyKey.isDisconnecting(await read($, busy))) return
    const ended = await personDisconnectCall($)
    // a key that is already gone (signed out, revoked) leaves nothing to end: the refreshed view says which
    const done = ended.ok || endUnneeded(ended)
    if (!done) {
      $.ui.toast(revokeFailure(errText(ended)).slice(0, FAILURE_TOAST_MAX))
      return
    }
    // a sign-in watch running now (the model's own connect, begun before the person pressed Revoke) must not hold "Signing in…" on a band that offers Sign in
    await abortSignInWatch($)
    // the band goes to no work at once, then reads the truth (a revoked key reads "access revoked" and offers Sign in)
    await update($, view, cur => ({ ...leftView(cur), agent: null }))
    await noteCard($, null)
    detach($, 'Plan update', tellModel($, revokeNote({ ended: true })).then(() => refresh($, true)))
  })
}

// One leave call: `session_connect` with `disconnect: true` and the `target` the band shows, which the server checks against what the session really holds. It closes what the session
// opened first; a leave that does not happen takes that back. The answer of a leave that happened, or 'refused' once the refusal is shown (and the view reloaded where it was stale).
async function leaveCall($: any, target: string): Promise<ToolOutcome | 'refused'> {
  const why = `leaving ${target}`
  const closes = await closeOwedBeforeLeave($, why)
  let r
  try {
    r = await $.mcp.call(SERVER, 'session_connect', { target, disconnect: true })
  } catch (err: any) {
    await settleLeave($, closes, false, why)
    toastCallFailedAndReload($, 'Disconnect failed', err)
    return 'refused'
  }
  const outcome = connectToolOutcome(r)
  await settleLeave($, closes, outcome.ok, why)
  if (await accessEnded($, outcome)) return 'refused'
  if (!outcome.ok) {
    $.ui.toast(`Disconnect refused: ${refusalText(outcome)}`.slice(0, FAILURE_TOAST_MAX))
    // plan_mismatch / session_not_connected / card_mismatch / session_holds_no_card: the band was stale (the server names what the session really holds)
    if (outcome.status === 409) detach($, 'Plan refresh', refresh($, true))
    return 'refused'
  }
  return outcome
}

// Leaves the plan; the plan's ref and name, or 'refused' once the refusal is shown.
async function leavePlan($: any, plan: ConnectedPlan): Promise<{ ref: string; name: string } | 'refused'> {
  const outcome = await leaveCall($, planTarget(plan.id))
  if (outcome === 'refused') return 'refused'
  const left = outcome.body?.leftPlan
  if (typeof left?.name !== 'string') {
    // a 200 that names no plan left cannot be told to the model as fact: show it, and read the truth
    $.ui.toast('Disconnect failed: the answer named no plan left')
    detach($, 'Plan refresh', refresh($, true))
    return 'refused'
  }
  return { ref: plan.ref, name: left.name }
}

// Leaves the stand-alone card the band shows (the server refuses a card id the session does not hold); the card's id and title, or 'refused' once the refusal is shown.
async function leaveCard($: any, card: NonNullable<BandHold['card']>): Promise<{ ref: string; name: string } | 'refused'> {
  const outcome = await leaveCall($, card.id)
  if (outcome === 'refused') return 'refused'
  if (outcome.body?.leftCard === null || typeof outcome.body?.leftCard !== 'object') {
    $.ui.toast('Disconnect failed: the answer named no card left')
    detach($, 'Plan refresh', refresh($, true))
    return 'refused'
  }
  return { ref: card.id, name: card.title }
}

// the wait on a sign-in request, one at a time. A session with no dashboard key asks for one through
// `session_connect`; the MCP answers with the approval request, drawn at once (showSignInRequest: the band's link and code). Each call waits
// there (about 45 s) for the person's approval, so the calls repeat until one answers something final, with no round limit: a
// request stays open for as long as its session lives. The status of the request cannot be read any other way: its
// claim needs a secret only the MCP process holds (and a claim would take the key from it), and reading it by id needs a
// person's login. A call that answers a DIFFERENT request than the one watched means the first expired while it waited: the
// model is told, and the renewed request is shown and watched in its place, so nobody has to relay it.
//
// Two starts: the Sign in button (`byPress`: the person is waiting, and the model is told once that it is
// signed in), and the model's own `session_connect` answering `approval_required` (`known`: the request already shown; the model is
// told the outcome once, approved, denied or expired, so the person never has to type "approved"). The whole watch holds the
// sign-in busy key (the buttons read "Signing in…", a second start does nothing).
// bumped when the conversation (or the process) ends; a watch of an older generation stops at its next step, so it
// never calls session_connect with the old conversation's arguments or tells the new conversation about a request it never made
let signInGeneration = 0

// `wasSignedOut` (a press): the view the press found had no working sign-in (signed out, a revoked key, or the agent gate), so a sign-in that lands is a real change the model is told of;
// a press on a session that was signed in all along (an unreachable server) tells it nothing.
type SignInWatch = { args: object } & ({ byPress: true; wasSignedOut: boolean } | { byPress: false; known: ApprovalRequest })

async function watchSignIn($: any, watch: SignInWatch): Promise<void> {
  // the sign-in is a start-up step too: not up until the watch ends (a person approves it, so it has no deadline)
  await startupOf($).waiting('sign-in')
  try {
    await runSignInWatch($, watch)
  } finally {
    await startupOf($).up('sign-in')
  }
}

async function runSignInWatch($: any, watch: SignInWatch): Promise<void> {
  const generation = signInGeneration
  await withBusy($, busyKey.signIn, async () => {
    const ended = () => generation !== signInGeneration
    let shown: ApprovalRequest | null = watch.byPress ? null : watch.known
    await update($, signInRequest, () => shown)
    // each outcome is told once (the told-once guard, keyed by the request). The model's request always has an id
    // (onPlanConnect and the renewal below refuse one without); only the press may see one with none, and it tells once per watch.
    // told as a waking prompt (tellModelAwake), on both paths: the session sits idle while the person approves, and an
    // appended row is read only on a turn nobody starts, so the person had to type "approved" for the model to go on.
    const tell = async (request: ApprovalRequest | null, text: string) => {
      const key = request === null ? undefined : publicIdOf(request.url)
      if (key === undefined ? watch.byPress : await markToldOnce($, key)) tellModelAwake($, text)
    }
    const shownRequest = (): ApprovalRequest => {
      if (shown === null) throw new Error('sign-in watch: the model path has no shown request')
      return shown
    }
    // a person's press says so (`person_sign_in`) on its first call only: it lifts the stop of a revoked key once, and the calls that go on waiting must not lift one a person sets while the request is open
    const { person_sign_in: _firstCallOnly, ...waiting } = watch.args as { person_sign_in?: boolean }
    let args: object = watch.args
    try {
      for (;;) {
        const round = await watchCall($, args, ended, err => toastCallFailedAndReload($, 'Sign in failed', err))
        args = waiting
        if (round === null) return
        const { r, startedAt } = round
        const step = signInStep(r)
        // any answer but "still waiting" ends the request: the band stops drawing its link and code now, not after the tells and the refresh below
        if (step.kind !== 'waiting' && step.kind !== 'registration' && !ended()) await update($, signInRequest, () => null)
        if (step.kind === 'waiting') {
          if (shown !== null && step.request.url !== shown.url) {
            // the request watched is over without a decision reaching this call: it lapsed, and this answer is its renewal
            if (!watch.byPress) await tell(shown, signInExpiredNote(shown.code))
            if (!watch.byPress && publicIdOf(step.request.url) === undefined) {
              $.ui.toast(signInFailedToast('the renewed approval request had no id'))
              return
            }
          }
          if (shown === null || step.request.url !== shown.url) await showSignInRequest($, step.request)
          shown = step.request
          await holdMinRound($, startedAt)
          if (ended()) return
          continue
        }
        if (step.kind === 'registration') {
          // the machine is not registered, so there is no sign-in to wait on: the band shows the link, and the registration watch tells when the person accepts
          await showRegistration($, step.request, false)
          detach($, 'Machine registration', watchRegistration($))
          return
        }
        if (step.kind === 'revoked') {
          await refresh($, true)
          return
        }
        if (step.kind === 'denied') {
          $.ui.toast(SIGN_IN_DENIED_TOAST)
          if (!watch.byPress) await tell(shown, signInDeniedNote(shownRequest().code))
          return
        }
        if (step.kind === 'agent_needed') {
          // signed in with no team agent free: proposing one is the session's own job, which a person then confirms, so the model is told what to do and the person is shown no toast
          await signInCompleted($)
          await reportActivityOnSignIn($)
          await tell(shown, noAgentInstruction(step.refusal))
          return
        }
        if (step.kind === 'stop') {
          // a refused team agent is a signed-in session (the key is stored): its tool list is due like any sign-in's
          if (step.signedIn === true) {
            await signInCompleted($)
            await reportActivityOnSignIn($)
          }
          $.ui.toast(step.message)
          return
        }
        // signed in (even if the plan was refused): the key is stored, and the view reads the truth
        await signInCompleted($)
        await reportActivityOnSignIn($)
        if (step.kind !== 'done') $.ui.toast(step.message)
        // the model did not press Sign in, so it is told it is signed in (and where), as connect tells it
        const target = typeof (watch.args as any).target === 'string' ? (watch.args as any).target : null
        if (!watch.byPress) await tell(shown, signInApprovedNote(shownRequest().code, target))
        else if (watch.wasSignedOut) await tell(shown, signInNote(target, step.kind === 'done'))
        await refreshAfterSignIn($)
        return
      }
    } finally {
      if (!ended()) await update($, signInRequest, () => null)
    }
    // an aborted watch's key was freed at the abort (onSessionEnd); a new watch may hold it by now, so this one never frees it
  }, () => generation === signInGeneration)
}

// The button's press returns at once: the sign-in waits minutes for a person, and a press must not. A watch already running
// (the model's own sign-in) leaves the band showing its link and code: the press does nothing instead of starting a second wait.
async function startSignIn($: any): Promise<void> {
  const waiting = await read($, signInRequest)
  if (waiting !== null) return
  registrationStoppedAt = null
  const args = await signInArgs($)
  const found = await read($, view)
  const wasSignedOut = found.phase === 'signed-out' || found.phase === 'key-revoked' || found.agentBlock !== null
  void watchSignIn($, { args, byPress: true, wasSignedOut }).catch(err => toastCallFailedAndReload($, 'Sign in failed', err))
}

// The sign-in's own `session_connect` arguments: the session's title, and the plan it was on (its `target`). On a revoked key the press also says a person
// is signing in (`person_sign_in`), the one flag that makes the MCP leave its stop and ask; no other call sends it. A signed-out view sends it too: a key a person revoked while the session was closed is served
// as a session with no key, so the view cannot tell the two apart, and the flag changes nothing for a session whose key was never revoked.
async function signInArgs($: any): Promise<object> {
  const sessionTitle = await read($, title)
  const current = await read($, view)
  const resume = current.resumePlan
  return {
    ...(resume !== null ? { target: planTarget(resume) } : {}),
    ...(sessionTitle ? { title: sessionTitle } : {}),
    ...(current.phase === 'key-revoked' || current.phase === 'signed-out' ? { person_sign_in: true } : {}),
  }
}

// the one way back to the plan UI, for the footer button and /50arms-plan alike: bring the band back (clear
// `dismissed`). It tells the model nothing (only actions that change plan state tell it something; this changes none).
async function showPlan($: any): Promise<void> {
  await update($, dismissed, () => false)
}

// The band's close control: the band hides until the footer button or /50arms-plan is used.
async function dismissBand($: any): Promise<void> {
  await update($, dismissed, () => true)
  await closeComputer($)
}

// ---- connecting this computer (`/50arms connect`, hooks/plan/computer.ts) ----------------------------------------------------------------------------------------
//
// One request at a time, kept in the `computerConnect` atom. A ticker claims what became of it; a /clear keeps the ticker (module) and carries the atom, a reload
// keeps the atom and arms a new ticker at session.start. The one-time code is inside the command a claim answers: it is run and dropped, never stored or shown.

// an `already` answer names no cadence: it is asked again at the one a request is polled at
const COMPUTER_ALREADY_POLL_MS = 3_000
// the claim ticker of the open request
let computerTicker: { cancel: () => void } | null = null
// a tick is skipped while the last one's claim is still out
let computerTickBusy = false
// the secret of the client start that is running, and of the last one that made the container: both say `started` when a /clear's carried atom cannot
let computerStarting: string | null = null
let computerStarted: string | null = null
// the attempts whose ask is running in this instance of the module: an `asking` state that none of them owns is driven by nothing
const computerAsks = new Set<string>()

function stopComputerTicker(): void {
  computerTicker?.cancel()
  computerTicker = null
}

function armComputerTicker($: any, pollMs: number): void {
  stopComputerTicker()
  computerTicker = $.clock.every(pollMs, () => detach($, 'Connecting this computer', computerTick($)))
}

// Changes the request `attempt` names, and no later one.
async function changeComputer($: any, attempt: string, change: (cur: ComputerConnect) => ComputerConnect | null): Promise<void> {
  await update($, computerConnect, cur => (cur === null || cur.attempt !== attempt ? cur : change(cur)))
}

// a late answer of an earlier request never stops the ticker of the current one
async function stopTickerOf($: any, attempt: string): Promise<void> {
  if ((await read($, computerConnect))?.attempt === attempt) stopComputerTicker()
}

// The request is over: a problem the person sees until they try again or close the band; with the band closed there is nobody to show it to.
async function endComputer($: any, attempt: string, problem: ComputerProblem, why: string | null = null): Promise<void> {
  await stopTickerOf($, attempt)
  await changeComputer($, attempt, cur => (cur.closed ? null : { attempt, closed: false, step: 'problem', problem, why }))
}

async function dropComputer($: any, attempt: string): Promise<void> {
  await stopTickerOf($, attempt)
  await changeComputer($, attempt, () => null)
}

// Closing the band ends the part and its claims. A request still on its way to a client goes on unseen: only its claims tell that the person confirmed.
async function closeComputer($: any): Promise<void> {
  const cur: ComputerConnect | null = await read($, computerConnect)
  if (cur === null) return
  if (cur.step === 'connected' || cur.step === 'problem') return dropComputer($, cur.attempt)
  await changeComputer($, cur.attempt, c => ({ ...c, closed: true }))
}

// Windows itself; a WSL session, Linux and a Mac are not
async function isWindows($: any): Promise<boolean> {
  return hostKindOf({ SystemDrive: await $.env.get('SystemDrive'), WSL_DISTRO_NAME: await $.env.get('WSL_DISTRO_NAME') }) === 'windows'
}

type DockerFound = { ok: true; program: string; version: string } | { ok: false; problem: DockerProblem }

// Runs `docker version`, on PATH first and then where Docker installs itself.
async function findDocker($: any): Promise<DockerFound> {
  const run = async (program: string): Promise<DockerFound | null> => {
    try {
      const out = await $.process.run([program, ...DOCKER_VERSION_ARGS], { timeoutMs: DOCKER_VERSION_TIMEOUT_MS })
      const version = String(out.stdout).trim()
      return out.exitCode === 0 && version !== '' ? { ok: true, program, version } : { ok: false, problem: dockerFailureOf(String(out.stderr)) }
    } catch (err) {
      return isMissingProgram(errMessage(err)) ? null : { ok: false, problem: 'docker-stopped' }
    }
  }
  const onPath = await run('docker')
  if (onPath !== null) return onPath
  const candidates = dockerCandidates(await isWindows($), { ProgramFiles: await $.env.get('ProgramFiles'), LOCALAPPDATA: await $.env.get('LOCALAPPDATA'), HOME: await $.env.get('HOME') })
  for (const path of candidates) {
    if (!(await $.fs.exists(path))) continue
    const found = await run(path)
    if (found !== null) return found
  }
  return { ok: false, problem: 'no-docker' }
}

// The secret that links this computer to its people: the file the platform server made for the dashboard it was started with. Read only, never made here.
async function readMachineSecret($: any): Promise<string> {
  const address = (await $.env.get('DANXBOT_DASHBOARD_URL')) || dashboardOption
  if (!address) throw new Error('no dashboard URL is set')
  const home = (await isWindows($)) ? await $.env.get('USERPROFILE') : await $.env.get('HOME')
  if (!home) throw new Error('no home folder is set')
  const path = `${home}/.config/danxbot/machine-secrets/${sha256Hex(address.replace(/\/+$/, '')).slice(0, 12)}.json`
  try {
    return machineSecretOf(String(await $.fs.read(path)), address)
  } catch (err) {
    throw new AskFault(secretFileFault(path, errMessage(err)))
  }
}

async function computerName($: any): Promise<string> {
  const named = (await $.env.get('COMPUTERNAME')) || (await $.env.get('HOSTNAME'))
  if (named) return named
  return (await $.fs.exists('/etc/hostname')) ? String(await $.fs.read('/etc/hostname')).trim() || 'Computer' : 'Computer'
}

// The repo of the session's ready loop, else of its ready mark, as 50 Arms has it. null when it has neither, which is also so for a session connected straight to a card or plan, though it stands in a repo.
async function sessionRepoName($: any): Promise<string | null> {
  const me = await api($, 'GET', '/api/plan-sessions/me')
  if (!me.ok) throw new Error(`50 Arms could not be read: ${errText(me)}`)
  return me.body?.ready_loop?.repo ?? me.body?.session?.ready?.repo ?? null
}

// Why the session may not ask at all, or null. 50 Arms stores the asking team agent, so a session without one asks nothing.
function mayNotAsk(v: PlanView): CannotAsk | null {
  if (v.phase === 'signed-out' || v.phase === 'key-revoked') return NOT_SIGNED_IN
  if (v.agentBlock !== null) return NO_TEAM_AGENT
  if (v.agent === null) return v.phase === 'ready' ? NO_TEAM_AGENT : NOT_ANSWERED
  return null
}

// The command `/50arms connect` and the band's Try again: answers the command's reply. `press`: the button, whose only answer is the band.
async function connectComputer($: any, press: boolean): Promise<string> {
  let existing: ComputerConnect | null = await read($, computerConnect)
  const now = await $.clock.now()
  // a /clear can carry an `asking` whose answer it lost: nothing would ever move it on, so it is dropped and asked anew
  if (existing?.step === 'asking' && !computerAsks.has(existing.attempt)) {
    await dropComputer($, existing.attempt)
    existing = null
  }
  if (existing !== null && isWatched(existing, now)) {
    await changeComputer($, existing.attempt, c => ({ ...c, closed: false }))
    // ... and a later step whose timer is gone gets it back
    if (existing.step !== 'asking' && existing.step !== 'problem' && computerTicker === null) armComputerTicker($, existing.pollMs)
    return existing.step === 'confirm' ? `${OPEN_REPLY} ${askedReply(existing.url, existing.code)}` : OPEN_REPLY
  }
  const attempt = `${now}:${Math.random().toString(36).slice(2)}`
  const refused = mayNotAsk(await read($, view))
  if (refused !== null) {
    if (press) await update($, computerConnect, () => ({ attempt, closed: false, step: 'problem' as const, problem: 'error' as const, why: refused.words }))
    return refused.reply
  }
  computerAsks.add(attempt)
  try {
    return await askToConnect($, press, attempt, now)
  } finally {
    computerAsks.delete(attempt)
  }
}

async function askToConnect($: any, press: boolean, attempt: string, now: number): Promise<string> {
  await update($, computerConnect, cur => (cur !== null && isWatched(cur, now) ? cur : { attempt, closed: false, step: 'asking' as const }))
  if ((await read($, computerConnect))?.attempt !== attempt) return OPEN_REPLY
  // a command's reply says why nothing was asked, and the band keeps nothing; a press has only the band
  const fail = async ({ reply, words }: CannotAsk): Promise<string> => {
    if (press) await endComputer($, attempt, 'error', words)
    else await dropComputer($, attempt)
    return reply
  }
  try {
    const docker = await findDocker($)
    if (!docker.ok) {
      await endComputer($, attempt, docker.problem)
      return DOCKER_REPLY[docker.problem]
    }
    const secret = secretOf(crypto.getRandomValues(new Uint8Array(COMPUTER_SECRET_BYTES)))
    const system = await $.session.machine()
    const ask = {
      secret,
      machine_secret: await readMachineSecret($),
      computer_name: (await computerName($)).slice(0, MAX_COMPUTER_TEXT),
      system: systemWords(system.sysname, system.release).slice(0, MAX_COMPUTER_TEXT),
      docker_version: docker.version.slice(0, MAX_COMPUTER_TEXT),
      repo: await sessionRepoName($),
    }
    const answer = await api($, 'POST', COMPUTER_REQUESTS_PATH, { body: ask })
    // only a refusal that names the feature is about the feature: 50 Arms answers 403 for other reasons too
    if (!answer.ok) return await fail(answer.status === 403 && answer.body?.feature !== undefined ? NO_FEATURE : { reply: `50 Arms refused the request: ${errText(answer)}`, words: SEE_WHY_WORDS })
    const asked = askedOf(answer.body)
    if (asked.state === 'already') {
      await computerConnected($, attempt, { secret, pollMs: COMPUTER_ALREADY_POLL_MS, already: true, ask, machine: asked.machine, until: (await $.clock.now()) + COMPUTER_REQUEST_WORKS_MS })
      return alreadyReply(asked.machine.name)
    }
    await changeComputer($, attempt, c => ({ attempt, closed: c.closed, step: 'confirm', secret, url: asked.url, code: asked.code, pollMs: asked.pollMs, expiresAt: asked.expiresAt, docker: docker.program }))
    armComputerTicker($, asked.pollMs)
    return askedReply(asked.url, asked.code)
  } catch (err) {
    return fail({ reply: errMessage(err), words: err instanceof AskFault ? err.words : SEE_WHY_WORDS })
  }
}

type Connected = Omit<Extract<ComputerConnect, { step: 'connected' }>, 'attempt' | 'closed' | 'step' | 'goneAt'>

// The computer is connected. The part leaves a minute after somebody has signed in on the machine; until then the sign-in is looked for while the request's time lasts, and the part leaves with it.
async function computerConnected($: any, attempt: string, connected: Connected): Promise<void> {
  const now = await $.clock.now()
  const goneAt = signedInOn(connected.machine) ? now + COMPUTER_DONE_SHOWN_MS : null
  // a late answer of an earlier request changes nothing and arms nothing
  if ((await read($, computerConnect))?.attempt !== attempt) return
  let shown = false
  await changeComputer($, attempt, c => {
    shown = !c.closed
    return c.closed ? null : { attempt, closed: false, step: 'connected', ...connected, goneAt: c.step === 'connected' && c.goneAt !== null ? c.goneAt : goneAt }
  })
  if (!shown) return stopComputerTicker()
  if (computerTicker === null) armComputerTicker($, connected.pollMs)
}

async function computerTick($: any): Promise<void> {
  if (computerTickBusy) return
  computerTickBusy = true
  try {
    const cur: ComputerConnect | null = await read($, computerConnect)
    // null in the moment a /clear has emptied $.state and not yet written it back: nothing is ended by it
    if (cur === null || cur.step === 'asking') return
    const now = await $.clock.now()
    if (cur.step === 'connected' && cur.goneAt !== null) {
      if (now >= cur.goneAt) await dropComputer($, cur.attempt)
      return
    }
    if (cur.step === 'problem') return stopComputerTicker()
    // nobody signed in while the request's time lasted: the part leaves, it is no lasting piece of the band
    if (!isWatched(cur, now)) return await dropComputer($, cur.attempt)
    if (cur.step === 'connected' && cur.ask !== null) return await watchAlready($, cur)
    await claimComputer($, cur)
  } finally {
    computerTickBusy = false
  }
}

// An `already` answer stored no request, so there is nothing to claim: the same secret asks again, to see whether somebody has signed in.
async function watchAlready($: any, cur: Extract<ComputerConnect, { step: 'connected' }>): Promise<void> {
  const asked = await judgeWaited($, cur.attempt, COMPUTER_REQUESTS_PATH, await api($, 'POST', COMPUTER_REQUESTS_PATH, { body: cur.ask! }), askedOf)
  if (asked === 'over' || asked === 'again') return
  // the machine's client is gone: the computer is no longer the connected one the band named
  if (asked.state !== 'already') return dropComputer($, cur.attempt)
  await computerConnected($, cur.attempt, { ...cur, machine: asked.machine })
}

// The request is over for a reason 50 Arms words in more than the band holds: the band says `words`, the toast the whole reason.
async function endToldComputer($: any, attempt: string, words: string, why: string): Promise<void> {
  if ((await read($, computerConnect))?.attempt !== attempt) return
  // a toast, because the band has room for a few words: nothing else shows 50 Arms' reason for ending the request, and no command reply carries it
  $.ui.toast(`Connecting this computer ended: ${why}`)
  await endComputer($, attempt, 'error', words)
}

// The one judge of an answer a waiting request gets, the claim's and the repeated ask's alike: what `readBody` makes of it; 'again' after a passing failure;
// 'over' once the request was ended for it.
async function judgeWaited<T extends object>($: any, attempt: string, path: string, answer: Api, readBody: (body: unknown) => T | null): Promise<T | 'again' | 'over'> {
  if (isSignedOut(answer) || outcomeRevokedBy(answer) !== null) {
    await endComputer($, attempt, 'error', 'signed out of 50 Arms')
    return 'over'
  }
  if (!answer.ok) {
    if (!answer.sentence && isPassing(answer.status)) return 'again'
    // the claim route names a lost feature in `refusal`, the ask route in `feature`
    if (answer.status === 404) await endComputer($, attempt, 'error', '50 Arms no longer has this request')
    else if (answer.status === 403 && (answer.body?.refusal === 'feature_lost' || answer.body?.feature !== undefined)) await endComputer($, attempt, 'error', 'your team can no longer connect machines')
    // a call Claude Code or an outdated platform server refused never reached 50 Arms
    else await endToldComputer($, attempt, answer.sentence ? 'could not ask 50 Arms' : '50 Arms refused it', errText(answer))
    return 'over'
  }
  let why = `bad_response: POST ${path} answered in no known shape`
  try {
    const made = readBody(answer.body)
    if (made !== null) return made
  } catch (err) {
    why = errMessage(err)
  }
  await endToldComputer($, attempt, 'an unreadable answer from 50 Arms', why)
  return 'over'
}

async function claimComputer($: any, cur: Extract<ComputerConnect, { step: 'confirm' | 'starting' | 'connected' }>): Promise<void> {
  const claim = await judgeWaited($, cur.attempt, COMPUTER_CLAIM_PATH, await api($, 'POST', COMPUTER_CLAIM_PATH, { body: { secret: cur.secret } }), claimOf)
  if (claim === 'over') return
  if (cur.step === 'confirm' && (claim === 'again' || claim.state === 'waiting') && (await $.clock.now()) >= cur.expiresAt) return endComputer($, cur.attempt, 'ended')
  if (claim === 'again' || claim.state === 'waiting') return
  if (claim.state === 'denied' || claim.state === 'ended' || claim.state === 'failed') return endComputer($, cur.attempt, claim.state)
  if (claim.state === 'confirmed') {
    if (cur.step === 'connected') return
    await startComputer($, cur, claim.command)
    return
  }
  if (!('machine' in claim)) return
  const until = cur.step === 'connected' ? cur.until : (await $.clock.now()) + COMPUTER_REQUEST_WORKS_MS
  await computerConnected($, cur.attempt, { secret: cur.secret, pollMs: cur.pollMs, already: claim.state === 'already', ask: null, machine: claim.machine, until })
}

// The person confirmed: the client is started once. A start a reload cut off is made again (its container then exists already and counts as started).
async function startComputer($: any, cur: Extract<ComputerConnect, { step: 'confirm' | 'starting' }>, command: string): Promise<void> {
  // judged inside the write: the answer that said `confirmed` may come after the request ended (a failed start), and then nothing is written and nothing started
  let applied = false
  let started = false
  await changeComputer($, cur.attempt, c => {
    applied = c.step === 'confirm' || c.step === 'starting'
    if (!applied) return c
    started = (c.step === 'starting' && c.started) || computerStarted === cur.secret
    return { attempt: c.attempt, closed: c.closed, step: 'starting', secret: cur.secret, pollMs: cur.pollMs, docker: cur.docker, started }
  })
  if (!applied || started || computerStarting === cur.secret) return
  computerStarting = cur.secret
  detach($, 'Starting the 50 Arms client', runClientStart($, cur.attempt, cur.secret, startArgvOf(command, cur.docker)))
}

// Streamed, not `$.process.run`: the first start downloads the image, which can pass that call's ten minutes. Docker's error text holds the command, and so the code: it is read only to spot the container that is there already.
async function runClientStart($: any, attempt: string, secret: string, argv: string[] | null): Promise<void> {
  try {
    let made = false
    if (argv !== null) {
      try {
        const child = $.process.spawn({ argv })
        let stderr = ''
        for await (const chunk of child) if (chunk.stream === 'stderr') stderr = (stderr + chunk.text).slice(-4000)
        made = (await child.result).code === 0 || isNameInUse(stderr)
      } catch {
        made = false
      }
    }
    if (made) {
      computerStarted = secret
      await changeComputer($, attempt, c => (c.step === 'starting' ? { ...c, started: true } : c))
      return
    }
    const told = await api($, 'POST', COMPUTER_FAILURE_PATH, { body: { secret, reason: 'start_failed' } })
    // a toast, because the band says only that the client did not start: nothing else shows that 50 Arms was not told, so that the request and its one-time code stay good there
    if (!told.ok) $.ui.toast(`50 Arms was not told that the client did not start: ${errText(told)}`.slice(0, FAILURE_TOAST_MAX))
    // a client that connected meanwhile stays: the claims go on and say so
    if (!(told.ok && told.body?.state === 'connected')) await endComputer($, attempt, 'failed')
  } finally {
    // an older start that ends late must not free a newer request's lock
    if (computerStarting === secret) computerStarting = null
  }
}

// A reload of this module kept the atom and lost the ticker.
async function resumeComputer($: any): Promise<void> {
  stopComputerTicker()
  const cur: ComputerConnect | null = await read($, computerConnect)
  if (cur === null || cur.step === 'problem') return
  // the command that was looking for Docker or asking was cut off with the old module
  if (cur.step === 'asking') {
    await update($, computerConnect, () => null)
    return
  }
  armComputerTicker($, cur.pollMs)
}

async function onConnectCommand($: any, e: any) {
  if (String(e.args ?? '').trim() !== CONNECT_ARGUMENT) return { text: COMPUTER_USAGE }
  await showPlan($)
  return { text: await connectComputer($, false) }
}

function handlers($: any): Handlers {
  return {
    showPlan: () => showPlan($),
    dismissBand: () => dismissBand($),
    disconnect: hold => personDisconnect($, hold),
    revoke: hold => personRevoke($, hold),
    signIn: () => startSignIn($),
    connectComputer: () => connectComputer($, true),
  }
}

// ---- hooks ----------------------------------------------------------------

// The first load can run before the plugin's MCP server connects: the start-up then waits for the MCP tools (startup.ts `afterLoad`; the band says so). Each STARTUP_POLL_MS
// the load is asked again, until the server is there or the start-up window closes, when the same `afterLoad` fails the step (the band's red line and one toast).
// `load` false: only waits for that end; the start's own wait asks the loads, so a second waiter adds none.
async function waitForMcp($: any, load = true): Promise<void> {
  while (await startupOf($).isWaiting('mcp')) {
    try {
      await $.clock.sleep(STARTUP_POLL_MS)
    } catch {
      // the wait rejects when the plugin's environment is unloaded (a reload): the wait ends with it
      return
    }
    if (load) await refresh($, true)
  }
}

function errMessage(err: any): string {
  return String(err?.message ?? err)
}

async function noteTranscript($: any, e: any): Promise<void> {
  const path = typeof e.transcript_path === 'string' ? e.transcript_path : ''
  if (path !== '') await update($, transcript, cur => (cur === path ? cur : path))
}

// What the session's usage reading came to: its windows, or why they could not be read (the tick reads them itself).
type UsageReading = { limits: readonly SessionRateLimit[] } | { error: string }

// THE signed-in test for the relay and the usage report: a loaded view (ready), or a refresh of a connected session (loading with the
// plan still set: a refresh runs at every turn end, as session.measure fires). Signed-out and revoked views, an unloaded one and an error say no.
const isSignedIn = (v: any): boolean => v.phase === 'ready' || (v.phase === 'loading' && v.connected !== null)

// THE test for 50 Arms talking to the model about its work: signed in AND holding its team agent. The mantra's owing (applyLoaded) and every record/card
// reminder (the sub-agent and side-session reminders, the handoff and no-recent-write ones) ask it, so a session that is not signed in hears only the sign-in invitation.
const isSignedInWithAgent = (v: any): boolean => v.phase === 'ready' && v.agentBlock === null
const signedInWithAgent = async ($: any): Promise<boolean> => isSignedInWithAgent(await read($, view))

// The account the session's rate-limit windows are of. Its uuid is set only by a desktop-hosted session.
async function usageAccount($: any): Promise<UsageAccount> {
  return { provider: 'anthropic', uuid: await $.env.get('CLAUDE_CODE_ACCOUNT_UUID') }
}

// send this session's rate-limit windows to 50 Arms. Every signed-in session reports, on a plan or not
// (50 Arms places the session on an account from this report, then paces and resumes it); a session that is not signed in reports nothing and
// toasts nothing. The whole agent tree's burn is in the session's own figure, so there is one report per session and none per sub-agent. The
// report says when the figure was MEASURED (the last API response, `measuredAt`): a session that is only ticking re-sends a frozen figure, and 50 Arms must tell it from one that is working.
// A failed reading, a failed report or a failure of the plugin's own state is a toast, never a hook that threw and was skipped silently: toasted
// once per distinct text (`usageError`), cleared when a report is accepted again or there is nothing to report.
async function reportUsage($: any, reading: UsageReading): Promise<void> {
  try {
    // only a signed-in session (isSignedIn) reports; a signed-out, revoked, lapsed or unloaded view sends and says nothing
    if (!isSignedIn(await read($, view))) return
    let failure: string | null = null
    try {
      // `{error}` is the session's own usage reading failing (the tick read it): the failure is toasted like any other
      if ('error' in reading) failure = reading.error
      else {
        const now = await $.clock.now()
        const body = usageBody(reading.limits, now, await read($, measuredAt), await usageAccount($))
        if (body !== null) {
          const r = await api($, 'PUT', USAGE_PATH, { body })
          if (r.unreachable) return
          if (!r.ok) failure = errText(r)
          else {
            const every = r.body?.report_every_ms
            if (!Number.isInteger(every) || every < MIN_USAGE_TICK_MS) failure = `the answer named no usable report_every_ms (${JSON.stringify(every)})`
            else if (every !== usageEveryMs) startUsageTicker($, every)
          }
        }
      }
    } catch (err: any) {
      failure = errMessage(err)
    }
    failure = failure === null ? null : failure.slice(0, TOAST_ERROR_MAX)
    if (failure === (await read($, usageError))) return
    await update($, usageError, () => failure)
    if (failure !== null) $.ui.toast(`Usage not reported to 50 Arms: ${failure}`)
  } catch (err: any) {
    // only reading or writing the plugin's own state can land here: nothing is left to report it through but the toast
    $.ui.toast(`Usage not reported to 50 Arms: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
}

// The clock tick's (and the first) report: what `$.session.usage()` says now, never an earlier event's figure. A reading that fails is
// toasted by the report for a signed-in session.
async function reportUsageNow($: any): Promise<void> {
  let reading: UsageReading
  try {
    reading = { limits: (await $.session.usage()).rateLimits }
  } catch (err: any) {
    reading = { error: errMessage(err) }
  }
  return reportUsage($, reading)
}

// reads the account verdict into the pacing cache at session start (the spawn guard and the sub-agent line read it); a throw here is
// toasted, never an unhandled rejection.
async function primePacing($: any): Promise<void> {
  try {
    await refreshPacing(pacingEnv($, null), true)
  } catch (err: any) {
    $.ui.toast(`Usage pacing could not refresh: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
}

// 50 Arms says how often to report in every answer (its expiry is derived from that cadence), so the plugin carries only a first guess
// (USAGE_TICK_MS) and takes the server's value as soon as one answer arrives.
let usageEveryMs = USAGE_TICK_MS
function startUsageTicker($: any, everyMs: number): void {
  usageTicker?.cancel()
  usageEveryMs = everyMs
  usageTicker = $.clock.every(everyMs, () => reportUsageNow($))
}

// An API response arrived: the figure the harness holds is current as of now. Called when `session.measure` fires (after every main-thread
// turn and whenever a window moves) and when a sub-agent finishes (its burn moves the parent's figure), never from the tick.
async function markMeasured($: any): Promise<void> {
  const now = await $.clock.now()
  await update($, measuredAt, cur => (cur === null || now > cur ? now : cur))
}

// A window moved (or a turn ended): the event carries the windows as the harness has them.
async function onMeasure($: any, e: any, next: any) {
  await markMeasured($)
  // a measure that does not carry `rateLimits` says nothing about the windows: the last values stand (an empty array is the harness saying
  // there are none, and clears them)
  if (Array.isArray(e.rateLimits)) {
    void reportUsage($, { limits: e.rateLimits })
  }
  return next(e)
}

// ---- the plan event relay -------------------------------------------------------------------------------------------------
// The module's own loop on the session's dashboard MCP server's `plan_events_wait` tool (the in-process event relay): the
// server keeps the dashboard's stream open and answers each call with the events after the cursor (or none, when the wait ends);
// each event is handed to the session and the cursor of each delivered record stored. Nothing is spawned and no file is written: the
// loop is this module's code, so it lives as long as the process, through /clear and compaction, and ends with it. The server
// heartbeats the dashboard only while calls keep coming, so a dead or unloaded module reads as not healthy there.

// Which relay to run, from the view the last refresh read: the connected plan's, or the session's own (plan_id null) when signed in on no plan; none
// when signed out or revoked.
// A view that failed to load (`unreachable`, `load-failed`, `loading`) changes nothing: a read blip must not stop a working relay.
async function syncRelay($: any): Promise<void> {
  const v = await read($, view)
  // a blocked load says nothing of the key: the relay runs on, or is started by the watch, never stopped by it
  if (v.phase === 'unreachable' || v.phase === 'load-failed' || v.phase === 'blocked' || (v.phase === 'loading' && v.connected === null)) return
  // a ready view on no plan runs the relay for the session's own records (plan_id null); any other view (signed out, revoked) runs none
  if (!isSignedIn(v)) {
    relayHalted = null
    stopRelay()
    await stopKeepalive($)
    return
  }
  startRelay($, v.connected?.id ?? null)
}

// THE start of the relay, from a plan id however it was learned (the view, a session_connect answer, the light plan read). Never async:
// the check that no loop runs for this plan and the registration of the new one are one step, so two starts landing together make one loop.
function startRelay($: any, planId: number | null): void {
  // the keepalive follows the plan connection, not the relay's health: a halted or ended relay does not end it.
  // it stays plan-only; a move to no plan ends it.
  if (planId === null) detach($, 'Plan tab keepalive stop', stopKeepalive($))
  else followPlan($, planId)
  if (relayRun !== null && relayRun.planId === planId) return
  // a halt belongs to the plan it happened on: any other plan starts a relay of its own
  if (relayHalted !== null && relayHalted.planId !== planId) relayHalted = null
  if (relayHalted !== null) return
  stopRelay()
  // what is still waiting for delivery stays for a run of the same plan (it polls on from there); another plan's events are dropped, and so is
  // the failure being retried when its event was one of them (the new plan's band must not keep the old plan's cause)
  const head = outbox[0]
  outbox = onlyPlan(outbox, planId)
  if (outbox[0] !== head) outboxFailure = null
  // every start of a run (a stall restart, a replacing session_connect, a plan move) starts the refusal backoff afresh: earlier refusals do not lengthen the new run's first wait
  outboxRefusals = 0
  const run: RelayRun = { planId, dead: false, told: null, toolGone: null, beat: 0, shortWaits: 0, isShort: false, endWait: null }
  relayRun = run
  if (stallTicker === null) stallTicker = $.clock.every(RELAY_STALL_CHECK_MS, () => detach($, 'Plan event relay stall check', checkRelayStall($)))
  detach($, 'Plan event relay', relayLoop($, run))
}

// starts the relay (the plan's, or the session's own on no plan) when no loop runs, whatever became of the plan load: from the view when it knows the plan,
// else from a light read of the session's own plan binding (the view is an error or still loading, and its error is not a reason for no relay).
// `retry`: the read itself failed (the server not connected yet, a session not bound, a dashboard fault), so the plan is not known yet.
type RelayWatch = 'done' | 'retry'

// at most one watch runs; a burst of triggers (sub-agent events while the dashboard is down) shares its answer instead of each issuing a
// plan read. A handle, so a module variable.
let relayWatching: Promise<RelayWatch> | null = null
// A failure of the watch itself is toasted ONCE here (detach), however many callers share it, and answers `retry` to all of them.
function watchRelay($: any): Promise<RelayWatch> {
  if (relayWatching === null) {
    const watch = watchRelayOnce($)
    detach($, 'Plan event relay watch', watch)
    relayWatching = watch
      .catch((): RelayWatch => 'retry')
      .finally(() => {
        relayWatching = null
      })
  }
  return relayWatching
}

async function watchRelayOnce($: any): Promise<RelayWatch> {
  if (relayRun !== null) return 'done'
  const v = await read($, view)
  if (v.connected !== null) {
    startRelay($, v.connected.id)
    return 'done'
  }
  // a loaded view on no plan runs the session's own relay; the signed-out ones say what the read would
  if (v.phase === 'ready') {
    startRelay($, null)
    return 'done'
  }
  if (v.phase !== 'unreachable' && v.phase !== 'load-failed' && v.phase !== 'blocked' && v.phase !== 'loading') return 'done'
  const plan = await withinDeadline($, RELAY_READ_DEADLINE_MS, sessionPlan($), (): SessionPlan => ({ kind: 'failed', reason: DEADLINE_REASON }))
  // a run that started while the read was out is the newer word (a connect, a load)
  if (relayRun !== null) return 'done'
  if (plan.kind === 'connected') {
    startRelay($, plan.planId)
    // the read that was refused now succeeds: the blocked view is replaced by a real load, never left standing
    if (v.phase === 'blocked') detach($, 'Plan refresh', refresh($, true))
    return 'done'
  }
  if (plan.kind === 'failed' && plan.refusal !== undefined) await tellRefusal($, plan.refusal)
  return plan.kind === 'failed' || plan.kind === 'unreachable' ? 'retry' : 'done'
}

// the relay cannot start yet because the engine's auto mode classifier refused the plugin's own read: told to the session ONCE (the same
// words are not told again while the watch keeps retrying, as the refusal may clear), with the engine's words and the fix that works. A module
// variable: the text is per process, and a reload starts with nothing told.
let refusalTold: string | null = null
async function tellRefusal($: any, refusal: Refusal): Promise<void> {
  const line = refusedLine(refusal.detail, refusal.fix)
  if (refusalTold === line) return
  refusalTold = line
  await tellModel($, line)
}

// the session start's watch: the read is retried after each wait of RELAY_START_RETRY_MS while it fails; what is left after that is the
// watchdog (a turn's end, a sub-agent's start or stop) and the views' own loads.
async function startRelayWhenKnown($: any): Promise<void> {
  for (const wait of [0, ...RELAY_START_RETRY_MS]) {
    try {
      if (wait > 0) await $.clock.sleep(wait)
    } catch {
      // the wait rejects when the plugin's environment is unloaded (a reload): the watch ends with it
      return
    }
    if ((await watchRelay($)) === 'done') return
  }
}

// Ends the loop: its pending call is left to the server (a newer wait supersedes it, or it times out), and everything it answers late is
// ignored (relay state, cursor and delivery are each gated on `dead`). It leaves the relay state as it was: the events warning names that state
// only for the plan it belongs to, and the next run of that plan writes its own first.
function stopRelay(): void {
  if (relayRun === null) return
  relayRun.dead = true
  relayRun = null
}

// the plan-tab keepalive (relay/keepalive.ts says why), for desktop sessions only: the 1800 s timeout is the desktop app's preview pane and
// a terminal session has no plan tab. "The desktop hosts this session" is sticky (`desktopHosted`): the app starts the session itself (surfaces() has
// 'desktop' at session.start, whose own `surface` is null), detaches about 5 s later and attaches again only while the person views it, so the
// surfaces at fire time say nothing. Raised at session.start by CLAUDE_CODE_ENTRYPOINT=claude-desktop (covers a resumed session nobody has
// viewed, whose surfaces() is []) or by surfaces() having 'desktop', and by any session.attach of the desktop; kept by a reload of the module
// ($.state, not a module variable). It follows the plan CONNECTION (`keepalivePlan`),
// set by startRelay and cleared when the plan is disconnected or the process ends, not the relay loop's health.
// One pending `$.clock.after` timer at a time, a slice of the wait (a handle, so module variables). An idle period starts at relay start and at every main-loop turn end
// (armKeepalive), and is recorded in `idleSince` ($.state) so a reload resumes it instead of restarting it; a turn start (which also clears
// `idleSince`), a plan move or the plan's end cancels it (cancelKeepalive). `keepaliveEpoch` makes a cancel reach an attempt already running:
// whatever it finds afterwards is dropped, nothing is sent or scheduled for a period that is over.
// the timer is never the whole wait. `$.clock.after` is a relative setTimeout, which does not count the time the computer sleeps, while
// `$.clock.now()` is the wall clock, which does (relay/keepalive.ts). Every wait is a slice of at most KEEPALIVE_WAKE_CHECK_MS, and the wall
// clock decides whether the attempt is due (`dueAt`, epoch ms), so a wake is noticed within a slice. A turn that starts after the wake finds
// the period stale (`idleSince` is a wall-clock time too) and has the session re-check the tab (recheckTab).
let keepalivePlan: number | null = null
let keepaliveTimer: { cancel: () => void } | null = null
let keepaliveEpoch = 0

function cancelKeepalive(): void {
  keepaliveEpoch++
  keepaliveTimer?.cancel()
  keepaliveTimer = null
}

async function stopKeepalive($: any): Promise<void> {
  keepalivePlan = null
  cancelKeepalive()
  await update($, idleSince, () => null)
}

// A fresh module (a load, a reload) that finds the plan arms from the period in `idleSince`; a move from one plan to another starts a period.
function followPlan($: any, planId: number): void {
  if (keepalivePlan === planId) return
  const resume = keepalivePlan === null
  keepalivePlan = planId
  detach($, 'Plan tab keepalive arm', armKeepalive($, resume))
}

// Starts the idle period: now, or (`resume`) the one in `idleSince` when there is one, whose attempt is due at once when its 25 minutes are past.
async function armKeepalive($: any, resume: boolean): Promise<void> {
  cancelKeepalive()
  if (keepalivePlan === null) return
  const epoch = keepaliveEpoch
  // a turn running now (a reload found it) arms nothing: its end does
  if ((await read($, turn)).isRunning) return
  const now = await $.clock.now()
  const since = (resume ? await read($, idleSince) : null) ?? now
  await startPeriod($, epoch, since, now)
}

// `since`: when the period began (its attempt is due KEEPALIVE_IDLE_MS on); `now`: the wall clock as the caller read it.
// A cancel while the write ran drops the period.
async function startPeriod($: any, epoch: number, since: number, now: number): Promise<void> {
  if (epoch !== keepaliveEpoch) return
  await update($, idleSince, () => since)
  if (epoch === keepaliveEpoch) waitSlice($, { epoch, dueAt: since + KEEPALIVE_IDLE_MS, deadline: null }, now)
}

// What the wait for one attempt holds: the epoch it belongs to, the wall-clock time the attempt is due (epoch ms), and the last time an attempt
// of this period may start (null until the first attempt starts, which sets it).
type KeepaliveWait = { epoch: number; dueAt: number; deadline: number | null }

// One slice of the wait: at most KEEPALIVE_WAKE_CHECK_MS, after which the wall clock is read again.
function waitSlice($: any, wait: KeepaliveWait, now: number): void {
  const slice = Math.min(KEEPALIVE_WAKE_CHECK_MS, Math.max(0, wait.dueAt - now))
  keepaliveTimer = $.clock.after(slice, () => detach($, 'Plan tab keepalive', keepaliveWake($, wait)))
}

async function keepaliveWake($: any, wait: KeepaliveWait): Promise<void> {
  keepaliveTimer = null
  const now = await $.clock.now()
  if (wait.epoch !== keepaliveEpoch) return
  if (now < wait.dueAt) return waitSlice($, wait, now)
  // an attempt that is long overdue (the computer slept through its time) has the retry window of its own, from when it starts: the network is
  // often still down just after a wake, and a window measured from the period's start would have closed hours ago
  const deadline = wait.deadline ?? (now - wait.dueAt > KEEPALIVE_WAKE_CHECK_MS ? now : wait.dueAt) + KEEPALIVE_RETRY_WINDOW_MS
  await keepaliveAttempt($, wait.epoch, deadline)
}

// What an attempt came to: the pane holds the plan page's tab (it was there, or has been opened again), the session is not on the desktop (nothing to
// keep open), the desktop has no Browser pane server in this session (nothing to look at), or why it failed.
type Fired = { kind: 'checked' } | { kind: 'not-desktop' } | { kind: 'no-browser' } | { kind: 'failed'; why: string }

// One attempt: look at the pane, then decide what comes next. A failure is toasted and retried KEEPALIVE_RETRY_MS later until `deadline`
// (KEEPALIVE_GIVE_UP_MS after the period began, or the end of the retry window of an attempt that woke late), then it gives up, loudly, and starts the next period.
// a look costs no model turn. A session whose tab is held (or opened again) is looked at again an idle period on, the cadence the keepalive
// always had, so a tab the person closes on purpose is not reopened more often than it was; so is a session that is not on the desktop at this
// moment (it may attach later; the surface is read now, not at session start) or has no Browser pane server (the app may add it later; it was told once).
async function keepaliveAttempt($: any, epoch: number, deadline: number): Promise<void> {
  const fired = await fireKeepalive($, () => epoch === keepaliveEpoch)
  const endedAt = await $.clock.now()
  // a cancel (a turn began, the plan ended or moved) while the attempt ran: whatever it found is dropped, nothing is toasted or scheduled
  if (epoch !== keepaliveEpoch) return
  if (fired.kind === 'checked' || fired.kind === 'not-desktop' || fired.kind === 'no-browser') return startPeriod($, epoch, endedAt, endedAt)
  if (endedAt + KEEPALIVE_RETRY_MS > deadline) {
    $.ui.toast(`Plan tab keepalive gave up: ${fired.why}`.slice(0, TOAST_ERROR_MAX))
    // a give-up ends this period only; the next is started here, not left to a turn end that an idle session never has
    return startPeriod($, epoch, endedAt, endedAt)
  }
  $.ui.toast(`Plan tab keepalive failed, trying again: ${fired.why}`.slice(0, TOAST_ERROR_MAX))
  waitSlice($, { epoch, dueAt: endedAt + KEEPALIVE_RETRY_MS, deadline }, endedAt)
}

// one call to the Browser pane's server, through the engine's own connection (relay/browser.ts says why a hook can). null: the session has no
// such server (the engine's own words); a rejection otherwise (a refused or timed-out call) is the caller's failure.
async function browserCall($: any, tool: BrowserTool, args: Record<string, unknown>): Promise<BrowserResult | null> {
  try {
    return (await $.mcp.call(BROWSER_SERVER, tool, args)) as BrowserResult
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/no connected MCP tool/.test(message)) return null
    // auto mode refusing the pane's tool is told in a sentence, not the engine's raw text
    if (classifierRefusal(message) !== null) throw new Error(`${tool}: auto mode refused the call to the Browser pane; allow its tools in /permissions`)
    throw new Error(`${tool}: ${message}`)
  }
}

// the tab guard's reads and writes (relay/browser-guard.ts judges every call to the pane's tools)
function paneGuardEnv($: any): PaneGuardEnv {
  return {
    read: () => read($, browserTabs),
    update: step => update($, browserTabs, step),
    look: async () => {
      const looked = await browserCall($, 'tabs_context', {})
      if (looked === null) throw new Error('the Browser pane has no server in this session')
      return paneState(looked)
    },
  }
}

// a desktop-hosted, plan-connected session whose tool list has no callable Browser pane is never kept alive, and nothing else would say so:
// told once per session, in words that name the consequence. No prompt stands in for the pane (it could not tell whether the tab is missing, so it
// would ask every idle period again).
async function noBrowser($: any): Promise<Fired> {
  let first = false
  await update($, browserMissingTold, cur => {
    first = !cur
    return true
  })
  if (first) $.ui.toast(BROWSER_MISSING_LINE)
  return { kind: 'no-browser' }
}

// Looks at the Browser pane and opens the plan page's tab again when it is missing, with no model turn. `isLive` is checked again before
// the pane is changed. A closed pane is opened by `navigate` itself; an open pane without the tab gets a background tab of its own, so a page the
// person is reading is never navigated away.
async function fireKeepalive($: any, isLive: () => boolean): Promise<Fired> {
  let fired: Fired
  try {
    fired = await lookAtPane($, isLive)
  } catch (error) {
    fired = { kind: 'failed', why: error instanceof Error ? error.message : String(error) }
  }
  return fired
}

async function lookAtPane($: any, isLive: () => boolean): Promise<Fired> {
  if (!(await read($, desktopHosted))) return { kind: 'not-desktop' }
  const plan = (await read($, view)).connected
  // the page named is the one the view holds: a move is followed by a view refresh at once, and the arm that came with the move restarts the period
  if (plan === null) return { kind: 'failed', why: 'the connected plan is not loaded' }
  const page = planUrl(plan)
  try {
    const looked = await browserCall($, 'tabs_context', {})
    if (looked === null) return noBrowser($)
    const pane = paneState(looked)
    if (pane.kind === 'unreadable') return { kind: 'failed', why: pane.why }
    if (pane.kind === 'open' && holdsPlanTab(pane, page)) return { kind: 'checked' }
    if (!isLive()) return { kind: 'checked' }
    let tabId: string | undefined
    if (pane.kind === 'open') {
      const created = await browserCall($, 'tabs_create', {})
      if (created === null) return noBrowser($)
      const failure = failureOf('tabs_create', created)
      if (failure !== null) return { kind: 'failed', why: failure }
      const made = createdTab(created)
      if (made.kind === 'refused') return { kind: 'failed', why: made.why }
      tabId = made.tabId
    }
    const opened = await browserCall($, 'navigate', tabId === undefined ? { url: page } : { url: page, tabId })
    if (opened === null) return noBrowser($)
    const failure = failureOf('navigate', opened)
    return failure === null ? { kind: 'checked' } : { kind: 'failed', why: failure }
  } catch (error) {
    return { kind: 'failed', why: error instanceof Error ? error.message : String(error) }
  }
}

// a turn began after the app has closed the tab (an idle period older than the app's timeout that no attempt answered: the computer
// slept through it and the wake check did not run first). The turn's own end starts the next period, 25 minutes on, so the pane is looked at now
// and the plan page opened again if its tab is missing (no prompt). It follows the plan connection, not the keepalive epoch: the turn's own end
// restarts the period (bumping the epoch) and must not drop it.
async function recheckTab($: any): Promise<void> {
  const plan = keepalivePlan
  const fired = await fireKeepalive($, () => keepalivePlan === plan)
  if (keepalivePlan !== plan || fired.kind !== 'failed') return
  $.ui.toast(`Plan tab re-check failed: ${fired.why}`.slice(0, TOAST_ERROR_MAX))
}

// THE gate for what an ended run (a move to another plan, the process's end) may say: its relay state, the halt that follows from
// it and the line told to the model all come after this write, which does not happen for a dead run (false). The new run owns the state.
async function setRelay($: any, run: RelayRun, phase: RelayState['phase'], detail: string | null): Promise<boolean> {
  if (run.dead) return false
  let changed = false
  await update($, relay, cur => {
    changed = !(cur.phase === phase && cur.detail === detail && cur.planId === run.planId)
    return changed ? { phase, planId: run.planId, detail } : cur
  })
  // the events warning follows the relay's state (a write path, never the draw)
  await noteEventsWarning($)
  // so does the title's connection mark (a stopped relay is a lost connection), on a change only: the relay writes its state every round
  if (changed) requestTitleSync($)
  return true
}

// One failure, stored as the events warning, toasted and told to the session ONCE (the same text is not told again until a wait succeeds).
// `stopped` also halts the relay for this plan until something asks for it again (syncRelay).
async function relayFailed($: any, run: RelayRun, phase: 'retrying' | 'stopped', detail: string, line: string): Promise<void> {
  if (!(await setRelay($, run, phase, detail))) return
  if (phase === 'stopped') relayHalted = { planId: run.planId }
  if (run.told === line) return
  run.told = line
  await tellModel($, line)
}

// An error nothing anticipated stopped the run (the loop's own, or the pump's cursor store): shown in the band and told once.
async function haltRelay($: any, run: RelayRun, err: any): Promise<void> {
  const detail = `the relay hit an error: ${errMessage(err)}`
  await relayFailed($, run, 'stopped', RELAY_ERROR_FIX, stoppedLine(detail, RELAY_ERROR_FIX))
}

async function loadCursor($: any, planId: number | null): Promise<string | null> {
  return cursorFor(await storeOp($, { op: 'get', key: cursorKey(await $.session.id()) }), planId)
}

// The cursor is stored AFTER the event was delivered, under the session id as it is now (a /clear or a resume changes it).
// an event of a plan the session has since left must not write over the new plan's cursor. A delivery outlives the run that polled
// it (a run replaced while its prompt waited), so the gate is the plan the live run serves, not the run that took the event.
async function saveCursor($: any, planId: number | null, cursor: string): Promise<void> {
  if (relayRun === null || relayRun.planId !== planId) return
  await storeOp($, { op: 'set', key: cursorKey(await $.session.id()), value: { planId, cursor, at: await $.clock.now() } })
}

// The store keeps one record per session ever held: the oldest past CURSOR_KEEP go.
async function pruneCursors($: any): Promise<void> {
  const entries: { key: string; at: number }[] = []
  for (const key of await storeOp($, { op: 'keys' })) {
    if (!key.startsWith(CURSOR_PREFIX)) continue
    const rec: any = await storeOp($, { op: 'get', key })
    entries.push({ key, at: typeof rec?.at === 'number' ? rec.at : 0 })
  }
  for (const key of staleCursorKeys(entries)) await storeOp($, { op: 'delete', key })
}

// The courier: the one loop that submits the plugin's prompts. The engine refuses a prompt from anything a still running hook started (prompt.submit, tool.call and the classic hooks), a detached
// task and a timer included, and much of what submits one is started so (the relay itself, by the hook around the model's session_connect). So every prompt is handed to this loop, which no hook started.
// `called` hears that the engine call was made, with `done` settling as the call does: null when the prompt entered, else why it did not.
type SubmitCall = { done: Promise<string | null> }
// `entersTurn`: Claude Code takes a submitted prompt only once the session is idle, so behind a turn that something queued before it starts, the prompt waits that whole turn. One submitted with `wait: false` enters that turn
// after the tool calls under way; with nothing queued it starts the next turn, as any other does.
type SubmitOptions = { entersTurn?: boolean }
const courierPrompts: { line: string; options: SubmitOptions; called: (call: SubmitCall) => void }[] = []
let wakeCourier = (): void => {}
let courierRuns = false

// Submits what it was handed, in order, for as long as this instance of the module lives. `onSessionStart` starts it as that hook ends, and the relay's events wait for it (issueOutbox).
async function runCourier($: any): Promise<void> {
  if (courierRuns) return
  courierRuns = true
  detach($, 'Plan event delivery', issueOutbox($))
  for (;;) {
    for (const { line, options, called } of courierPrompts.splice(0)) called({ done: enterPrompt($, line, options) })
    await new Promise<void>(resolve => (wakeCourier = resolve))
  }
}

// Called by the courier alone.
async function enterPrompt($: any, line: string, { entersTurn = false }: SubmitOptions): Promise<string | null> {
  try {
    const r = await $.prompt.submit(entersTurn ? { text: line, wait: false } : { text: line })
    return typeof r?.drop === 'string' ? notTakenLine(r.drop) : null
  } catch (err: any) {
    return notTakenLine(errMessage(err))
  }
}

// Resolves once the courier has made the engine call.
function handToCourier(line: string, options: SubmitOptions = {}): Promise<SubmitCall> {
  return new Promise(resolve => {
    courierPrompts.push({ line, options, called: resolve })
    wakeCourier()
  })
}

// A prompt that wakes an idle session (or queues behind the running turn, or enters it: `entersTurn`). Null when it entered, else why it did not.
async function submitEvent(line: string, options: SubmitOptions = {}): Promise<string | null> {
  return (await handToCourier(line, options)).done
}

// A note the model reads in the turn that is running. A refused or throwing append is a failure like any other (no silent fallback to
// a prompt): the event is not delivered: it is put back and issued again after the backoff (its cursor was stored when the call was made, so the re-issue stores none).
// An accepted append answers with the uuid its row is stored under: the turn end asks the engine's store about it.
async function appendNote($: any, line: string): Promise<{ failure: string } | { uuid: string }> {
  try {
    const r = await $.session.append(modelRow(line))
    if (typeof r?.deny === 'string') return { failure: notTakenLine(r.deny) }
    if (typeof r?.uuid !== 'string') return { failure: notTakenLine('the engine did not answer the note with its uuid') }
    return { uuid: r.uuid }
  } catch (err: any) {
    return { failure: notTakenLine(errMessage(err)) }
  }
}

// One event into the session, the same `[50 Arms plan event] ...` text as ever, by the shared core's one decision (`useActiveTurn`, worker-core.ts): a non-urgent
// event is a prompt (queued behind a running turn, waking an idle session); an urgent one is a note in a running turn.
// resolves as soon as the engine call has been MADE; `done` settles with the outcome, null when delivered, else the cause. A plugin's
// `$.prompt.submit` settles only when the queued prompt enters the session (after the running turn), so a caller that must not wait for that (the
// relay's pump, relay/outbox.ts) issues the next event while `done` is still out.
async function issueEvent($: any, event: RelayEvent): Promise<SubmitCall> {
  return issueLine($, relayLine(event.text), useActiveTurn(event.urgent, (await read($, turn)).isRunning), event.askCard, event.shownReport)
}

// One line into the session, as a note in the running turn (`asNote`, the core's `useActiveTurn`) or as a prompt. Every line a person's session is shown, but a held nudge (submitHeldNudge), goes through this one note-or-prompt choice, so the report that a line was shown (`shownReport`, the path the record names) starts here, on both paths: a note's once a tool result or a later request carried it, a prompt's once it entered the session. Resolves as soon as the engine call has been made, as `issueEvent` does.
async function issueLine($: any, line: string, asNote: boolean, askCard?: string, shownReport?: string): Promise<SubmitCall> {
  if (asNote) return { done: appendTrackedNote($, line, askCard, shownReport) }
  const call = await handToCourier(line)
  if (shownReport !== undefined) detach($, SHOWN_TASK, call.done.then(failure => (failure === null ? reportShown($, [shownReport]) : undefined)))
  return call
}

// A note into the running turn, and the turn atom told of its uuid (noteAppended): a turn that ends with the note still unread (no request after it carried it)
// sends one prompt that points at it (pointAtNotes), so no note is stranded. The one place a note the turn must read is appended (issueLine, and the resume briefing of a turn that began during its reads).
async function appendTrackedNote($: any, line: string, askCard?: string, shownReport?: string): Promise<string | null> {
  const appended = await appendNote($, line)
  if ('failure' in appended) return appended.failure
  // the note is in the turn from here: a bookkeeping failure after it is a toast, never a failed delivery (a retry would append the note again)
  try {
    // `unread` is set inside the updater, which sees the turn as it is when the write happens
    let unread = null as UnreadNotes | null
    await update($, turn, cur => {
      const noted = noteAppended(cur, appended.uuid, askCard, shownReport)
      unread = noted.unread
      return noted.turn
    })
    if (unread !== null) detach($, 'Telling the session', pointAtNotes($, unread, shownReport === undefined ? [] : [shownReport]))
  } catch (err: any) {
    $.ui.toast(`A note was delivered, but the turn's record failed: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
  }
  return null
}

// notes no request of the turn carried (the turn ended before one did): Claude Code keeps them and adds them beside the next prompt, so
// one prompt (unreadNotesLine) wakes the session and points at them, never repeating their text; none goes when they are only asks of the dispatch queue that are over. Detached from the hook or delivery that
// found them: a prompt the session did not take is a toast (the notes are still in the conversation, read with the next prompt).
// `shownReports`: the reports those notes name, owed once the prompt that carries the notes entered.
async function pointAtNotes($: any, unread: UnreadNotes, shownReports: string[]): Promise<void> {
  if (unread.askCards.length > 0) {
    const endsBefore = mainTurnEnds
    if (!(await isAskStanding($, unread.askCards))) return
    // a turn that began during the read carries the notes beside its own prompt
    if ((await read($, turn)).isRunning || mainTurnEnds !== endsBefore) return
  }
  const failure = await submitEvent(unreadNotesLine(unread.count))
  if (failure !== null) $.ui.toast(`Unread notes: the session was not woken to read them: ${failure}`.slice(0, TOAST_ERROR_MAX))
  else await reportShown($, shownReports)
}

// Whether the ask of the dispatch queue that still stands for the session, as its own row names it (`queue_ask`), is for one of `cards`. A read that fails counts as standing (the session
// is woken for the ask) and is toasted, since nothing else shows it.
async function isAskStanding($: any, cards: string[]): Promise<boolean> {
  const me = await api($, 'GET', '/api/plan-sessions/me')
  const standing = me.ok ? standingAskOf(me.body) : { error: errText(me) }
  if ('card' in standing) return standing.card !== null && cards.includes(standing.card)
  $.ui.toast(`An ask of the dispatch queue could not be checked, so the session is woken for it: ${standing.error}`.slice(0, TOAST_ERROR_MAX))
  return true
}

// the outbox (relay/outbox.ts says why the poll loop does not deliver). The records of one answer are queued in the order the server sent them
// and issued to the session strictly in that order (only the head of the outbox is issued), each as soon as the one before it has been ISSUED (a prompt queued
// behind a running turn is out, and must not hold the next event: an urgent note behind it is for the running turn). A refused event goes back to its place and
// holds the events behind it until its backoff ends: a refusal hits every event alike, so nothing is lost by waiting, and no event overtakes an earlier one.
// An event is DELIVERED when its engine call is made, not when the call's promise settles: the engine keeps a queued prompt across a reload (relay/outbox.ts),
// while the promise the old module instance awaited is lost with it (whether the promise of a prompt merged into a queued turn settles is not measured), so
// waiting for it re-sent the whole backlog at every reload. At the call the event's cursor is stored as the resume cursor (in order: events are issued in order)
// and the event leaves the outbox and the atom. The instance that made the call watches its outcome (`settleOutbox`): a refusal puts the event back and issues it
// again after the backoff, and the band says so. The poll acknowledges a taken event to the server (which then drops it), so every queued event is also written to the
// `relayOutbox` atom BEFORE the poll that carries its cursor, and removed from it once called for: a reload of this module (which empties `outbox`) finds
// the ones not yet called for there and issues them (`restoreOutbox`). Delivered means handed over, not acknowledged: the one window left is a reload between the
// engine call and the end of the atom write that follows the cursor store, where the event is repeated. An event that asks to be acknowledged (`acks`) is sent again by the dashboard until the session acknowledges it,
// which covers Claude Code exiting while the prompt is still queued; `ackInFlight` lets a re-send of one the session already holds be dropped while its turn runs (relay/outbox.ts).
// `queueEvents` and `restoreOutbox` are idempotent; `issueOutbox` is single-flight (whoever queues or starts a run calls it).
let outboxIssuing = false
// the cause of the delivery failure being retried, null when none: the poll's own success must not draw over it (handleAnswer)
let outboxFailure: string | null = null
// the delivery failure last told to the session, forgotten only when a delivery works: an event issued again is called for, not delivered, and told afresh at each retry it repeated one sentence.
// Apart from the run's own `told`, which a wait that answers clears.
let deliveryTold: { planId: number | null; failure: string } | null = null
// refusals seen in a row, one per refused event (a delivery that works resets it): the backoff of the next re-issue steps once per refusal, so a burst of
// refused events backs off faster than a lone one
let outboxRefusals = 0
// the last sequence number given to a queued event: the order the server sent them in, which a put-back event goes back to (relay/outbox.ts)
let outboxSeq = 0
// the stall watch's look at the head of the outbox: since when it has been the head, and whether its delay was told
let headWatch: HeadWatch | null = null

// A host call of the outbox that did not answer in RELAY_CALL_MS: the awaited call may still settle later, and nothing waits on it any more.
class HostCallTimeout extends Error {}

// Every host call the outbox awaits while issuing or settling an event (state reads and writes, the clock, the model note, the dashboard) is bounded: a call that never
// settled used to hold the head of the outbox for good (the pump's single flight, or the hold that only the end of a settle's awaits lifts), and nothing said so.
async function hostCall<T>($: any, what: string, call: Promise<T>): Promise<T> {
  let cancel = () => {}
  const timedOut = new Promise<never>((_, reject) => {
    const timer = $.clock.after(RELAY_CALL_MS, () => reject(new HostCallTimeout(`${what} did not answer in ${RELAY_CALL_MS / 1000} s`)))
    cancel = () => timer.cancel()
  })
  try {
    return await Promise.race([call, timedOut])
  } finally {
    cancel()
  }
}

// One bookkeeping step after a refusal: bounded, and a failure of it (a timeout, a refused write) is shown and goes no further, so the held head is always released by the backoff.
async function settleStep($: any, what: string, call: () => Promise<unknown>): Promise<void> {
  try {
    await hostCall($, what, call())
  } catch (err: any) {
    $.ui.toast(`Plan event delivery: ${err instanceof HostCallTimeout ? errMessage(err) : `${what} failed: ${errMessage(err)}`}`.slice(0, TOAST_ERROR_MAX))
  }
}

// A head whose issue never got as far as the engine call failed on a host call that did not answer: it is held for the backoff like a refused one, with the call as the reason, and issued again.
function holdTimedOutHead($: any, head: Queued, why: string): void {
  head.held = true
  head.why = why
  head.heldAt = head.triedAt
  outboxRefusals++
  $.ui.toast(`Plan event delivery: ${why}`.slice(0, TOAST_ERROR_MAX))
  detach($, 'Plan event delivery', releaseHeld($, head, backoffMs(outboxRefusals)))
}

async function releaseHeld($: any, held: Queued, waitMs: number): Promise<void> {
  await $.clock.sleep(waitMs)
  releaseHeldNow($, held)
}

async function queueEvents($: any, run: RelayRun, events: RelayEvent[]): Promise<void> {
  for (const event of events) outbox.push({ planId: run.planId, seq: ++outboxSeq, event, held: false })
  // the copy first: the next poll presents these cursors, and the server drops what they cover
  await persistOutbox($)
  detach($, 'Plan event delivery', issueOutbox($))
}

// The atom holds exactly what `outbox` holds; every change to `outbox` is followed by this write.
async function persistOutbox($: any): Promise<void> {
  // the snapshot is taken inside the update, so overlapping saves each write what `outbox` holds when they run, never an older copy
  await update($, relayOutbox, () => toPending(outbox))
}

// A run's start: a reloaded module has an empty outbox, so what the atom kept for this plan is the outbox again (another plan's events are dropped, as a
// move drops them). Then whatever waits is issued: the run that polls on from its newest cursor never asks the server for it again.
async function restoreOutbox($: any, run: RelayRun): Promise<void> {
  const saved = fromPending(await read($, relayOutbox), run.planId, outboxSeq + 1)
  if (outbox.length === 0) {
    outbox = saved
    outboxSeq += saved.length
  }
  await persistOutbox($)
  if (outbox.length > 0) detach($, 'Plan event delivery', issueOutbox($))
}

// The delivered tail of the head event (issued, or dropped as a re-send): the cursor first, then the atom (a reload between the two repeats this event, where the other
// order would lose the resume point); a delivery that leaves no put-back event waiting ends the retrying state here, not only when its own outcome settles (a re-issued
// put-back may never settle).
async function markDelivered($: any, next: Queued): Promise<void> {
  if (next.again !== true) await saveCursor($, next.planId, next.event.cursor)
  const at = outbox.indexOf(next)
  if (at >= 0) outbox.splice(at, 1)
  await persistOutbox($)
  if (!outbox.some(q => q.again === true)) await clearRetrying($, next.planId)
}

async function issueOutbox($: any): Promise<void> {
  if (outboxIssuing) return
  outboxIssuing = true
  try {
    for (;;) {
      // strictly in order: only the head goes, and a head that waits out its backoff holds everything behind it
      const next = outbox[0]
      // no live run on that plan: the events wait for a run that serves it (startRelay starts this again); so they do for the courier while it has not started (runCourier starts this again),
      // since an event handed to it before then would time out here, be issued again and enter twice
      if (next === undefined || !courierRuns || next.held || relayRun === null || relayRun.planId !== next.planId) return
      // the engine call of this event is made (the event is delivered): a host call that fails to answer after it is a toast, never a second issue of the event
      let called = false
      let outcome: Promise<string | null> | null = null
      try {
        next.triedAt = await hostCall($, 'reading the clock', Promise.resolve($.clock.now()))
        // meant only for an idle session: it leaves the stream here (the events behind it go on) and is judged once the session has stayed idle (lookAtHeldNudge)
        if (next.event.idleOnly) {
          await hostCall($, 'holding the nudge', holdNudge($, next))
          if (outbox.includes(next)) await hostCall($, 'storing the delivered event', markDelivered($, next))
          continue
        }
        // the dispatch queue's ask to a ready agent: it leaves the stream here as well, and is judged once the session is idle (lookAtHeldAsk). An urgent ask, to hold a card beside other work, is for the running turn
        if (next.event.askCard !== undefined && !next.event.urgent) {
          await hostCall($, 'holding the ask', holdAsk($, next, next.event.askCard))
          if (outbox.includes(next)) await hostCall($, 'storing the delivered event', markDelivered($, next))
          continue
        }
        // a re-send of an event the session already holds, while its turn runs, is delivered in effect (its cursor moves, it leaves the outbox) but not issued again
        // (a record that asks for no acknowledgement, the common case, reads nothing and awaits nothing extra)
        const asks = next.event.acks.length > 0
        const resend = asks && shouldDropResend(next.event.acks, await hostCall($, 'reading the acknowledgements in flight', read($, ackInFlight)), (await hostCall($, 'reading the turn', read($, turn))).isRunning)
        if (resend) {
          if (outbox.includes(next)) await hostCall($, 'storing the delivered event', markDelivered($, next))
          continue
        }
        const issued = await hostCall($, 'reading the turn', issueEvent($, next.event))
        called = true
        // the outcome gets its rejection handler at once, before anything awaits (the in-flight record and the cursor store below), so a rejection is never unhandled
        outcome = issued.done.catch((err: any) => notTakenLine(errMessage(err)))
        if (asks) await hostCall($, 'recording the event in flight', update($, ackInFlight, cur => markInFlight(cur, next.event.acks)))
        // a move to another plan dropped it while the call was made: it is no longer this module's to deliver
        if (!outbox.includes(next)) continue
        await hostCall($, 'storing the delivered event', markDelivered($, next))
        detach($, 'Plan event delivery', settleOutbox($, next, outcome))
      } catch (err: any) {
        if (!(err instanceof HostCallTimeout)) throw err
        if (!called) {
          if (!outbox.includes(next)) continue
          // nothing reached the engine: the head waits out the backoff and is issued again, and the pump is free (the events behind it wait their turn, in order)
          holdTimedOutHead($, next, err.message)
          return
        }
        // the engine has the event: it leaves the outbox here (the atom and the cursor catch up at the next write; a reload before then repeats it, as it does for a delivery cut short),
        // and its outcome is still watched
        if (outbox.includes(next)) outbox.splice(outbox.indexOf(next), 1)
        $.ui.toast(`Plan event delivery: ${err.message}; the event was issued`.slice(0, TOAST_ERROR_MAX))
        if (outcome !== null) detach($, 'Plan event delivery', settleOutbox($, next, outcome))
      }
    }
  } catch (err: any) {
    // the cursor store failing is the loop's own kind of error (an unexpected one): the relay stops for the plan, never restarted behind the person's back
    const run = relayRun
    if (run !== null) {
      await haltRelay($, run, err)
      stopRelay()
    }
  } finally {
    outboxIssuing = false
  }
}

// Whether the relay's last wait ended with the session idle and neither a turn started nor a nudge was held nor an event came since: the wait that ends next was idle throughout. A reload starts it again.
let idleSinceLastWait = false

async function holdNudge($: any, next: Queued): Promise<void> {
  idleSinceLastWait = false
  const holds = await roleKeyNow($)
  const now = await $.clock.now()
  // the calls before this process's first are not known, so one can have been made just now
  const lastCallAt = (await read($, lastModelCallAt)) ?? now
  await update($, heldNudge, () => ({ planId: next.planId, text: next.event.text, holds, countsFrom: Math.max(now, lastCallAt + COUNTED_AGAIN_MS), ...(next.event.shownReport === undefined ? {} : { shownReport: next.event.shownReport }) }))
}

// The session worked while the nudge was held, so what it says is outdated: the dashboard decides a new one by itself once the session has stopped again. It does so for a held queued job only after a
// call it counted since the nudge, and it counts a session's calls at most once a minute, so only a call it is sure to have counted drops the nudge: any other leaves it to be judged as before.
async function dropOutdatedNudge($: any, e: any, startedAt: number, isAccepted: boolean): Promise<void> {
  const answeredAt = await $.clock.now()
  await update($, lastModelCallAt, () => answeredAt)
  if (isCountedCall(e, isAccepted)) await update($, heldNudge, cur => (cur !== null && startedAt >= cur.countsFrom ? null : cur))
}

// Anything of the session at work besides its main turn: a sub-agent (one that stopped to wait for work of its own counts until its finish, `outlivesTurn`) or a background command young enough
// to count (COMMAND_COUNTS_MS).
async function isWorkRunning($: any): Promise<boolean> {
  if ((await read($, runningAgents)).length > 0) return true
  const now = await $.clock.now()
  return Object.values(await read($, shellStarts)).some(start => now - start.startedAt < COMMAND_COUNTS_MS)
}

// The held nudge (an idle-only record: a nudge that says nothing of the session is running), looked at as a wait of the relay ends with no event, and judged by the shared
// core's `idleOnlyStep` (worker-core.ts). Claude Code queues a submitted prompt behind a running turn, and neither can the plugin look at it again there nor does its own
// prompt hook hear it, so the record is judged before it is submitted:
//   wait    -> a turn runs, or no whole wait has passed yet in which the session stayed idle: a prompt already queued as the turn ended enters
//              only after the relay's first short wait (relay/config.ts) and would start a turn ahead of the record
//   drop    -> the session is idle and a sub-agent or a background command of it counts as running (isWorkRunning): the record is untrue; the dashboard decides a new one after the session's next call
//   deliver -> the session is idle and nothing of it counts as running
// It stays in `heldNudge` until its prompt is submitted (submitHeldNudge), so a call the session makes meanwhile still drops it.
async function lookAtHeldNudge($: any, run: RelayRun): Promise<void> {
  const held = await read($, heldNudge)
  if (held === null) return
  const isTurnRunning = (await read($, turn)).isRunning
  const isWorking = await isWorkRunning($)
  const step = idleOnlyStep({ isTurnRunning, wasIdleForAWait: idleSinceLastWait, isWorkRunning: isWorking })
  if (step === 'wait') {
    idleSinceLastWait = !isTurnRunning
    return
  }
  idleSinceLastWait = false
  // a move to another plan leaves the nudge of the one before behind, as it does the outbox's events
  if (step === 'deliver' && held.planId === run.planId) detach($, 'Plan event delivery', submitHeldNudge($, held))
  else await takeHeldNudge($, held)
}

// Takes `nudge` out of `heldNudge`; false when it is no longer the one held (the session's call dropped it, or a newer one came), so nothing submits a nudge twice.
async function takeHeldNudge($: any, nudge: HeldNudge): Promise<boolean> {
  let isTaken = false
  await update($, heldNudge, cur => {
    isTaken = cur !== null && cur.text === nudge.text && cur.countsFrom === nudge.countsFrom && cur.shownReport === nudge.shownReport
    return isTaken ? null : cur
  })
  return isTaken
}

async function submitHeldNudge($: any, nudge: HeldNudge): Promise<void> {
  // the record names the job the session held as it came, and the session can have let go of it since (a give-back, a leave, the clear that ended it), the record carried across a /clear with the
  // rest of the state: the dashboard's row, read now, decides. A read that does not answer keeps it for the next idle wait; a session that no longer holds what it held drops it
  const now = await sessionPlan($)
  if (now.kind === 'unreachable') return
  if (now.kind === 'failed') return $.ui.toast(`Nudge not delivered, tried again: ${now.reason}`.slice(0, TOAST_ERROR_MAX))
  const isStillHeld = 'roleKey' in now && now.roleKey !== 'none' && now.roleKey === nudge.holds
  // a turn that began during the read would put the prompt behind it, out of the plugin's reach: the nudge waits for that turn's end and is judged again
  if (isStillHeld && (await read($, turn)).isRunning) return
  if (!(await takeHeldNudge($, nudge)) || !isStillHeld) return
  const line = relayLine(nudge.text)
  // listened for before the prompt is submitted: the session can raise the turn's start before the submit settles
  const begun = nudge.shownReport === undefined ? null : listenForNudgeTurn(line)
  const failure = await submitEvent(line)
  if (failure === null && begun !== null) await reportShownAfterTurnStart($, nudge.shownReport!, begun.startTried)
  begun?.stop()
  if (failure === null) return
  await update($, heldNudge, cur => cur ?? nudge)
  // a Stop refuses every plugin prompt until the person writes: their own doing, and nothing to tell
  if (!heldForInput(failure)) $.ui.toast(`Nudge not delivered, tried again: ${failure}`.slice(0, TOAST_ERROR_MAX))
}

// The nudges handed to the session whose turn's start has not been reported yet: the prompt's line, and what hears that the plugin tried to report the start of the turn it began.
type NudgeTurn = { line: string; startTried: () => void }
let nudgeTurns: NudgeTurn[] = []

function listenForNudgeTurn(line: string): { startTried: Promise<void>; stop: () => void } {
  let startTried = () => {}
  const tried = new Promise<void>(resolve => (startTried = resolve))
  const listening: NudgeTurn = { line, startTried }
  nudgeTurns.push(listening)
  return { startTried: tried, stop: () => void (nudgeTurns = nudgeTurns.filter(n => n !== listening)) }
}

// The nudges the main turn that begins with `text` was begun by (a turn can begin from several queued prompts put together), taken off the list.
function nudgesBegunBy(text: string): NudgeTurn[] {
  const begun = nudgeTurns.filter(n => text.includes(n.line))
  nudgeTurns = nudgeTurns.filter(n => !begun.includes(n))
  return begun
}

// Whether a wait of the relay, a short one included, has ended with an ask held and the session idle, and no turn started since: a prompt queued ahead of the ask has had the time to start its turn.
let askSawIdle = false

async function holdAsk($: any, next: Queued, card: string): Promise<void> {
  askSawIdle = false
  await update($, heldAsk, () => ({ planId: next.planId, cursor: next.event.cursor, text: next.event.text, card }))
  // an ask stands for about a minute, so an idle session does not sit out a long wait first; a running turn's end shortens the waits itself
  if (!(await read($, turn)).isRunning) shortenWaits()
}

// The held ask, looked at as a wait of the relay ends with no event. True while one is held.
async function lookAtHeldAsk($: any, run: RelayRun): Promise<boolean> {
  const held = await read($, heldAsk)
  if (held === null) return false
  if (held.planId !== run.planId) {
    // the session has moved onto a plan, or off one, since
    await takeHeldAsk($, held)
    return false
  }
  const isIdle = !(await read($, turn)).isRunning
  if (isIdle && askSawIdle) detach($, 'Plan event delivery', submitHeldAsk($, held))
  askSawIdle = isIdle
  return true
}

// Takes `ask` out of `heldAsk`; false when it is no longer the one held, so nothing submits an ask twice.
async function takeHeldAsk($: any, ask: HeldAsk): Promise<boolean> {
  let isTaken = false
  await update($, heldAsk, cur => {
    isTaken = cur !== null && cur.cursor === ask.cursor
    return isTaken ? null : cur
  })
  return isTaken
}

async function submitHeldAsk($: any, ask: HeldAsk): Promise<void> {
  const notDelivered = (why: string) => $.ui.toast(`Queued work not delivered, tried again: ${why}`.slice(0, TOAST_ERROR_MAX))
  // a read that does not answer keeps the ask for the next wait
  const now = await sessionPlan($)
  if (now.kind === 'unreachable') return
  if (now.kind === 'failed') return notDelivered(now.reason)
  const standing = now.kind === 'not-connected' && now.roleKey === 'none' ? standingAskOf(now.me) : { card: null }
  if ('error' in standing) return notDelivered(`bad_response: ${standing.error}`)
  const stands = standing.card === ask.card
  // a turn that began during the read would keep the prompt until it ends, out of the plugin's reach: the ask waits for that end and is judged again
  if (stands && (await read($, turn)).isRunning) return
  if (!(await takeHeldAsk($, ask)) || !stands) return
  const failure = await submitEvent(relayLine(ask.text))
  if (failure === null) return
  await update($, heldAsk, cur => cur ?? ask)
  // a Stop refuses every plugin prompt until the person writes: their own doing, and nothing to tell
  if (!heldForInput(failure)) notDelivered(failure)
}

// The retrying state of an outbox failure clears once no put-back event waits. A delivery's call does this too, not only its settle: a re-issued put-back
// whose submit never settles would otherwise hold the state for good. The band goes back to streaming only when the outbox had a failure to clear.
async function clearRetrying($: any, planId: number | null): Promise<void> {
  if (outboxFailure === null) return
  // events held by a Stop clear only when a delivery settles (settleOutbox): a re-issue the engine drops again would otherwise flip the state off and back
  // on at every retry, a toast each time
  if ((await read($, relay)).phase === 'held') return
  outboxFailure = null
  const live = relayRun !== null && relayRun.planId === planId ? relayRun : null
  if (live !== null) await setRelay($, live, 'streaming', null)
}

async function deliveryFailed($: any, run: RelayRun, failure: string): Promise<void> {
  if (!(await setRelay($, run, 'retrying', failure))) return
  if (deliveryTold?.planId === run.planId && deliveryTold.failure === failure) return
  deliveryTold = { planId: run.planId, failure }
  await tellModel($, delayedLine(failure))
}

// How a delivery that was called for ended, seen by the module instance that made the call (a reload loses this watch, and the engine's queue keeps
// the prompt). Delivered: the retrying state clears once no put-back event waits. Refused (`drop`, a throw, a refused note, a rejected call): the event goes back at its place in the original order
// (`seq`), in the outbox and the atom, is held for the backoff, and is issued again (only the head is ever issued, so nothing behind it goes first); its cursor was stored at the
// first call, so it stores none.
async function settleOutbox($: any, event: Queued, outcome: Promise<string | null>): Promise<void> {
  // `outcome` never rejects: issueOutbox turned a rejection into its failure line at the call
  const failure = await outcome
  const live = relayRun !== null && relayRun.planId === event.planId ? relayRun : null
  if (failure === null) {
    // a late success says nothing about an event that is still put back
    if (outbox.some(q => q.again === true)) return
    outboxRefusals = 0
    outboxFailure = null
    deliveryTold = null
    if (live !== null) await setRelay($, live, 'streaming', null)
    await settleStep($, 'reporting the relay hold cleared', () => clearRelayHold($))
    return
  }
  // a run on another plan has left this event behind with its plan
  if (relayRun !== null && relayRun.planId !== event.planId) return
  outboxFailure = failure
  outboxRefusals++
  // the refused event goes back, held, with its reason, before anything is awaited: from here the backoff alone lifts the hold (every step below is bounded and a
  // failure of one is shown and goes no further, so none can leave the head held, as an await that never returned or threw once did)
  const held: Queued = { ...event, again: true, held: true, why: failure, heldAt: undefined }
  putBack(outbox, held)
  const backoff = $.clock.sleep(backoffMs(outboxRefusals))
  await settleStep($, 'reading the clock', async () => void (held.heldAt = await $.clock.now()))
  // the refused event never reached the session, so it is not an event the session holds
  if (event.event.acks.length > 0) await settleStep($, 'clearing the acknowledgements in flight', () => update($, ackInFlight, cur => clearInFlight(cur, event.event.acks.map(a => a.eventId))))
  await settleStep($, 'storing the outbox', () => persistOutbox($))
  // a Stop holds every plugin prompt until the person sends a message: shown to the person once (toast and band), never told to the model, which
  // reads nothing until then and would get each repeat at once when it resumes
  if (live !== null && heldForInput(failure)) await settleStep($, 'showing the held events', () => setRelay($, live, 'held', HELD_FOR_INPUT_NOTICE))
  else if (live !== null) await settleStep($, 'telling the session the events are delayed', () => deliveryFailed($, live, failure))
  // the dashboard is told the session waits for its person (every refusal renews the count; the log of each refused retry is these reports)
  // detached: a refused or hung report must never delay the backoff that lifts the hold (the event's re-delivery)
  if (heldForInput(failure)) detach($, 'Relay hold report', reportRelayHold($))
  // a session held by a person's Stop can take no work, so it must not wait on the list
  if (heldForInput(failure)) await settleStep($, 'taking the session off the ready list', async () => {
    if ((await read($, readyLoop)) !== null) await leaveReady($, READY_STOPPED, true)
  })
  await backoff
  releaseHeldNow($, held)
}

// when this hold began (its first refusal), null while the relay is not held for input. Sent with every report so the dashboard keeps the start.
let relayHoldSince: number | null = null

async function reportRelayHold($: any): Promise<void> {
  const now = await $.clock.now()
  relayHoldSince ??= now
  await report($, 'relay hold', 'PUT', RELAY_HOLD_PATH, relayHoldBody(relayHoldSince, outbox.length))
}

async function clearRelayHold($: any): Promise<void> {
  if (relayHoldSince === null) return
  relayHoldSince = null
  await report($, 'relay hold', 'PUT', RELAY_HOLD_PATH, relayHoldClearBody())
}

// The hold of a put-back event ends: it is issued again (a move to another plan dropped it while it waited, then nothing is left to issue).
function releaseHeldNow($: any, held: Queued): void {
  if (!outbox.includes(held)) return
  held.held = false
  detach($, 'Plan event delivery', issueOutbox($))
}

// The head of the outbox, looked at by the stall watch's tick: a hold past its backoff is lifted, and a head undelivered for OUTBOX_DELAY_MS is told to the person and
// the session once, with how long it waited, what it waits on (the refusal, or the host call that timed out) and when it was last tried. Synchronous and detached from every host
// call, so no stuck call can stop it. A tick that is the machine waking counts nothing (the wall clock moved while no timer did).
function checkOutboxHead($: any, run: RelayRun | null, now: number, woke: boolean): void {
  const head = outbox[0]
  if (run === null || woke || head === undefined || head.planId !== run.planId) {
    headWatch = null
    return
  }
  headWatch = watchHead(headWatch, head, now)
  if (headWatch === null) return
  if (holdOverran(head, now, OUTBOX_HELD_MAX_MS)) {
    $.ui.toast(`Plan event delivery: the wait before trying the oldest event again never ended; trying it now`.slice(0, TOAST_ERROR_MAX))
    releaseHeldNow($, head)
  }
  const delay = headDelay(headWatch, head, now, OUTBOX_DELAY_MS)
  if (delay === null) return
  headWatch = { ...headWatch, told: true }
  $.ui.toast(`Plan ${headDelayedNotice(delay.waitedSeconds, delay.why, delay.triedAgoSeconds)}`.slice(0, TOAST_ERROR_MAX))
  // a session a Stop holds reads nothing until the person types: the band and the toast tell them (settleOutbox), the model gets no note
  if (!heldForInput(delay.why)) detach($, 'Telling the session', tellModel($, headDelayedLine(delay.waitedSeconds, delay.why, delay.triedAgoSeconds)))
}

// the stall watch, every RELAY_STALL_CHECK_MS. A loop that has made no step for RELAY_STALL_MS is awaiting a call that never settles (the poll,
// the cursor store, the plan read): nothing it could say reaches anyone, so the watch tells the person (a toast) and the session (a note, detached: the
// note's own call is one of the things that may be stuck), then starts the relay again. Events waiting in the outbox survive the restart (the outbox).
async function checkRelayStall($: any): Promise<void> {
  const run = relayRun
  const now = await $.clock.now()
  // the clock is the wall clock, which keeps running while the machine sleeps and the loop's call cannot answer: a tick that is itself far later than its
  // interval is the machine waking, and judging it would report a stall nobody had. The watch starts counting again from here.
  const woke = isLateTick(now, stallTickAt, RELAY_STALL_CHECK_MS)
  stallTickAt = now
  checkOutboxHead($, run, now, woke)
  if (run === null) {
    stallSeen = null
    return
  }
  if (woke || stallSeen === null || stallSeen.run !== run) {
    stallSeen = { run, since: now }
    return
  }
  if (relayRun !== run || !isStalled(now, run.beat, stallSeen.since, RELAY_STALL_MS)) return
  const seconds = Math.round((now - Math.max(run.beat, stallSeen.since)) / 1000)
  stallSeen = null
  $.ui.toast(stalledNotice(seconds).slice(0, TOAST_ERROR_MAX))
  detach($, 'Telling the session', tellModel($, stalledLine(seconds)))
  stopRelay()
  startRelay($, run.planId)
}

// What the evidence (a failed wait with the plugin server's tools listed but not the relay's: what a session whose key was lost is served) comes to. It is
// judged only after TOOL_GONE_AFTER_FAILURES of them in a row spanning TOOL_GONE_AFTER_MS: with the backoff that is the 4th failure (3 counted, the 8 s passed). Then the
// dashboard is asked afresh, because the list is dynamic: it lags a sign-in or a grant, and shrinks to the bootstrap tools at a key loss.
//   null: the session is signed in and still on this run's plan, or the dashboard could not say: the run retries.
//   signed-out: the session is signed out, or on another plan or none: this run has nothing to serve, so it ends the way the real signed-out
//   answer ends it (off, halted for this plan, nothing told) instead of retrying for good.
async function toolGoneVerdict($: any, run: RelayRun): Promise<WaitAnswer | null> {
  const now = await $.clock.now()
  run.toolGone = run.toolGone === null ? { count: 1, since: now } : { count: run.toolGone.count + 1, since: run.toolGone.since }
  if (run.toolGone.count < TOOL_GONE_AFTER_FAILURES || now - run.toolGone.since < TOOL_GONE_AFTER_MS) return null
  const plan = await sessionPlan($)
  if (plan.kind === 'failed' || plan.kind === 'unreachable') return null
  // a run on no plan is still this run's while the session is on no plan
  const same = run.planId === null ? plan.kind === 'not-connected' : plan.kind === 'connected' && plan.planId === run.planId
  return same ? null : { kind: 'signed-out' }
}

// The main turn ended: the relay's open wait would keep every message in Claude Code's queue (relay/config.ts TURN_END_WAIT_MS says why), so it is given up for short ones.
function shortenWaits(): void {
  if (relayRun === null) return
  relayRun.shortWaits = TURN_END_WAITS
  relayRun.endWait?.()
}

// One wait of the loop: the folder the session stands in is read at each call, since the session moves into another folder while this loop runs on. Null: the wait was given up as the main turn ended
// (or the run ended in the pause); the next one, short and with the same cursor, ends it on the server and is answered whatever it would have been.
async function waitForEvents($: any, run: RelayRun, cursor: string | null): Promise<WaitAnswer | null> {
  if (run.isShort) await $.clock.sleep(QUEUE_PAUSE_MS)
  if (run.dead) return null
  const path = await read($, transcript)
  try {
    const root = String(await $.session.root())
    // nothing is awaited from here to the call: a turn that ends before it makes this wait short, one that ends after it gives this wait up
    run.isShort = run.shortWaits > 0
    if (run.isShort) run.shortWaits--
    const isGivenUp = new Promise<'given up'>(resolve => (run.endWait = () => resolve('given up')))
    const answer = $.mcp.call(SERVER, RELAY_TOOL, waitArgs(run.planId, cursor, path, root, run.isShort ? TURN_END_WAIT_MS : WAIT_MS))
    // a wait given up can still fail, and nobody hears it: the one that follows it says the same
    answer.catch(() => {})
    const first = await Promise.race([answer, isGivenUp])
    if (first === 'given up') return null
    const got = readWaitAnswer(first)
    run.toolGone = null
    return got
  } catch (err: any) {
    const message = errMessage(err)
    // the server's tools listed without the relay's: the evidence above
    const own = isServerNotConnected(message) ? await ownToolNames($, SERVER) : null
    const gone = own !== null && own.length > 0 && !own.includes(toolName(RELAY_TOOL))
    if (!gone) {
      run.toolGone = null
      return classifyText(message)
    }
    return (await toolGoneVerdict($, run)) ?? classifyText(message)
  } finally {
    run.endWait = null
  }
}

// What one answer to a wait asks of the loop: `again` (the next wait, at once), `retry` (the next wait after the backoff: the answer or its
// delivery failed) or `end` (signed out, or the server said it cannot go on). `cursor` is the loop's, moved by the events delivered.
type Handled = { next: 'again' | 'retry' | 'end'; cursor: string | null }

async function handleAnswer($: any, run: RelayRun, got: WaitAnswer, cursor: string | null, startedAt: number): Promise<Handled> {
  if (got.kind === 'events') {
    // an ended run takes nothing (its events are the new run's to ask for)
    if (run.dead) return { next: 'end', cursor }
    // the events are queued, never delivered here; the poll goes on at once from the newest cursor taken
    // a wait answered, so the calls are allowed again: a blocked view is replaced by a real load
    if ((await read($, view)).phase === 'blocked') detach($, 'Plan refresh', refresh($, true))
    await queueEvents($, run, got.events)
    if (got.events.length > 0) idleSinceLastWait = false
    else if (outbox.length === 0) {
      const holdsAsk = await lookAtHeldAsk($, run)
      // a short wait as a turn ends is no whole wait of idleness
      if (!holdsAsk && !run.isShort) await lookAtHeldNudge($, run)
    }
    const last = got.events[got.events.length - 1]
    // the refresh is detached: the environment going away under it is not a failure
    if (last !== undefined) detach($, 'Plan refresh', refresh($, true))
    run.told = null
    // a delivery being retried keeps the band's retrying state: a poll that works says nothing about it
    if (outboxFailure === null) await setRelay($, run, 'streaming', null)
    // a server that answers an empty list at once is not a wait: sleep the rest of the round
    const took = (await $.clock.now()) - startedAt
    if (last === undefined && took < MIN_ROUND_MS) await $.clock.sleep(MIN_ROUND_MS - took)
    return { next: 'again', cursor: last === undefined ? cursor : last.cursor }
  }
  if (got.kind === 'signed-out') {
    // the band already says it (and offer Sign in unless a person revoked the key): nothing more is told
    if (await setRelay($, run, 'off', null)) relayHalted = { planId: run.planId }
    return { next: 'end', cursor }
  }
  if (got.kind === 'refused') {
    // the person sees the sentence and fix; the session is told once with the engine's words. Retried on the backoff: it resumes once the calls are allowed.
    await relayFailed($, run, 'retrying', BLOCKED_LINE, refusedLine(got.detail, got.fix))
    return { next: 'retry', cursor }
  }
  if (got.kind === 'stopped') {
    // what follows can ask the server again, each read with a time limit of its own: the stall watch counts from here
    run.beat = await $.clock.now()
    const stop = got.reason === MCP_OUTDATED_REASON ? await stoppedForUpdate($, run, got) : 'other'
    if (stop === 'updates') return { next: 'end', cursor }
    if (stop === 'unread') {
      await relayFailed($, run, 'retrying', STOP_UNREAD, delayedLine(STOP_UNREAD))
      return { next: 'retry', cursor }
    }
    const fix = got.reason !== null && SERVER_RESTART_REASONS.includes(got.reason) ? await fixNow($, got.fix) : got.fix
    await relayFailed($, run, 'stopped', fix, stoppedLine(got.detail, fix))
    return { next: 'end', cursor }
  }
  await relayFailed($, run, 'retrying', got.message, delayedLine(got.message))
  return { next: 'retry', cursor }
}

async function relayLoop($: any, run: RelayRun): Promise<void> {
  let failures = 0
  // this run has had no answer yet, or none since its last failure
  let silent = true
  try {
    // the run's first word comes before any await of its own: until then the band would still show the state the last run of this plan left
    await setRelay($, run, 'streaming', null)
    // housekeeping events do not depend on: never awaited, and a failure of it is a toast
    detach($, "Cleaning up old sessions' event cursors", pruneCursors($))
    try {
      await restoreOutbox($, run)
    } catch (err: any) {
      // a queued event not in the shape this plugin stores: a fault, never a default. The relay stops with the remedy.
      if (!(err instanceof StalePendingError)) throw err
      const fix = await fixNow($, STALE_PENDING_FIX)
      await relayFailed($, run, 'stopped', fix, stoppedLine(`${STALE_PENDING_DETAIL} (${err.message})`, fix))
      return
    }
    // on from the newest event still waiting in the outbox (a run replacing a stuck one, or a reloaded module), else from the stored cursor
    let cursor = pollCursor(outbox, run.planId, await loadCursor($, run.planId))
    let keyedBy = await $.session.id()
    // the loop ends with its run; what a late answer would say is gated in setRelay and handleAnswer
    while (!run.dead) {
      const startedAt = await $.clock.now()
      run.beat = startedAt
      const got = await waitForEvents($, run, cursor)
      if (got === null) continue
      // a /clear or a resume gives the process another session id: the stored cursor (the last DELIVERED event's, not the polled one) moves with it
      const sid = await $.session.id()
      if (sid !== keyedBy) {
        const stored = await storeOp($, { op: 'get', key: cursorKey(keyedBy) })
        keyedBy = sid
        const delivered = cursorFor(stored, run.planId)
        if (delivered !== null) await saveCursor($, run.planId, delivered)
      }
      const handled = await handleAnswer($, run, got, cursor, startedAt)
      cursor = handled.cursor
      if (handled.next === 'end') return
      if (handled.next === 'again') {
        // the server's first answer, or its first after a silence, so it may be another one: an update that waited for it or gave up on it is over or can go on, and the session's row says which
        if (silent && standsStill(await update($, sessionUpdate, cur => cur))) askRowRead($)
        silent = false
        failures = 0
        continue
      }
      failures++
      silent = true
      run.beat = await $.clock.now()
      await $.clock.sleep(backoffMs(failures))
    }
  } catch (err: any) {
    // An error nothing above anticipated halts the relay for this plan, stored as the events warning, toasted and told once, never restarted by a refresh
    // behind the person's back (an ended run says nothing: relayFailed's gate). When the environment itself is gone the writes below
    // reject, and settleDetached (the loop's caller) is what drops that one rejection.
    await haltRelay($, run, err)
  } finally {
    if (relayRun === run) relayRun = null
  }
}

// the desktop attached (it does so again each time the person views the session): it hosts this one from now on
async function onSessionAttach($: any, e: any, next: any) {
  if (e.surface === DESKTOP_SURFACE) await update($, desktopHosted, () => true)
  return next(e)
}

async function onSessionStart($: any, e: any, next: any) {
  // the session's root file, before the module's other start work: the start script of the platform server reads it (item 101830); housekeeping of the files whose engine has ended follows
  await noteRootFile($)
  detach($, 'Session root files', tidyRootFiles($, 'sweep'))
  detach($, 'Pruning 50 Arms calls\' conversation files', pruneCallStatements($))
  // only ever raised here, never cleared. A reload of this module (the app's reload_plugins, paced to when the session is hidden) fires
  // session.start with the desktop detached (surfaces() is []); a flag set from that would forget the desktop hosts the session. `desktopHosted` is
  // $.state, which a reload keeps and a new process starts without.
  // the desktop app sets CLAUDE_CODE_ENTRYPOINT=claude-desktop on every process it spawns (fresh or resumed; a reload keeps the process and the atom); a terminal reads `cli`. A resumed
  // session nobody has viewed yet has no attach and a detached roster, so the environment is the source that names its host.
  if ((await $.session.surfaces()).includes(DESKTOP_SURFACE) || (await $.env.get('CLAUDE_CODE_ENTRYPOINT')) === 'claude-desktop') {
    await update($, desktopHosted, () => true)
  }
  // the id the session's MCP server boots under (a reload of this module keeps the first one, the atom survives it)
  const bootId = String(await $.session.id())
  await update($, bootEngineId, cur => cur ?? bootId)
  // never a command named after one of the plugin's skills: the engine refuses it (`"/50arms:ready" refused: it is the plugin's /50arms:ready`),
  // and the throw ends this hook here, before the usage ticker and everything below it start. The plugin has no `ready` skill or command: the word is read from the prompt (onPromptStamp).
  await $.command.register({ name: COMMAND, description: 'Show the 50 Arms plan band (connection + cards that need you)' })
  await $.command.register({ name: CONNECT_COMMAND, argumentHint: CONNECT_ARGUMENT, description: 'Connect this computer to 50 Arms' })
  // a new process or a reload cannot have a write in flight: no key claimed before it is still held
  await update($, busy, () => [])
  await update($, modelPlan, () => null)
  await update($, connectHeld, () => null)
  // the reports the plugin owes (of its own starts and of resumed runs) survive a reload (their state does); a timer does not, so they are told again from here (after this hook: the session is not bound inside it)
  $.clock.after(0, () => detach($, 'Telling a sub-agent report', deliverOwnReports($)))
  // nor does the timer of a list of live sub-agents 50 Arms has not taken yet
  $.clock.after(0, () => detach($, LIVE_AGENTS_TASK, sendLiveAgents($)))
  // nor that of a turn activity it has not taken
  $.clock.after(0, () => detach($, TURN_TASK, sendTurnReport($)))
  // nor that of a shown report it has not taken
  $.clock.after(0, () => detach($, SHOWN_TASK, sendShownReports($)))
  // nor a sign-in request: its watch died with the old process
  await update($, signInRequest, () => null)
  await update($, machineRegistration, () => null)
  // a new session starts with its start-up window open and nothing known up: before any read below, so a fault one meets is held, not told at once
  sessionUp = false
  cardForm = null
  await startupOf($).begin()
  // no plan polling timer (the relay's events, the turns and the sub-agents refresh the view).
  startUsageTicker($, USAGE_TICK_MS)
  // a reload starts with no compaction check: the sync below arms it again when the session is under the handshake (syncCompactionTicker)
  compactionTicker?.cancel()
  compactionTicker = null
  await syncCompaction($, { start: false })
  // a reload starts with no fast poll; requests still open in $.state need it again
  permissionTicker?.cancel()
  permissionTicker = null
  await syncPermissionPoll($)
  // a reload starts with no ready-list ticker; a session still in the loop needs it again, and no sign-in watch survives it
  stopReadyTicker()
  if ((await read($, readyLoop)) !== null) startReadyTicker($)
  // a report the session's last process still owed, and one a reload's lost timer was to send again
  detach($, PERSON_TASK, restorePersonReport($))
  // a reload empties the update's tasks; a step that was cut off fails, or starts again (resumeUpdate)
  await resumeUpdate($)
  // an open `/50arms connect` goes on being claimed
  await resumeComputer($)
  // and the compaction or clear a ready agreed to runs, when the reload came before it started
  await resumeClaimedAct($)
  // a new session starts with no pacing state (never the previous session's last good answer) and reads the verdict now; later reads are a sub-agent start when the cache is a minute old, and every spawn
  resetPacing()
  dashboardAnswered = false
  detach($, 'Usage pacing', primePacing($))
  detach($, 'Looking for the Node this machine names', tellMissingNode($))
  detach($, 'Looking for the Windows security-token memory leak', lookForTokenLeak($))
  detach($, 'Plan refresh', refresh($, true).then(() => reportUsageNow($)).then(() => ensureReadyLoop($)).then(() => waitForMcp($)).then(() => ensureReadyLoop($)))
  // the relay does not wait for that load: it starts from the plan the session is on, and is looked for again while the read fails
  detach($, 'Plan event relay start', startRelayWhenKnown($))
  // a reload that cut off the resume prompt of an idle session, where no hook comes to tell it
  detach($, 'Resume after compaction', resumeCutOff($))
  try {
    return await next(e)
  } finally {
    // once this hook has ended, so the courier is a loop no running hook started
    $.clock.after(0, () => detach($, 'Telling the session', runCourier($)))
  }
}

// At a session start on Windows, at most once every 6 hours over all the user's sessions: how much kernel memory leaked security tokens hold (context/token-leak.ts says what that is).
// Detached from the session start, since the read starts a PowerShell process. The person is told once ever, by a prompt that starts a turn of its own, and counts as told only once the session took it.
async function lookForTokenLeak($: any): Promise<void> {
  if (!(await isWindows($))) return
  const isChild = Boolean(await $.env.get('CLAUDE_CODE_CHILD_SESSION'))
  if (!sessionHasReader({ surfaces: await $.session.surfaces(), isDesktopHosted: await read($, desktopHosted), isChild })) return
  if (typeof (await storeOp($, { op: 'get', key: TOKEN_LEAK_TOLD_KEY })) === 'number') return
  if (!(await claimTokenLeakLook($))) return
  const reading = await readTokenLeak($)
  if (!reading.ok) return tellModel($, tokenLeakFault(reading.reason))
  if (reading.tokenBytes <= TOKEN_LEAK_LIMIT_BYTES) return
  const text = tokenLeakNotice(reading.tokenBytes, reading.lockTimeout)
  const failure = await submitEvent(relayLine(text))
  if (failure !== null) return notToldToast($, failure, text)
  await storeOp($, { op: 'set', key: TOKEN_LEAK_TOLD_KEY, value: await $.clock.now() })
}

// True for the one session that is to look now: the look is due, and this session's claim still stands once every session that started with it has written its own.
async function claimTokenLeakLook($: any): Promise<boolean> {
  const claim = { at: await $.clock.now(), by: String(await $.session.id()) }
  const lastClaim = async () => tokenLeakClaimOf(await storeOp($, { op: 'get', key: TOKEN_LEAK_CLAIM_KEY }))
  if (!tokenLeakLookDue(await lastClaim(), claim.at)) return false
  await storeOp($, { op: 'set', key: TOKEN_LEAK_CLAIM_KEY, value: claim })
  await $.clock.sleep(TOKEN_LEAK_CLAIM_SETTLES_MS)
  return isSameClaim(await lastClaim(), claim)
}

async function readTokenLeak($: any): Promise<TokenLeakReading> {
  try {
    const run = await $.process.run(TOKEN_LEAK_ARGV, { timeoutMs: TOKEN_LEAK_READ_TIMEOUT_MS })
    return parseTokenLeakAnswer(run.exitCode, String(run.stdout), String(run.stderr))
  } catch (err) {
    return { ok: false, reason: errMessage(err) }
  }
}

// Reasons after which the process is gone. `clear` and `resume` end THIS session but the process
// goes on, and no session.start follows a /clear: the timers and the relay must keep running then, or
// the band shows stale data and no event arrives for the rest of the process. Any reason not listed keeps them
// too: stopping a timer in a live process is the harm, a timer left in a dying one is not.
const PROCESS_ENDS = ['prompt_input_exit', 'logout', 'other']

// the session that ends frees the team agent it signed in as at once, instead of the dashboard freeing it when the session's liveness lapses (about a minute). Only when the
// process really ends (PROCESS_ENDS): a /clear or a /resume ends this session but the MCP carries on with the same session id and still needs its agent. Best effort and bounded (AGENT_RELEASE_DEADLINE_MS): a failure is one toast, never a held end. A
// session with no key (signed out, revoked) or none to free (the agent gate holds it: it never got one) asks nothing.
async function releaseAgent($: any): Promise<void> {
  const v: PlanView = await read($, view)
  if (v.phase === 'signed-out' || v.phase === 'key-revoked' || v.agentBlock !== null) return
  const r = await releaseAgentCall($)
  if (r.ok || releaseUnneeded(r)) return
  $.ui.toast(releaseFailureToast(errText(r)))
}

// The release of the session's team agent, bounded (AGENT_RELEASE_DEADLINE_MS): the session's end makes it.
function releaseAgentCall($: any): Promise<Api> {
  return withinDeadline($, AGENT_RELEASE_DEADLINE_MS, api($, 'DELETE', AGENT_RELEASE_PATH), (): Api => ({ ok: false, status: 0, body: { error: AGENT_RELEASE_TIMEOUT_REASON }, sentence: true }))
}

// The band's Revoke, bounded the same way: frees the agent and revokes the session's key, answering `{released, revoked: true}`.
function personDisconnectCall($: any): Promise<Api> {
  return withinDeadline($, AGENT_RELEASE_DEADLINE_MS, api($, 'POST', PERSON_DISCONNECT_PATH), (): Api => ({ ok: false, status: 0, body: { error: AGENT_RELEASE_TIMEOUT_REASON }, sentence: true }))
}

// A refused release that needs no word to the person: the session holds no key (the sign-in states say so) or holds no agent to free (the gate says so).
const releaseUnneeded = (r: Api): boolean => isSignedOut(r) || outcomeRevokedBy(r) !== null || agentBlockOf(r) !== null
// A refused Revoke with nothing left to end: the key is already gone (signed out, revoked). Unlike the release, an agent block is not one: the route is open to a session holding no agent.
const endUnneeded = (r: Api): boolean => isSignedOut(r) || outcomeRevokedBy(r) !== null

// Ends the sign-in watch that is running, if any: it stops at its next step, its request is no longer drawn, and its busy key is freed at once (the aborted watch's in-flight session_connect, up to ~45s, must not hold it).
async function abortSignInWatch($: any): Promise<void> {
  signInGeneration++
  await update($, signInRequest, () => null)
  await update($, busy, cur => cur.filter(k => k !== busyKey.signIn))
}

async function onSessionEnd($: any, e: any, next: any) {
  // the first step of a session end that ends the process, before its calls to the dashboard: every root file its own engine wrote goes (never at a /clear or a /resume, whose process and server go on)
  if (PROCESS_ENDS.includes(e.reason)) await tidyRootFiles($, 'drop')
  // a sub-agent's own agent type lives only as long as the session that registered it
  await cardTypes.endAll()
  if (PROCESS_ENDS.includes(e.reason)) {
    await endOpenHolds($)
    await releaseAgent($)
  }
  if (e.reason === 'clear' && typeof e.sessionId === 'string') await update($, endedSession, () => e.sessionId)
  // the sign-in watch belongs to the conversation that started it
  if (PROCESS_ENDS.includes(e.reason) || e.reason === 'clear' || e.reason === 'resume') {
    await abortSignInWatch($)
    await abortRegistrationWatch($)
  }
  if (PROCESS_ENDS.includes(e.reason)) {
    // the relay ends with the process; a /clear or a resume goes on (its loop is module code, and the refresh the next
    // conversation's start makes, restoreCarried, restarts it only if that conversation is on another plan)
    stopRelay()
    await stopKeepalive($)
    usageTicker?.cancel()
    usageTicker = null
    stallTicker?.cancel()
    stallTicker = null
    stallTickAt = null
    compactionTicker?.cancel()
    compactionTicker = null
    permissionTicker?.cancel()
    permissionTicker = null
    stopReadyTicker()
    stopComputerTicker()
  } else if (e.reason === 'clear' || e.reason === 'resume') {
    if (e.reason === 'clear') await settleWroteAt($, e.sessionId)
    // another conversation: its sub-agents and transcript are not this one's
    // nor is the plan its model named
    await update($, modelPlan, () => null)
    await update($, connectHeld, () => null)
    await update($, transcript, () => null)
    await update($, runningAgents, () => [])
    // nor what the worktree check decided and told it: the card and its worktree are kept, and the next step is judged by where git then shows the session
    await noteOwnMove(checkEnv($, next.signal))
    // last, so what this hook wrote is carried with the rest (the new conversation's start refreshes the view, restoreCarried)
    await carryAcrossConversation($)
  }
  return next(e)
}

// ---- the ready list ----------------------------------------------------------------------------------------------------------------------------------------------
//
// A session connected to 50 Arms waits in its team's list of ready agents for its folder's repo unless it holds a card or a plan (DEC-4888: one mode): its sign-in puts it there, with no word and no call of the plugin's, and the
// server hands it work, which the model connects to and works. The dashboard keeps the session's ready loop: the job it took, and whether that job has ended, by its one rule. Once the job has ended the clear is a handshake, so a person
// still talking keeps the session: 50 Arms asks the model to wrap up (the ask reaches it through the MCP's urgent record, in 50 Arms' own words), the model agrees, and 50 Arms releases the clear (the row's `release_id`, read by the look at
// the end of that turn). This loop runs that /clear (Claude Code's own command, which a plugin may run once no turn is running) and reports that it ran (`POST /api/plan-sessions/me/cleared`, DEC-4961), which leaves the ended job and puts
// the session at the back of the list, with no context from the job. The loop runs while the session is signed in with its agent and ends with its sign-out; a person's Stop takes the session off the list (the relay's hold report, the
// server's), since Claude Code drops the plugin's prompts until they send a message, and the person's next message starts the loop again. The plugin makes no `PUT` or `DELETE /api/plan-sessions/me/ready` call.
// A plugin's /clear changes `$.session.id()` and keeps the MCP server and the session id it booted with (measured, claude.exe 2.1.309), so the dashboard sees one session and its agent stays held.
// It also empties the plugin's whole $.state (measured, claude.exe 2.1.317): the loop is carried across every /clear, the released one and a person's own, with the rest of it (carryAcrossConversation).
let readyTicker: { cancel: () => void } | null = null
// a look's identity. `turns`: the count of main-loop turns started when the look began (or its own clear ended); a higher count now means the session may have moved (the model connects to work only in
// a turn), so the look acts on nothing it read before
type LookToken = { turns: number }
// the look in flight (`syncReady`): `token` is its identity, `at` when it started or its clear ended
let readySyncing: { token: LookToken; at: number; look: Promise<void> } | null = null
// a clear's commands wait on Claude Code, not the dashboard: no look takes over while one runs
let readyResetting = false
// main-loop turns started, counted for LookToken
let readyTurns = 0
// the person's Stop (or a held bundle) ended the loop: no load starts it again, only the person's next message
let readyStopped = false

function startReadyTicker($: any): void {
  if (readyTicker === null) readyTicker = $.clock.every(READY_TICK_MS, () => detach($, 'Ready list', syncReady($)))
}

function stopReadyTicker(): void {
  readyTicker?.cancel()
  readyTicker = null
}

// The loop runs from the session's sign-in with its team agent: every load that finds the session signed in with its agent, a session start and a person's message come here, and only a session in no loop starts one.
async function ensureReadyLoop($: any): Promise<void> {
  if (readyStopped || (await read($, readyLoop)) !== null) return
  const loaded = await read($, view)
  if (!isSignedInWithAgent(loaded) || loaded.agent === null) return
  await update($, readyLoop, () => joiningLoop())
  startReadyTicker($)
  detach($, 'Ready list', syncReady($))
}

// Out of the loop, for the reason `told` (null: nothing to say). `stopped`: a person's Stop or a held bundle, which only the person's next message ends. Nothing is sent to the dashboard: a session leaves the list by its disconnect, its sign-out,
// a Stop's relay hold or by going silent, never by a call of this loop. The loop goes first, so a sync in flight sees it gone.
async function leaveReady($: any, told: string | null, stopped = false): Promise<void> {
  await update($, readyLoop, () => null)
  if (stopped) readyStopped = true
  stopReadyTicker()
  if (told !== null) $.ui.toast(told)
}

// a failure the next tick retries, shown once until it changes or the loop moves on
async function tellReadyOnce($: any, text: string): Promise<void> {
  let changed = false
  await update($, readyLoop, cur => {
    if (cur === null) return null
    changed = cur.told !== text
    return { ...cur, told: text }
  })
  if (changed) $.ui.toast(text.slice(0, FAILURE_TOAST_MAX))
}

// the sign-in was refused a team agent (`agent_needed`, `agent_limit_reached`). The model is told what to do once per refusal state (with none free it proposes an agent itself, which a person
// confirms), and a retry that meets the same refusal tells nothing. A held agent clears the state, so the next refusal is told again.
async function tellAgentRefusal($: any, refusal: Record<string, unknown>): Promise<void> {
  const state = String(refusal.state)
  const instruction = noAgentInstruction(refusal)
  let first = false
  await update($, readyLoop, cur => {
    if (cur === null) return null
    first = cur.agentBlockTold !== state
    return first ? { ...cur, agentBlockTold: state } : cur
  })
  if (first) tellModelAwake($, readyAgentRefusalNote({ ...refusal, instruction }))
}

// what a call says about the session's access: true when it ended the sync
async function readyAccessStop($: any, r: Api): Promise<boolean> {
  const by = outcomeRevokedBy(r)
  if (by !== null) {
    await leaveReady($, readyRevoked(by))
    detach($, 'Plan refresh', refresh($, true))
    return true
  }
  if (!isSignedOut(r)) return false
  // a key that lapsed needs a person's approval again: the loop ends with the sign-out, the band draws the approval link and the Sign in button, and the load that follows the sign-in starts it again
  await leaveReady($, null)
  detach($, 'Plan refresh', refresh($, true))
  return true
}

// One look at where the session stands, and the step that follows. At most one runs; a trigger during one is answered by the next tick. Nothing moves while a turn or a sub-agent runs: with a sub-agent running, a look only tells what holds an agreed clear.
// A look held past LOCK_STALE_MS outside a clear waits on a call that has not settled (the plugin puts no time limit on a dashboard call, and whether the engine bounds one is UNVERIFIED), so the next
// trigger takes over, as the refresh lock does, and the loop goes on. The look taken over acts on no answer it gets after that (lookGoesOn), and a clear runs one at a time (resetSession).
async function syncReady($: any): Promise<void> {
  const now = await $.clock.now()
  const held = readySyncing
  if (held !== null && (readyResetting || now - held.at <= LOCK_STALE_MS)) return held.look
  const token: LookToken = { turns: readyTurns }
  readySyncing = {
    token,
    at: now,
    look: syncReadyOnce($, token)
      .catch(err => {
        if (!(err instanceof LookTakenOver)) throw err
      })
      .finally(() => {
        // a look taken over must not free the slot of the one that took over
        if (readySyncing?.token === token) readySyncing = null
      }),
  }
  return readySyncing.look
}

// control flow only: thrown by lookGoesOn, caught by syncReady, never seen outside the look
class LookTakenOver extends Error {}

// Checked after every call a look makes. A look acts on no answer it gets once another look took it over (that look reads the session for itself), or once a main-loop turn started since it began: the
// model connects to work, leaves it or agrees to a clear only in a turn, so what the look read may no longer be where the session stands, and the look after that turn judges it.
async function lookGoesOn($: any, token: LookToken): Promise<void> {
  if (readySyncing?.token === token && readyTurns === token.turns) return
  throw new LookTakenOver()
}

const readyIsIdle = async ($: any): Promise<boolean> => !(await read($, turn)).isRunning && (await read($, runningAgents)).length === 0

// `token`: the look's identity in `readySyncing`. `again`: a report refused because the session's state moved (it lost its agent), the rejoin after a clear included,
// looks once more at once instead of waiting a minute; once, so a dashboard that keeps refusing is not a tight loop.
async function syncReadyOnce($: any, token: LookToken, again = true): Promise<void> {
  if ((await read($, readyLoop)) === null || (await read($, turn)).isRunning) return
  await endAgentsHeldByMessage($)
  if (!(await readyIsIdle($))) return lookAtHeldClear($, token)
  let look = await readyLook($, token)
  if (look === null) return
  // a look the hold gate answered says nothing of the row, which keeps its work: only a row read after the claim decides what follows
  if (look.blocked || look.session === null || look.session.agent === null) {
    await update($, readyLoop, cur => (cur === null ? null : { ...cur, phase: cur.phase === 'waiting' ? 'joining' : cur.phase }))
    if (!(await claimReadyAgent($, token))) return
    look = await readyLook($, token)
    if (look === null || look.blocked || look.session === null || look.session.agent === null) return
  }
  const { session, server } = look
  let holds: boolean
  try {
    holds = holdsWork(session, server)
  } catch (err: any) {
    await tellReadyOnce($, readyFailed('reading this session', errMessage(err)))
    return
  }
  const release = await standingRelease($, session, server)
  if (release === null) return
  await lookGoesOn($, token)
  const { ownId, releaseId } = release
  if (releaseId !== null && !release.isSpent) {
    if (!(await resetSession($, token, ownId, releaseId))) return
    // the clear's own turn count is the look's from here
    token.turns = readyTurns
    return reportAfter($, token, releaseId, session.agent.name, again)
  }
  // the release was run, and the report that it ran is still owed (it failed, or a Stop cut it off): it is made again, with no second /clear
  if (releaseId !== null) return reportAfter($, token, releaseId, session.agent.name, again)
  if (server?.job != null) {
    // on the job, or past it and waiting for 50 Arms to ask for and release the clear: the model wraps up in turns of its own, and nothing here acts until the release
    await update($, readyLoop, cur => (cur === null ? null : { ...cur, phase: 'working' }))
    // a claim can hand another agent, and a model carrying on with a job would go on signing as the old one. Not on a job about to clear. Detached: a prompt's promise is not known to settle when it merges into a queued turn
    const last = (await read($, readyLoop))?.agentName ?? null
    if (holds && server?.ended !== true && last !== null && last !== session.agent.name) detach($, 'Ready list', tellEventToModel($, 'session.agent_changed', { agent_name: session.agent.name }, 'plugin.prompt'))
    await update($, readyLoop, cur => (cur === null ? null : { ...cur, agentName: session.agent.name }))
    return
  }
  // no job: the session waits on the list the dashboard put it on (its sign-in, or the report of its clear). A session with no mark is told why by its sign-in's answer, and a lost mark comes back with the claim a look makes for a session that lost its agent
  await update($, readyLoop, cur => (cur === null ? null : { ...cur, agentName: session.agent.name }))
  if (typeof session.ready?.repo === 'string') await becameWaiting($, session.ready.repo, session.agent.name, false)
}

// The release 50 Arms stands behind right now: the job has ended and the model agreed. The row's own `release_id` is the one word on it, so the clear runs at the end of the turn that
// agreed, never at the stream's next frame, which the MCP's clear file waits for (up to 15 s, and the next look a minute). `isSpent`: its clear has run. Null when the session or its spent clear could not be read (told).
async function standingRelease($: any, session: any, server: ServerLoop | null): Promise<{ ownId: string; releaseId: string | null; isSpent: boolean } | null> {
  let ownId: string
  try {
    ownId = sessionIdOf(session)
  } catch (err: any) {
    await tellReadyOnce($, readyFailed('reading this session', errMessage(err)))
    return null
  }
  try {
    const releaseId = server?.ended === true ? server.releaseId : null
    return { ownId, releaseId, isSpent: releaseId !== null && releaseId === (await spentClear($, ownId)) }
  } catch (err: any) {
    await tellReadyOnce($, readyFailed('reading the spent clear', errMessage(err)))
    return null
  }
}

// A look while a sub-agent runs moves nothing: it only tells what holds a clear the model agreed to.
async function lookAtHeldClear($: any, token: LookToken): Promise<void> {
  const look = await readyLook($, token)
  if (look === null || look.blocked || look.session === null) return
  const release = await standingRelease($, look.session, look.server)
  await lookGoesOn($, token)
  if (release !== null && release.releaseId !== null && !release.isSpent) await tellClearHeld($, release.releaseId)
}

// when the looks began to find each sub-agent ended that only a waiting message holds as running (endAgentsHeldByMessage): one a look finds alive again starts over. A reload of the module starts them all over
let foundEndedSince: ReadonlyMap<string, number> = new Map()

// A message that never reached its sub-agent (an older plugin read it as waiting after it was taken, or the engine never delivered it) would hold the sub-agent as running for good: no end counts while a message waits. The
// engine's own list says which sub-agents live, so one it calls ended at every look over FOUND_ENDED_FOR_MS is ended here like any other.
async function endAgentsHeldByMessage($: any): Promise<void> {
  // both asked inside an `update`: a `read` answers what stood as the hook that began this began
  const spawned = await update($, spawnedAgents, cur => cur)
  const held = (await update($, runningAgents, cur => cur)).filter((id: string) => heldOnlyByMessage(spawned[id]))
  const before = foundEndedSince
  foundEndedSince = new Map()
  if (held.length === 0) return
  let listed: { id: string; status: string }[]
  try {
    listed = await $.agent.list()
  } catch (err: any) {
    await tellReadyOnce($, readyFailed('reading which sub-agents run', errMessage(err)))
    return
  }
  const now = await $.clock.now()
  const ended: [string, number][] = held.filter((id: string) => !listedAlive(listed, id)).map((id: string) => [id, before.get(id) ?? now])
  foundEndedSince = new Map(ended)
  for (const [id, since] of ended) {
    if (now - since < FOUND_ENDED_FOR_MS) continue
    // decided inside the write, on the newest record: ending the one before it takes seconds, and the engine may have resumed this one meanwhile
    let freed: SpawnedAgent | null = null
    await updateSpawned($, id, cur => (freed = heldOnlyByMessage(cur) ? messageTaken(cur) : null) ?? cur)
    if (freed !== null) await finishBackgroundAgent($, id, freed)
  }
}

// The session is on the ready list: told once when it first is (a sign-in's `joined`, or `rejoined` after a job's clear), and its title says it waits, so no session waiting for work keeps an old card or plan title
async function becameWaiting($: any, repo: string, agentName: string, rejoined: boolean): Promise<void> {
  let before = null as ReadyLoop | null
  await update($, readyLoop, cur => {
    before = cur
    return cur === null ? null : { ...cur, phase: 'waiting', rejoining: false, told: null, agentBlockTold: null, agentName }
  })
  if (before === null || (before as ReadyLoop).phase === 'waiting') return
  $.ui.toast(rejoined ? readyRejoined(repo) : readyJoined(repo))
  detach($, 'The session title mark', setReadyTitle($, agentName))
  // a rejoin may have left the plan the band shows
  if (rejoined) detach($, 'Plan refresh', refresh($, true))
}

// The desktop app's title of a session waiting for work. The state mark is the title sync's (sessionTitle), so the title is set the way every other title change is, under the title lock.
async function setReadyTitle($: any, agentName: string): Promise<void> {
  if (!(await read($, desktopHosted))) return
  await underTitleLock($, async () => {
    await setAppTitle($, sessionTitle(readyTitle(agentName), await read($, view), await read($, relay), await titleActivity($)))
  })
}

// The report that the clear of release `releaseId` ran (DEC-4961): the dashboard leaves the ended job the session still holds and puts it at the back of the list in one transaction, and answers the mark the session holds now. A report after a
// lost reply answers that mark again, so the answer's `rejoined` is read as the mark, never as "this call changed it". A release that no longer stands (the job reopened) is a 409 that owes nothing: the next look reads the loop.
async function reportAfter($: any, token: LookToken, releaseId: string, agentName: string, again: boolean): Promise<void> {
  // a Stop, a sign-out or a revoke that came while the /clear ran took the session out of the loop: it reports nothing, so a session that left is never put back on the list
  if ((await read($, readyLoop)) === null) return
  const r = await api($, 'POST', CLEARED_PATH, { body: { release_id: releaseId } })
  await lookGoesOn($, token)
  if (await readyAccessStop($, r)) return
  if ((await read($, readyLoop)) === null) return
  if (r.ok) {
    let answer: ClearedAnswer
    try {
      answer = clearedAnswerOf(r.body)
    } catch (err: any) {
      await tellReadyOnce($, readyFailed('reporting that the clear ran', errMessage(err)))
      return
    }
    if (answer.rejoined) await becameWaiting($, answer.repo, agentName, true)
    // not on the list yet (the release moved, or the session holds work again): where it stands is the next look's to read
    else if (again) await syncReadyOnce($, token, false)
    return
  }
  // the session lost its agent between the look and the report: a claim clears it, so the next look makes one
  if (agentBlockOf(r) !== null || (r.status === 409 && r.body?.error === 'no_agent')) {
    await update($, readyLoop, cur => (cur === null ? null : { ...cur, phase: 'joining' }))
    if (again) await syncReadyOnce($, token, false)
    return
  }
  // the release no longer stands: no ask stands now, the job reopened, or the session left the loop. Nothing is owed
  if (r.status === 409 && CLEARED_NOT_OWED.has(r.body?.error)) return
  await tellReadyOnce($, readyFailed('reporting that the clear ran', errText(r)))
}

// the 409 codes of `POST /api/plan-sessions/me/cleared` that say the release is not owed any more
const CLEARED_NOT_OWED = new Set(['clear_not_in_loop', 'clear_not_asked', 'clear_job_not_ended'])

// The session's row and the dashboard's ready loop, or null when the look ended here (told, or the access stopped it). `blocked`: the hold gate answered instead of the row.
type ReadyLookAnswer = { blocked: true } | { blocked: false; session: any; server: ServerLoop | null }
async function readyLook($: any, token: LookToken): Promise<ReadyLookAnswer | null> {
  const me = await api($, 'GET', '/api/plan-sessions/me')
  await lookGoesOn($, token)
  if (me.unreachable === true || (await readyAccessStop($, me))) return null
  if (agentBlockOf(me) !== null) return { blocked: true }
  if (!me.ok) {
    await tellReadyOnce($, readyFailed('reading this session', errText(me)))
    return null
  }
  // a body that is no object at all is as malformed as one with no session field, and is told, never thrown
  if (typeof me.body !== 'object' || me.body === null || meLacksSession(me)) {
    await tellReadyOnce($, readyFailed('reading this session', ME_NO_SESSION))
    return null
  }
  try {
    return { blocked: false, session: me.body.session, server: serverLoopOf(me.body, 'GET /api/plan-sessions/me') }
  } catch (err: any) {
    await tellReadyOnce($, readyFailed('reading this session', errMessage(err)))
    return null
  }
}

// The release this loop last ran, kept under the session's dashboard id, never `$.session.id()`, which a /clear changes. Which release 50 Arms stands behind
// is the row's word (`release_id`), never the clear file's: the MCP writes it there only at its stream's next frame.
async function spentClear($: any, sessionId: string): Promise<string | null> {
  return spentReleaseId(await storeOp($, { op: 'get', key: clearSpentKey(sessionId) }))
}


// The plan-less claim, as the plugin's background call: a session that cannot get an agent must not count as working, or its key would never lapse. True once the session holds one.
async function claimReadyAgent($: any, token: LookToken): Promise<boolean> {
  const claimed = await api($, 'POST', '/api/plan-sessions/me/agent')
  await lookGoesOn($, token)
  if (await readyAccessStop($, claimed)) return false
  if (claimed.ok && claimed.body?.state === 'agent_held') {
    await update($, readyLoop, cur => (cur === null ? null : { ...cur, agentBlockTold: null }))
    detach($, 'Plan refresh', refresh($, true))
    return true
  }
  if (claimed.ok && typeof claimed.body?.state === 'string' && NO_AGENT_STATES.includes(claimed.body.state)) {
    // only the cap is the person's to end; a missing agent the session proposes itself, so the person is shown nothing for it
    if (claimed.body.state === 'agent_limit_reached') await tellReadyOnce($, AGENT_LIMIT_TOAST)
    await tellAgentRefusal($, claimed.body)
    return false
  }
  const refusal = agentRefusalOf(claimed)
  if (refusal === null) {
    await tellReadyOnce($, readyFailed('claiming a team agent', errText(claimed)))
    return false
  }
  // the gate's own answer (`agent_not_held`) says to call session_connect, which only the model or a person may do: an earlier `session_connect` found no agent, so the MCP answers every other call with that until a later one finds one. The two refusals that name a person's action are told to the model now
  if (refusal.state !== 'agent_not_held') await tellAgentRefusal($, refusal)
  else await tellReadyOnce($, READY_NO_AGENT_AGAIN)
  return false
}

// The released clear: /clear alone, only while nothing still runs in the session (a /compact first would only pay for a summary the /clear throws away). A /clear proves itself by the session's id
// changing; one that did not keeps the session off the list, because a session must not report itself back holding its last job, and leaves the release unspent so the next look tries again. A /clear a person's
// Stop rejected takes the session off the list. One clear at a time: no look takes over the look that clears, and a look taken over starts none.
async function resetSession($: any, token: LookToken, sessionId: string, releaseId: string): Promise<boolean> {
  if (readySyncing?.token !== token) return false
  readyResetting = true
  try {
    return await runReset($, sessionId, releaseId)
  } finally {
    readyResetting = false
    // the /clear waited on Claude Code, not the dashboard: the look in flight is timed from here, so its mark after a long /clear is not taken over at once
    if (readySyncing !== null) readySyncing.at = await $.clock.now()
  }
}

// Claude Code's own /clear, run by the plugin: the ready loop's released clear and a compaction by clear are both this one command. A /clear proves itself by the session's id changing: `refused` is the
// engine's reason when it threw, `failure` is why it did not clear (the refusal, or an id that stayed), null when it cleared.
async function clearCommand($: any): Promise<{ refused: string | null; failure: string | null }> {
  const before = await $.session.id()
  let refused: string | null = null
  try {
    await $.command.run({ command: 'clear' })
  } catch (err: any) {
    refused = errMessage(err)
  }
  return { refused, failure: refused ?? (before === (await $.session.id()) ? 'the session id did not change' : null) }
}

async function runReset($: any, sessionId: string, releaseId: string): Promise<boolean> {
  // the guard is taken here, after the last await of the decision, and given back when the clear and its bookkeeping have ended
  const goesOn = async (): Promise<boolean> => {
    if ((await read($, readyLoop)) === null || !(await sessionIsIdleForClear($)) || clearInProgress) return false
    clearInProgress = true
    return true
  }
  if (!(await goesOn())) {
    await tellClearHeld($, releaseId)
    return false
  }
  try {
    let cleared = false
    await actWithUpdate($, 'clear', async hasRun => {
      // whether nothing runs is judged again when the session has an update run (time may have passed): a turn can have begun, and the release stays unspent for the next look
      if (hasRun && !(await sessionIsIdleForClear($))) return null
      cleared = await resetCleared($, sessionId, releaseId)
      return 'clear'
    })
    return cleared
  } finally {
    clearInProgress = false
  }
}

// What holds the released clear of an idle session, told to the model once per release: its background tasks at once, its sub-agents once they have held it for AGENTS_HOLD_TOLD_MS. A running turn ends by itself, and the
// look after it decides again. Nothing here stops one.
async function tellClearHeld($: any, releaseId: string): Promise<void> {
  if ((await read($, turn)).isRunning) return
  await tellTasksHoldClear($, releaseId)
  await tellAgentsHoldClear($, releaseId)
}

async function tellAgentsHoldClear($: any, releaseId: string): Promise<void> {
  const agents = await read($, runningAgents)
  if (agents.length === 0) return
  const spawned = await read($, spawnedAgents)
  const now = await $.clock.now()
  let tells = false
  await update($, readyLoop, cur => {
    tells = false
    if (cur === null) return cur
    const hold = cur.agentsHold?.releaseId === releaseId ? cur.agentsHold : { releaseId, since: now, told: false }
    tells = !hold.told && now - hold.since >= AGENTS_HOLD_TOLD_MS
    return { ...cur, agentsHold: { ...hold, told: hold.told || tells } }
  })
  const named = (id: string): string => (spawned[id] === undefined ? id : finishedAgentLabel(id, spawned[id], []))
  if (tells) tellModelAwake($, readyAgentsHoldClear(agents.map(named).join('; ')))
}

// which background tasks run, and since when
async function tellTasksHoldClear($: any, releaseId: string): Promise<void> {
  const shells = await read($, readyShells)
  if (shells.length === 0) return
  const starts = await read($, shellStarts)
  let first = false
  await update($, readyLoop, cur => {
    first = cur !== null && cur.tasksHoldTold !== releaseId
    return cur !== null && first ? { ...cur, tasksHoldTold: releaseId } : cur
  })
  if (first) tellModelAwake($, readyTasksHoldClear(shells.map(id => runningTask(id, starts[id])).join('; ')))
}

async function resetCleared($: any, sessionId: string, releaseId: string): Promise<boolean> {
  await update($, readyLoop, cur => (cur === null ? null : { ...cur, phase: 'resetting', rejoining: true }))
  // the card is finished: the session leaves its worktree before the clear, so the repo's cleanup can remove the folder
  await noteCard($, null)
  await update($, cardsBeside, () => [])
  await leaveOwed($, true)
  const { refused, failure } = await clearCommand($)
  if (refused !== null && stoppedByPerson(refused)) {
    await leaveReady($, READY_STOPPED, true)
    return false
  }
  if (failure !== null) {
    await tellReadyOnce($, readyFailed('resetting this session', failure))
    return false
  }
  // spent once the /clear has run: the release is acted on once, by this process or the next
  const now = await $.clock.now()
  await storeOp($, { op: 'set', key: clearSpentKey(sessionId), value: { releaseId, at: now } })
  detach($, 'Cleaning up old spent clears', pruneSessionRecords($, CLEAR_SPENT_PREFIX))
  await update($, readyLoop, cur => (cur === null ? null : { ...cur, phase: 'joining', told: null }))
  // the sub-agents of the job that ended are no news to the next one: a finish not told before the clear is dropped with the conversation it was for
  await update($, finishedAgents, () => [])
  return true
}

// A person's own Disconnect of a plan or a card is a leave of the session's hold like the model's: the loop goes on, and the dashboard asks the clear of the ended job like any other end (the dashboard asks for every end of a hold). A Revoke ends the session's sign-in, so the loop ends first; the band says so, so no toast does.
async function personDisconnect($: any, hold: BandHold): Promise<void> {
  await disconnect($, hold)
}

async function personRevoke($: any, hold: BandHold): Promise<void> {
  if ((await read($, readyLoop)) !== null) await leaveReady($, null)
  await revoke($, hold)
}

async function onCommand($: any) {
  await showPlan($)
  detach($, 'Plan refresh', refresh($, true))
  return { text: 'Plan band shown.' }
}

// a transition of a card (`POST /api/issues/<id>/transition`), and the model's own pickup of one (`action: pickup`)
const CARD_TRANSITION_PATH = /^\/api\/issues\/([^/]+)\/transition$/
const isCardTransition = (e: any): boolean => typeof e.method === 'string' && e.method.toUpperCase() === 'POST' && typeof e.path === 'string' && CARD_TRANSITION_PATH.test(e.path)
const isPickup = (e: any): boolean => isCardTransition(e) && e.body?.action === 'pickup'

// what a tool call's answer says happened: its text, read as a refusal when the call errored or was denied
function answerOf(ran: any) {
  return textOutcome(typeof ran.text === 'string' ? ran.text : '', ran.isError === true || ran.deny !== undefined)
}

// The model held a stand-alone card (session_connect with a card's id, a first connect or a move): the dashboard gets the session's current activity at once, and the view is
// refreshed so the turn reports see the card the session holds. A refused connect (`card_on_plan`) changes nothing and reports nothing; a leave
// (`disconnect: true`) refreshes the view so the card clears, but reports nothing, the session holding neither a plan nor a card.
async function afterCardConnect($: any, e: any, next: any) {
  const ran = await next(e)
  if (keyStoredAnswer(ran)) await signInCompleted($)
  if (!answerOf(ran).ok) {
    if (keyStoredAnswer(ran)) await reportActivityOnSignIn($)
    return ran
  }
  if (e.disconnect !== true) await reportActivityOnConnect($)
  detach($, 'Plan refresh', refreshAfterSignIn($))
  return ran
}

// The model connected (or moved) this session to a plan, left it, or only signed in (`plan`: the plan target it named, null for neither): show it at once.
async function afterPlanConnect($: any, e: any, next: any, plan: { id: number } | null) {
  // the model's leave, or its move to another plan, closes what the session opened under the plan it is on first; a leave or move
  // its answer says did not happen takes that back
  const leaving = e.disconnect === true && plan !== null
  const why = leaving ? 'leaving the plan' : `moving to plan ${plan?.id}`
  const moving = !leaving && plan !== null && (await movesOffReportedPlan($, plan.id))
  const closes = leaving || moving ? await closeOwedBeforeLeave($, why) : null
  let ran
  try {
    ran = await next(e)
  } catch (err) {
    // the call itself failed: nothing left or moved
    await settleLeave($, closes, false, why)
    throw err
  }
  const answer = answerOf(ran)
  const signedIn = keyStoredAnswer(ran)
  if (signedIn) await signInCompleted($)
  // the plan the answer says the session is on now, read once: whether the move happened, the relay, the loop's job, and what the blocked view names when the plugin's own reads are refused
  const modelConnected = connectedPlanOf(answer)
  await settleLeave($, closes, leaving ? answer.ok : modelConnected !== null && modelConnected.id === plan?.id, why)
  // the model's connect to a plan starts the relay (or restarts it on a move to another plan) from the plan the answer says it connected, not
  // from the view the refresh below loads (a load that is slow or fails must not keep the relay down)
  relayHalted = null
  if (modelConnected !== null) startRelay($, modelConnected.id)
  // connected mid-turn or mid-compaction, the dashboard must not read idle until the next change
  if (modelConnected !== null) await reportActivityOnConnect($)
  else if (signedIn && !leaving) await reportActivityOnSignIn($)
  if (modelConnected !== null) await update($, modelPlan, () => modelConnected)
  else if (leaving && answer.ok) await update($, modelPlan, () => null)
  detach($, 'Plan refresh', (signedIn ? refreshAfterSignIn($) : refresh($, true)).then(() => reportUsageNow($)))
  return ran
}

// Whether a connect's answer says the key is stored, by what it says about the sign-in and not by a list of refusals: it connected or only signed in, the dashboard refused its plan or card (an answer from the
// dashboard, so the key was accepted), or no team agent could be taken (the key exists). Not an approval request, a denial, a stop for a revoked or missing key, or a call that failed before the dashboard.
const keyStoredAnswer = (ran: any): boolean => {
  const text = typeof ran.text === 'string' ? ran.text : ''
  const isError = ran.isError === true || ran.deny !== undefined
  const step = signInStep({ content: [{ type: 'text', text }], isError })
  if (step.kind === 'done' || step.kind === 'agent_needed') return true
  if (step.kind === 'stop') return step.signedIn === true
  return step.kind === 'refused' && textOutcome(text, isError).status !== 0
}

// whether a tool answer shows the session signed in, as the sign-in watch reads it (signInStep)
const signedInAnswer = (ran: any): boolean => signInStep({ content: [{ type: 'text', text: typeof ran.text === 'string' ? ran.text : '' }] }).kind === 'done'

// a sub-agent's move of the session is refused before it is sent (the hooks module compiles only a function literal or the name of a declared function, and passes `$` only to such functions, so each handler
// is declared here with its refusal inline)
async function onApiCall($: any, e: any, next: any) {
  const refused = subagentApiConnectRefusal(e, next)
  return refused === null ? onAckCall($, e, next) : { deny: refused }
}
async function onConnectCall($: any, e: any, next: any) {
  const refused = subagentSessionConnectRefusal(e, next)
  return refused === null ? onSessionConnect($, e, next) : { deny: refused }
}

// On a desktop session a connect that names the thread is judged by the thread's real title (the one the app holds, whole and without the plugin's marks), whatever title the model passed: the server judges
// naming from the title it is sent, so a claimed title would answer ok for a thread that still names an older card. A title that cannot be read sends none (never the model's
// unverified one) and is told once; the connect goes ahead. Null where no title is judged: a terminal session, a leave and the plugin's own connects pass as they are.
let realTitleReadTold = false
async function realTitleOf($: any, e: any, origin: { plugin: string }): Promise<{ title: string | null } | null> {
  if (!namesThread(origin, e) || !(await read($, desktopHosted))) return null
  try {
    const whole = await underTitleLock($, async () => {
      const held = await readAppTitle($)
      return held === null ? '' : rememberTitle($, held)
    })
    const bare = unmarkedTitle(whole)
    if (bare) return { title: bare }
    throw new Error('the app holds no title for this session')
  } catch (err) {
    if (!(err instanceof StartupFailure) && !realTitleReadTold) {
      realTitleReadTold = true
      $.ui.toast(`Reading the thread title failed: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
    }
    return { title: null }
  }
}

// The arguments of a connect the plugin makes itself in the name of the thread, with the thread's real title in place of the one given (realTitleOf).
async function withRealTitle($: any, e: any, origin: { plugin: string }): Promise<any> {
  const real = await realTitleOf($, e, origin)
  if (real === null) return e
  const { title: _given, ...rest } = e
  return real.title === null ? rest : { ...rest, title: real.title }
}

// The model's `session_connect` (one tool for a plan, a card, or only a sign-in; `target` says which): show what it settled at once. A signed-out session's `approval_required`
// answer draws the approval link and the code in the band, for any target; the plan page is not opened (there is no connection to show yet).
async function onSessionConnect($: any, e: any, next: any) {
  // the plugin's own read of the machine's registration (watchRegistration) is no connect of the model's
  if (e.registration_only === true) return next(e)
  const target = connectTargetOf(e.target)
  // every connect's answer passes here first, the model's and the plugin's own (its title re-connect, Sign in, the band's), before the view refresh it starts: what it named is noted for the role key (`noteHeld`)
  const noting = Object.assign(async (x: any) => {
    const answered = await next(x)
    await noteHeld($, e, target, answered)
    // the model took something new in the turn that let go of its last card: it is out of that card's worktree before it is told the answer
    if (e.disconnect !== true && !raisedByPlugin(next.origin, e) && answerOf(answered).ok) await leaveOwed($, true)
    return answered
  }, { origin: next.origin })
  let ran = target?.kind === 'card' ? await afterCardConnect($, e, noting) : await afterPlanConnect($, e, noting, target)
  await noteDashboardVersion($, answerOf(ran).appVersion)
  await noteOutdated($, isOutdatedRefusal(answerOf(ran).status, answerOf(ran).body) ? { kind: 'refused' } : null)
  // the model's own leave of a plan or card, accepted, is a natural break (a pause never is: the dashboard always gives it an expiry); the band's Disconnect (the plugin's own call) is a person's press and clears nothing
  if (isModelLeave(e, target, next.origin)) {
    const outcome = answerOf(ran)
    if (outcome.ok) clearAtBreak = true
    await noteBreak($, outcome.ok ? 'flag-set' : 'leave-not-accepted', { call: 'session_connect', target: e.target, ...outcomeFacts(ran, outcome) })
  }
  const named = namesThread(next.origin, e) ? await applyNaming($, e.target, answerOf(ran).body?.naming) : null
  if (named !== null) ran = withNamedNote(ran, named)
  // a fix Job card's connect answers its job: the worktree is made before the model is told the answer
  if (!raisedByPlugin(next.origin, e) && e.disconnect !== true && target?.kind === 'card') ran = await withJobWorktree($, ran, { connect: e.target })
  // the model's own connect answered signed in, so the session holds a key: the sign-in it waited on is over, and its link and code leave the band with this answer
  // (any answer the sign-in watch reads as signed in: a connect's `{ok: true}` envelope, or the bare `signed_in` / `agent_held` state of a plan-less one)
  if (!raisedByPlugin(next.origin, e) && signedInAnswer(ran) && (await read($, signInRequest)) !== null) await abortSignInWatch($)
  const registration = registrationOf(ran.text)
  if (registration !== null) {
    // an unregistered machine: the band shows the link and code, and the model is told to send the person there (and woken when they accept)
    // (a press of Sign in raises this call itself: the band shows the link, and nobody was told to send the person)
    const byModel = !raisedByPlugin(next.origin, e)
    await showRegistration($, registration, byModel)
    detach($, 'Machine registration', watchRegistration($))
    return byModel ? { ...ran, context: [...(ran.context ?? []), registrationShownNote(registration)] } : ran
  }
  const approval = approvalRequestOf(ran.text, ['approval_required', 'approval_pending'])
  if (approval === null) return ran
  const waiting = await read($, signInRequest)
  // a request with no id cannot be told once, so it is refused before anything is drawn (as permissionRequestOf refuses one):
  // nothing stays in $.state for it
  if (waiting === null && publicIdOf(approval.url) === undefined) {
    $.ui.toast(signInFailedToast('the approval request had no id'))
    return withSignInNote(ran, approval)
  }
  // a request is shown by its URL, never by the answer's state: a request renewed after an expiry answers
  // `approval_pending` to the model's next call and must still reach the person
  if (waiting?.url !== approval.url) await showSignInRequest($, approval)
  // the model started this sign-in, so the plugin waits on it and tells the model how it ended
  if (waiting === null) {
    // the watch's own connect, made in the thread's name, carries the thread's real title as the model's connect was judged by (realTitleOf)
    const sent = await withRealTitle($, e, next.origin)
    const args = { ...(typeof sent.target === 'string' && sent.target !== '' ? { target: sent.target } : {}), ...(typeof sent.title === 'string' && sent.title !== '' ? { title: sent.title } : {}) }
    void watchSignIn($, { args, byPress: false, known: approval }).catch(err => toastCallFailedAndReload($, 'Sign in failed', err))
  }
  return withSignInNote(ran, approval)
}

// The longest the repo's worktree command may run: the engine's own limit for one process
const WORKTREE_COMMAND_TIMEOUT_MS = 600_000

// How a repo's declared worktree command is run and read, for a fix job's connect and for a card session's check alike: in the checkout `top`, its last line of output the worktree's path.
async function runWorktreeCommand($: any, argv: readonly string[], top: string): Promise<{ path: string } | WorktreeFailure> {
  try {
    const windows = hostKindOf({ SystemDrive: await $.env.get('SystemDrive'), WSL_DISTRO_NAME: await $.env.get('WSL_DISTRO_NAME') }) === 'windows'
    const candidates = windows ? gitBashCandidates({ ProgramFiles: await $.env.get('ProgramFiles'), programFilesX86: await $.env.get('ProgramFiles(x86)'), LOCALAPPDATA: await $.env.get('LOCALAPPDATA') }) : []
    let found: string | null = null
    if (windows && argv[0] === 'bash') for (const path of candidates) if (await $.fs.exists(path)) { found = path; break }
    const program = worktreeProgram(argv, windows, candidates, found)
    if ('error' in program) return commandNotRun(argv, program.error)
    // the engine gives a child none of the session's variables: the repo's command (an install's add-worktree) reads the session id from them
    const env = await $.process.hookEnv()
    const out = await $.process.run(program.argv, { cwd: top, env, timeoutMs: WORKTREE_COMMAND_TIMEOUT_MS })
    return worktreePathOf(argv, { exitCode: out.exitCode, stdout: String(out.stdout), stderr: String(out.stderr) })
  } catch (err: any) {
    return commandNotRun(argv, errMessage(err))
  }
}

// A connect or accept answer that carries a fix job (ready/connect-job.ts): the repo's worktree command runs from the repo's main checkout before the model sees the answer, which then gains one line, the
// worktree's path or why it could not be made. Nothing is taken or left: the connect holds the job on the server, so a reload mid-run releases nothing. A failure is told once per job and error (`jobFailuresTold`); an
// answer with no fix job, or for a message dispatch, passes as it is.
async function withJobWorktree($: any, ran: any, via: { connect: string } | { accepted: JobAccept & { body: any } }): Promise<any> {
  const outcome = answerOf(ran)
  if (!outcome.ok) return ran
  const accepted = 'accepted' in via ? via.accepted : null
  const body = accepted === null ? outcome.body : accepted.body
  const plan = jobPlanOf(body)
  if (plan === null) return ran
  const line = (text: string) => ({ ...ran, context: [...(ran.context ?? []), text] })
  // the card the job is for: its words name it, the queue item number only keys the told-failures list
  const card = 'accepted' in via ? via.accepted.card : via.connect
  const itemId: number | null = plan.itemId
  let failure: WorktreeFailure | null
  let gaveBack: string | null | undefined
  if ('malformed' in plan) {
    failure = { error: plan.malformed, report: 'unsupported_command' }
  } else {
    const main = await mainCheckout($)
    // an accept beside a plan or card: the command never runs in a folder that is another repo's
    const folder = 'error' in main ? { error: main.error, other: false } : accepted === null ? null : await folderRepoError($, jobRepoOf(body), main.path)
    failure = folder === null ? null : { error: folder.error, report: 'checkout_unverified' }
    // the folder is proven another repo's checkout: the hook gives the job back itself (a refusal reaches the model as it is, never retried)
    if (folder !== null && folder.other && accepted !== null) {
      const back = await api($, 'POST', accepted.giveBack)
      gaveBack = back.ok ? null : errText(back)
    }
    if (failure === null && !('error' in main)) {
      const made = await runWorktreeCommand($, plan.argv, main.path)
      if (!('error' in made)) {
        await update($, jobFailuresTold, cur => withoutFailuresOf(cur, plan.itemId))
        // the worktree check moves the session that holds the job there; a job accepted beside a plan or card is no card it holds
        const held = connectedCardOf(outcome) ?? card
        await update($, cardWorktree, cur => (cur?.card === held ? { ...cur, job: made.path } : cur))
        if (accepted === null) return line(worktreeReadyLine(card, made.path, plan.worktree, 'job'))
        await update($, cardsBeside, cur => besideWith(cur, card, made.path))
        return line(worktreeReadyLine(card, made.path, plan.worktree, (await read($, cardWorktree)) === null ? 'beside-plan' : 'beside-card'))
      }
      failure = made
    }
  }
  const { error, report } = failure as WorktreeFailure
  let first = false
  await update($, jobFailuresTold, cur => {
    first = !failureWasTold(cur, itemId, error)
    return first ? withFailureTold(cur, itemId, error) : cur
  })
  if (!first) return ran
  if (gaveBack !== undefined) return line(gaveBackLine(card, error, gaveBack))
  if ('accepted' in via) return line(worktreeFailedLine(card, error, { giveBack: via.accepted.giveBack }))
  // A connect's job goes back to the queue with only the code of the failure, never the command or what it printed; the dashboard counts it and holds the job after 3 in a row. A refused give-back is told as it is and never retried.
  const gave = await api($, 'DELETE', '/api/plan-sessions/me/connect', { query: { target: via.connect }, body: { worktree_error: report } })
  return line(gave.ok ? worktreeFailedLine(card, error) : giveBackFailedLine(card, error, errText(gave)))
}

// The GitHub `owner/repo` the team's row of `repo` registers (null when it registers none), or why the row could not be read
type RepoRemote = { remote: string | null } | { error: string }
async function readRepoRemote($: any, repo: string): Promise<RepoRemote> {
  const row = await api($, 'GET', `/api/repos/${encodeURIComponent(repo)}`, { query: { fields: { github_remote: true } } })
  if (!row.ok) return { error: `the repo ${repo} could not be read (${errText(row)})` }
  const remote = row.body?.github_remote
  return { remote: typeof remote?.owner === 'string' && typeof remote?.repo === 'string' ? `${remote.owner}/${remote.repo}` : null }
}

// The GitHub repo the checkout `top` was cloned from, or why that is not known
async function folderRepo($: any, top: string): Promise<FolderRepo> {
  try {
    const out = await $.process.run(['git', 'remote', 'get-url', 'origin'], { cwd: top, timeoutMs: GIT_STATUS_TIMEOUT_MS })
    const origin = out.exitCode === 0 ? parseGithubOrigin(String(out.stdout)) : null
    return origin === null ? { error: out.exitCode === 0 ? 'its origin is not a GitHub remote' : 'it has no origin remote' } : { origin: `${origin.owner}/${origin.repo}` }
  } catch (err: any) {
    return { error: errMessage(err) }
  }
}

// Whether the checkout `top` is the one of `repo`, the job's registered repo: the folder's origin against the repo row's GitHub remote. Null when it is, else why not (never a guess).
// `other`: the folder is proven another repo's checkout (the hook gives the job back); any other reason is a doubt the model is told.
async function folderRepoError($: any, repo: string | null, top: string): Promise<{ error: string; other: boolean } | null> {
  if (repo === null) return { error: folderIsRepoError(null, { error: 'no repo' }, null)!, other: false }
  const folder = await folderRepo($, top)
  const read = await readRepoRemote($, repo)
  if ('error' in read) return { error: read.error, other: false }
  const repoRemote = read.remote
  const reason = folderIsRepoError(repo, folder, repoRemote)
  return reason === null ? null : { error: reason, other: folderIsOtherRepo(folder, repoRemote) }
}

// The repo's main checkout, found from the session's own folder (a card's worktree included), or why git could not name it
async function mainCheckout($: any): Promise<{ path: string } | { error: string }> {
  try {
    const out = await $.process.run([...MAIN_CHECKOUT_QUESTION], { cwd: await $.session.root(), timeoutMs: GIT_STATUS_TIMEOUT_MS })
    return mainCheckoutOf({ exitCode: out.exitCode, stdout: String(out.stdout), stderr: String(out.stderr) })
  } catch (err: any) {
    return { error: `git could not list the repo's worktrees: ${errMessage(err)}` }
  }
}

// a session holding a plan or a card accepted a queued Job card beside it (`POST /api/dispatch-queue/jobs/<card>/accept`): the answer carries `fixJob`, the connect's shape, when the job is a fix job, so its
// worktree is made the connect's way before the model reads the answer (onAckCall, the one handler of `50arms_api`); a job of any other kind answers no `fixJob` and needs nothing prepared. A refused accept
// (any answer but ok) runs nothing.
const JOB_ACCEPT_PATH = /^\/api\/dispatch-queue\/jobs\/([^/]+)\/accept$/
type JobAccept = { card: string; giveBack: string }
function jobAcceptOf(e: any): JobAccept | null {
  const m = String(e.method).toUpperCase() === 'POST' ? JOB_ACCEPT_PATH.exec(String(e.path)) : null
  return m === null ? null : { card: m[1], giveBack: `/api/dispatch-queue/jobs/${m[1]}/give-back` }
}

const JOB_GIVE_BACK_PATH = /^\/api\/dispatch-queue\/jobs\/([^/]+)\/give-back$/
const jobGivenBackOf = (e: any): string | null => (String(e.method).toUpperCase() === 'POST' ? (JOB_GIVE_BACK_PATH.exec(String(e.path))?.[1] ?? null) : null)

// the model asked for a permission: keep the request for the band, which draws its approval link and code at once
// (no page is opened by the plugin); never a toast.
async function onRequestPermission($: any, e: any, next: any) {
  const ran = await next(e)
  const request = permissionRequestOf(ran.text, e.permissions)
  if (request === null) return ran
  return withPermissionNote(ran, await showPermissionRequest($, request))
}

// a permission request is kept for the band, which draws its approval link and code at once, under the conversation that made the call: asked again after a /clear, it is the new one's
async function showPermissionRequest($: any, request: PermissionRequest) {
  const watched = { ...request, conversation: String(await $.session.id()) }
  await update($, permissionRequests, cur => [...cur.filter(r => r.publicId !== request.publicId), watched])
  await syncPermissionPoll($)
  const approval = asApproval(request)
  return approval
}

// A pickup that connected the session: the plugin connects to that card itself with the thread's real title (the pickup's own answer judged no title), and renames the thread when that answers needed.
// When that connect fails, the model is told to name the thread as the pickup's own answer asked (`asked`, its `naming` block).
async function namePickedUp($: any, origin: { plugin: string }, card: string | undefined, asked: unknown): Promise<Named | null> {
  if (card === undefined || !(await read($, desktopHosted))) return null
  try {
    const sent = await withRealTitle($, { target: card }, origin)
    const result = await $.mcp.call(SERVER, 'session_connect', sent)
    const again = textOutcome(mcpText(result), result.isError === true)
    if (again.ok) return await applyNaming($, card, again.body?.naming)
    throw new Error(errMessage(again.body?.error ?? again.status))
  } catch (err) {
    $.ui.toast(`Telling 50 Arms the thread title failed: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
    const title = neededTitle(asked)
    return title === null ? null : notRenamed(title, errMessage(err))
  }
}

// the session acknowledged an event (POST /api/plan-sessions/me/events/<N>/ack): it is no longer in flight. A refusal comes back as a normal result with
// ok:false (a 400 is not an error result), so success is the envelope's ok, never the absence of isError.
async function onAckCall($: any, e: any, next: any) {
  const ran = await next(e)
  // the session's own write reaches it as no plan event (the relay hears other members' writes), so the band and the title's marks re-read
  // the plan the moment the write lands, never at the turn's end
  if (changesPlanView(e.method, e.path)) {
    detach($, 'Plan refresh', refresh($, true))
  }
  const answer = answerOf(ran)
  await noteDashboardVersion($, answer.appVersion)
  await noteOutdated($, outdatedSignalOf(String(e.method ?? ''), String(e.path ?? ''), answer.status, answer.body))
  // the model's own call refused for permissions a person could grant: the dashboard opened a permission request for it, which the band shows and the claim poll
  // watches like one the model asked for, so the model is told the decision and the call it named (the plugin's own calls are not the model's to retry)
  const opened = answer.ok || raisedByPlugin(next.origin, e) ? null : refusalPermissionRequestOf(answer.body)
  const shown = opened === null ? null : await showPermissionRequest($, opened)
  // a manual pickup by a session holding nothing connects it, as session_connect does, so the dashboard gets its activity at once. Its answer carries the connect's whole answer, which can pass the
  // MCP's size limit, so only here is an answer sent as a file read whole; nothing else this hook reads needs the body
  let named: Named | null = null
  if (answer.ok && isPickup(e)) {
    const connected = (await wholeAnswer($, answer, false)).body
    if (connected?.connectedByPickup === true) {
      await reportActivityOnConnect($)
      if (namesThread(next.origin, e)) named = await namePickedUp($, next.origin, CARD_TRANSITION_PATH.exec(e.path)?.[1], connected.naming)
    }
  }
  if (answer.ok && isCardTransition(e) && !raisedByPlugin(next.origin, e)) {
    try {
      await noteCardMoved($, answer.body, e.body?.action)
    } catch (err) {
      $.ui.toast(`50 Arms could not tell whether ${CARD_TRANSITION_PATH.exec(String(e.path))![1]} ended, so this session stays where it stands: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
    }
  }
  const id = ackedEventId(e.method, e.path)
  if (id !== null && answer.ok) await update($, ackInFlight, cur => clearInFlight(cur, [id]))
  if (!raisedByPlugin(next.origin, e)) await noteReadyAnswer($, e, answer)
  const withName = named === null ? ran : withNamedNote(ran, named)
  const told = shown === null ? withName : withPermissionNote(withName, shown)
  const givenBack = answer.ok ? jobGivenBackOf(e) : null
  if (givenBack !== null) await update($, cardsBeside, cur => besideWithout(cur, givenBack))
  const accepted = jobAcceptOf(e)
  if (!answer.ok || accepted === null || raisedByPlugin(next.origin, e)) return told
  return withJobWorktree($, told, { accepted: { ...accepted, body: (await wholeAnswer($, answer, false)).body } })
}

// The agent's own ready call was accepted: the release in the answer is kept and acted on as the control file's would be (waitingRelease), whether or not the event stream runs. A session
// with no compaction handshake has no control on its stream, and one whose stream stopped hears no frame, so for either the answer is the only carrier of the release; a session whose
// stream also carries it holds one release under one id, spent once. The server replacement and the compaction run as for any session. The next sync starts it (the turn's end, or the
// idle check, which this arms).
async function noteReadyAnswer($: any, e: any, answer: { ok: boolean; body: any }): Promise<void> {
  const got = releaseOfReadyAnswer(String(e.method ?? ''), String(e.path ?? ''), answer.ok, answer.body)
  if (got.kind === 'none') return
  if (got.kind === 'bad') return $.ui.toast(`The answer to the compaction ready call carried a release the plugin cannot read (${got.why}).`.slice(0, TOAST_ERROR_MAX))
  await update($, heldRelease, () => got.release)
  detach($, 'Compaction', syncCompaction($, { start: false }))
}

// what the session is doing now, for its title's mark: any sub-agent running, and the main loop's turn
async function titleActivity($: any): Promise<TitleActivity> {
  return { subAgents: (await read($, runningAgents)).length > 0, turnRunning: (await read($, turn)).isRunning, slotRefused: slotWaiting() }
}

// the main loop's turn started or ended: the hand and the waiting mark trade places only while Needs You is shown, so the title is
// synced then and never on any other turn
async function syncTitleOnTurn($: any): Promise<void> {
  if (needsYouShown(await read($, view))) requestTitleSync($)
}

// a sub-agent started or ended: the running set changes, and the title is synced only when it crosses empty / not empty. An id that is not a
// non-empty string cannot be counted, so it changes nothing (no guess).
async function noteRunningAgent($: any, id: unknown, running: boolean): Promise<void> {
  if (typeof id !== 'string' || id === '') return
  let crossed = false
  await update($, runningAgents, cur => {
    const next = running ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter(a => a !== id)
    crossed = (cur.length === 0) !== (next.length === 0)
    return next
  })
  if (crossed) requestTitleSync($)
}

async function onSubagentChange($: any, e: any, next: any, isStart: boolean) {
  await noteTranscript($, e)
  const r = await next(e)
  // a sub-agent that stopped owes no briefing, and must not make a later restart read as its own
  if (!isStart) await forgetCompactingAgent($, e.agent_id)
  if (!isStart) await markMeasured($)
  detach($, 'Plan refresh', refresh($))
  void watchRelay($)
  return r
}

// The time stamp line of a prompt, the plugin's own (no bundle text): one stamp per prompt (never a tool call), counted from the last one.
async function timeLine($: any): Promise<string> {
  const now = await $.clock.now()
  const offsetMinutes = -new Date(now).getTimezoneOffset()
  // the line is set inside the updater, which sees the last stamp as it is when the write happens
  let line = ''
  await update($, lastStamp, last => {
    const next = nextStamp(now, offsetMinutes, last)
    line = next.line
    return next.state
  })
  return line
}

// The id of one occurrence of a session moment, minted where the occurrence begins (a pending start is made) and sent on every read of it.
const mintMomentId = (): string => `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`

// The tries whose hook runs in this module instance, each with its hook: from before the write that takes it until the hook has ended, however slow it is. A try in `behavior.telling` that is not here has no hook any more (the module was reloaded, or the hook
// threw), and one whose hook the engine gave up has none that anybody reads: it need not wait for that hook to go on, which it may never do.
const running = new Map<string, Teller>()
const hookEnded = (t: MomentTry): boolean => running.get(t.id)?.isStopped() !== false

// The first step of everything that meets the moments' state (a hook that tells something, by its `hookBudget`; a start arriving or made; the plugin's own resume prompt): what a hook that is gone was telling is back where it took it.
// `conversation` is the one that stood as the hook began, whatever arrived since: it is the one the hook tells.
async function settleMoments($: any): Promise<Behavior> {
  let cur: Behavior = await read($, behavior)
  // a value this release did not write is replaced, unread, by one that holds the main conversation (state.ts `HELD_AS_UNREADABLE`)
  if (lacksMoments(cur)) cur = await update($, behavior, now => (lacksMoments(now) ? HELD_AS_UNREADABLE : now))
  if (!cur.telling.some(hookEnded)) return cur
  const settled: Behavior = await update($, behavior, now => triesPutBack(now, hookEnded))
  return { ...settled, conversation: cur.conversation }
}

// The try as it stands now, or null when it is over or nobody hears its hook. A hook's `read` answers every time what stood as the hook began (and its own writes), whatever another hook wrote since; `update` writes on the newest value, or again when it missed
// it, and answers what it wrote. So a question about what others did meanwhile is asked inside an `update`, never of a `read`.
async function tryNow($: any, budget: Budget, { id }: MomentTry): Promise<MomentTry | null> {
  const cur: Behavior = await update($, behavior, now => now)
  return isHeard(cur, budget) ? (cur.telling.find(t => t.id === id) ?? null) : null
}

// The whole of a hook that tells the context `key` something. `build` takes the tries (`takeTry`, into the hook's `budget`) and builds what the hook will say; one last write (state.ts `hookTold`) then decides what of it the answer carries, and makes those tries
// told for good. Whatever throws before that write leaves them undelivered, for the next hook to put back (`settleMoments`). `defers`: nothing is told now, all of it waits for the context's next hook.
async function hookTells($: any, budget: Budget, key: string, build: () => Promise<{ items: Item[]; defers?: boolean }>): Promise<Delivered> {
  try {
    const { items, defers = false } = await build()
    // nothing taken, nothing kept and nothing to keep: no write
    if (budget.tries.size === 0 && !defers && !budget.isStopped() && (await read($, behavior)).kept[key] === undefined && fitDelivery([], items).keep.length === 0) return { items, tries: [], wereKept: [] }
    const now = await $.clock.now()
    let told!: Delivered
    await update($, behavior, cur => {
      const { next, ...delivered } = hookTold(cur, budget, budget.tries, { key, fresh: items, defers }, now)
      told = delivered
      return next
    })
    // what follows the delivery never undoes it: a hold that could not be ended here is ended by the next hook that tells something. The hold first, so its report goes out with the role's
    const reports = told.tries.some(t => (t.marked?.reports.length ?? 0) > 0)
    if (told.tries.length > 0) detach($, 'Reporting what the plugin delivered', releaseWhenDelivered($, MAIN_KEY).then(() => (reports ? flushReports($) : undefined)))
    return told
  } finally {
    for (const id of budget.tries) running.delete(id)
  }
}

// THE take of a try (`takeStart`, `takeOwedMoment`, `takeRole`), or null when there is nothing to take or nobody hears the hook. The updater runs again when another write came first, so what it hands out is set on every run: of two hooks landing together one
// takes it and the other finds nothing.
async function takeTry($: any, budget: Budget, take: (cur: Behavior, by: Teller, id: string) => Behavior): Promise<MomentTry | null> {
  const id = mintMomentId()
  budget.tries.add(id)
  running.set(id, budget)
  const found: { taken: MomentTry | undefined } = { taken: undefined }
  await update($, behavior, cur => {
    const next = take(cur, budget, id)
    found.taken = next.telling.find(t => t.id === id)
    return next
  })
  if (found.taken !== undefined) return found.taken
  budget.tries.delete(id)
  running.delete(id)
  return null
}

// The try could not be told: what it marked is taken back, and a moment's occurrence is owed. False when the try is no longer there (it was owed or ended by something else, which owns the occurrence now) or nobody hears its hook.
async function oweTry($: any, budget: Budget, { id }: MomentTry): Promise<boolean> {
  let mine = false
  await update($, behavior, cur => {
    mine = isHeard(cur, budget) && cur.telling.some(t => t.id === id)
    return tryOwed(cur, budget, id)
  })
  return mine
}

// ... and the context is held with the failure. The line told is the loading line, once per phase (`text`, null once told); null when the try is no longer there. The moment is owed before the hold is placed: `undelivered`, the hold then lasts until it is told.
async function oweHeld($: any, budget: Budget, t: MomentTry, failure: Failure, undelivered: boolean): Promise<{ text: string | null } | null> {
  if (!(await oweTry($, budget, t))) return null
  const { hold } = await holdContext($, MAIN_KEY, failure, undelivered)
  return { text: await holdNotice($, MAIN_KEY, hold, await $.clock.now()) }
}

// The one-shot state reads below take a value and clear it in one write, so two callers landing together get it once. The engine's scan wants each
// `update` to name its atom, so each atom has its own take.
async function takeFinishedAgents($: any): Promise<FinishedAgent[]> {
  let taken: FinishedAgent[] = []
  await update($, finishedAgents, cur => {
    taken = cur
    return []
  })
  return taken
}

// the finish of sub-agents, handed with the main session's next action (a prompt or a tool result): who finished (`extra`: one whose final task notice is this very prompt), then the
// bundle's `subagent.stop` texts once; none when nothing finished since the last action
async function subagentStopEntries($: any, budget: Budget): Promise<string[]> {
  const finished = await takeFinishedAgents($)
  if (finished.length === 0) return []
  // who finished is the `subagent.finished` text, then the `subagent.stop` texts
  const named = await tellEvent($, 'subagent.finished', null, budget, { toldAgain: true, extra: { sub_agent_labels: finished.map(f => f.label).join('; ') } })
  // a held context is told the hold line (once); the finish goes back to be told with the next action once a bundle arrives, never dropped (the call it rode on runs, dan 2026-11-28)
  if (named.kind === 'held') {
    await update($, finishedAgents, cur => [...finished, ...cur])
    return textsOrNotice(named)
  }
  const outcome = await tellEvent($, 'subagent.stop', null, budget, { extra: { sub_agent_id: finished.map(f => f.id).join(', ') } })
  if (outcome.kind === 'held') return [...textsOf(named), ...textsOrNotice(outcome)]
  const texts = [...textsOf(named), ...textsOf(outcome)]
  return texts.length === 0 ? [] : [texts.join('\n\n')]
}

async function takeEndedSession($: any): Promise<string | null> {
  let taken: string | null = null
  await update($, endedSession, cur => {
    taken = cur
    return null
  })
  return taken
}

// A pending session start is told once: the next prompt or tool result, whichever comes first, carries its line beside the stamp (a start with no
// prompt coming, such as a compaction in the middle of a turn, reaches the model on the next tool result). It is gone once taken, so work that throws is one warning line here, never a rejected hook that
// would lose the time stamp beside it.
// A start's texts as groups: the pieces of one text together (a long text is cut into pieces, `entriesOf`), so the resume prompt joins a group's pieces with nothing and the groups with a line break.
type Texts = string[][]
// What a start tells: its texts, and the role its moment's read answered, as entries of their own (none when the role was told already). `tryId`: the try that told its moment; absent when none did
type StartTold = { groups: Texts; role: string[]; tryId?: string }
const toldTexts = (groups: Texts): StartTold => ({ groups, role: [] })

async function renderStart($: any, taken: MomentTry, budget: Budget): Promise<StartTold> {
  try {
    return await sessionContext($, taken, budget)
  } catch (err: any) {
    // a start that could not be read is no start told, never a line of the plugin's own
    return toldTexts((await startUnread($, taken, budget, unreadFailure(err), false)) ?? [])
  }
}

// A start the plugin could not read for, whatever failed, is owed: only an answer that says the session is signed out drops one. A session known to be signed in (`known`, or by its view) is also held, and told the loading line; any other is told nothing.
// The hold is one for a text not yet delivered, so a current bundle never ends it while the start is owed: it lasts until the start is told, or reaches the hold line.
// Null when the try is no longer there.
async function startUnread($: any, taken: MomentTry, budget: Budget, failure: Failure, known: boolean): Promise<Texts | null> {
  if (!known && !(await signedInWithAgent($))) return (await oweTry($, budget, taken)) ? [] : null
  const held = await oweHeld($, budget, taken, failure, true)
  return held === null ? null : asGroups(held.text)
}

const unreadFailure = (err: any): Failure => ({ reason: 'fetch_failed', detail: `reading what this start carries failed (${String(err?.message ?? err).slice(0, CALL_ERROR_MAX)})`, values: {} })

const asGroups = (line: string | null): Texts => (line === null ? [] : [[line]])

// the groups of an outcome's texts (a held context's line is one text of one piece)
function groupsOf(outcome: MomentOutcome): Texts {
  if (outcome.kind !== 'texts') return asGroups(outcome.kind === 'held' ? outcome.text : null)
  const groups: Texts = []
  outcome.entries.forEach((text, i) => {
    if (i > 0 && outcome.groups[i] === outcome.groups[i - 1]) groups[groups.length - 1]!.push(text)
    else groups.push([text])
  })
  return groups
}

// A conversation the plugin's own /clear opened (the ready loop's, or a compaction by clear) is fresh. Any other start is told by its source.
const isFreshStart = (start: NonNullable<PendingStart>): boolean => start.loopReset === true || start.compactionClear === true

// the entries a hook adds to the model's context: the disk notice, the checkout-behind notice and, when there is one, the session start line. The time stamp is no entry of the
// bundle's: the plugin stamps each prompt itself (`timeLine`), whatever the bundle says.
// The start is TAKEN by the hook (`takeTry`) before the start's own slow reads, in the one order of arrival, so two hooks landing together (a fresh desktop session's first prompt runs the hook twice) never both tell it.
async function noticeStartEntries($: any, pending: MomentTry | null, trigger: 'prompt' | 'tool', agent: string, budget: Budget): Promise<Item[]> {
  const disk = await diskEntries($, trigger, agent, budget)
  // only the main agent is told its checkout is behind (the plugin knows the session's folder, never a sub-agent's own)
  const behind = agent === MAIN_AGENT ? await appVersionNotice($, budget) : []
  const head = [...disk, ...behind]
  const start = pending === null ? toldTexts([]) : await renderStart($, pending, budget)
  // the role is an entry of its own, never joined with an event text: the one the start's moment read answered, else told by its own rule (a connect reply that carried it whole has counted it told: `noteConnect`)
  const role = agent === MAIN_AGENT ? await roleEntries($, budget) : []
  return [...asItems(head), ...momentItems({ ...start, entries: start.groups.flat() }), ...role]
}

// what a try told, as the hook's entries: each names its try, whose end before the hook's last write takes them along (`hookTells`)
const momentItems = ({ entries, role, tryId }: { entries: string[]; role: string[]; tryId?: string }): Item[] => [...entries.map(text => ({ text, role: false, tryId })), ...role.map(text => ({ text, role: true, tryId }))]

// The session's role: fetched from the dashboard (`GET /api/plan-sessions/me/role`, as a file) and told as the `session.bind` event, to the main conversation once per role it holds (a plan, a card, or neither),
// again after each compaction or clear of it, and each time as an entry of its own. The role text is never part of the bundle and the plugin keeps no copy of it.
const BIND_EVENT = 'session.bind'
const roleKeyOf = (v: { card: { id: unknown } | null; connected: { id: unknown } | null }): string => (v.card !== null ? `card:${v.card.id}` : v.connected !== null ? `plan:${v.connected.id}` : 'none')

// What the session holds, for the role: what the last connect or session read that changed it named (`connectHeld`) until a load that began after it lands, else the stored view's. The claim of a role and every later comparison read this one key.
async function roleKeyNow($: any): Promise<string> {
  return (await read($, connectHeld))?.key ?? roleKeyOf(await read($, view))
}
// ... as it stands now, also when another hook's connect or a load changed it since this hook began (`tryNow` says why that takes an `update`): what a read of the role is claimed under. The view second, since a load stores it before it clears the connect's key.
async function roleKeyNewest($: any): Promise<string> {
  const named = await update($, connectHeld, cur => cur)
  return named?.key ?? roleKeyOf(await update($, view, cur => cur))
}

// the card among what the session holds, for a text told once per card
const cardOfKey = (key: string): string | null => (key.startsWith('card:') ? key.slice('card:'.length) : null)
const cardNow = async ($: any): Promise<string | null> => cardOfKey(await roleKeyNow($))

// `asked`: what was noted when the answer naming this key was asked for; one noted since is newer, and stands
async function noteRoleKey($: any, key: string, asked?: { token: string } | null): Promise<void> {
  if (key !== (await roleKeyNow($))) {
    const token = `${await $.clock.now()}:${Math.random().toString(36).slice(2)}`
    await update($, connectHeld, cur => (asked !== undefined && cur?.token !== asked?.token ? cur : { key, token }))
  }
  await noteCard($, await cardNow($))
}

// an accepted connect, the model's or the plugin's own, that changes what the session holds is noted as the role key (`connectHeld`), so a hook that runs before the view's refresh lands, or after it failed, finds the key the connect named.
// A connect that changes nothing (a re-connect to what the session already holds, as the plugin's title re-connect is; a sign-in or a watch with no target) never touches it. A leave holds nothing (`none`).
async function noteHeld($: any, e: any, target: ConnectTarget | null, ran: any): Promise<void> {
  const answer = answerOf(ran)
  if (!answer.ok) return
  if (target === null) return
  await noteHolding($, e.disconnect === true ? 'none' : heldKeyOf(answer, target))
}

// The role key of what an accepted connect's answer says the session holds, the card or plan its session row will name too: never the target's own kind, since a connect to a plan sign-off Job card leaves the session on the plan and on no card.
// An answer that names neither leaves only the target to go by.
function heldKeyOf(answer: ToolOutcome, target: ConnectTarget): string {
  const card = connectedCardOf(answer)
  const held = roleKeyOf({ card: card === null ? null : { id: card }, connected: connectedPlanOf(answer) })
  if (held !== 'none') return held
  return target.kind === 'card' ? `card:${target.ref}` : `plan:${target.id}`
}

// what the session holds now, by the role key `key`: noted for the role, and learnt by the tries under way, so none claims a role its read may have answered for what the session held before
async function noteHolding($: any, key: string): Promise<void> {
  await noteRoleKey($, key)
  await update($, behavior, cur => heldNow(cur, key))
}

async function roleEntries($: any, budget: Budget): Promise<Item[]> {
  if (!(await signedInWithAgent($))) return []
  const key = await roleKeyNow($)
  const now = await read($, behavior)
  if (isRoleTold(now, key)) return []
  // a role that failed is told again by the hold's retell, the one retry (the next tool call): this hook starts no fetch of its own
  if ((now.holds[mainContext]?.retell ?? []).some(r => r.event === BIND_EVENT)) return []
  const outcome = await tellEvent($, BIND_EVENT, null, budget)
  // a role that could not be fetched holds the context: the hook tells the loading or hold line once, and the next tool call fetches it again
  return outcome.kind === 'texts' ? momentItems({ entries: [], role: outcome.entries, tryId: outcome.tryId }) : asItems(textsOrNotice(outcome))
}

// A role fetch that failed: a text that cannot be delivered, held with the failure it met (a 426 names the version to update to).
class RoleFetchError extends BundleShapeError {
  constructor(message: string, readonly failure: Failure) {
    super(message)
  }
}

// A read of the role route (`GET /api/plan-sessions/me/role`, as a file), with the plugin's version and what `query` adds, its body read by `readBody`. `api()` reads the reply file and checks it against the sha256 the answer names, so a body
// that fails the check is a failed call. A read that fails or ends past the hook's deadline throws (`what` names it), and the caller holds the context. The deadline only stops the wait: the call itself runs to its end.
async function readRoleRoute<T>($: any, budget: Budget, query: (pluginVersion: string) => Record<string, string>, readBody: (body: unknown) => T, what: string): Promise<T> {
  let failure: Failure | null = null
  const source = await boundedBy($, budget.deadlineAt, briefingSource<T>(async () => {
    const r = await api($, 'GET', ROLE_PATH, { query: query(await pluginVersion($)), reply_to_file: true })
    if (!r.ok) {
      failure = await answerFailure($, r, `${what} (GET ${ROLE_PATH})`)
      throw new Error(errText(r))
    }
    return readBody(r.body)
  }))
  if (!source.ok) {
    const message = `bad_response: the ${what} failed (${source.reason.slice(0, CALL_ERROR_MAX)})`
    throw new RoleFetchError(message, failure ?? { reason: 'fetch_failed', detail: message, values: {} })
  }
  return source.value
}

// The role and the card's policy parts, fetched when `session.bind` is told at a change of what the session holds: the answer's role (none for a session on neither a plan nor a card) and its parts.
const fetchRole = ($: any, budget: Budget): Promise<RoleRead> => readRoleRoute($, budget, roleQuery, readRoleBody, 'role fetch')

// The role read made at a moment: the role, the card's policy parts and the moment's texts, its call-time sections among them. It names the moment's occurrence, so a read repeated after one the hook stopped waiting for (which the dashboard may have finished and
// recorded) is answered that occurrence's texts again, recorded once.
const readMoment = ($: any, at: MomentAt, budget: Budget): Promise<MomentAnswer> => readRoleRoute($, budget, version => momentQuery(version, at), readMomentBody, `read of the ${at.moment} texts`)

// remember the app version a dashboard answer carried (`app_version`, which the MCP copies from the `X-50Arms-Version` header). It adds no request: only answers the session already got
// are read, the model's own `50arms_api` / `session_connect` results and the plugin's own calls (both reach their tool's `tool.call` handler).
async function noteDashboardVersion($: any, version: string | undefined): Promise<void> {
  if (version === undefined) return
  await update($, appVersion, cur => (cur.dashboard === version ? cur : { ...cur, dashboard: version }))
}

// The line telling the agent to rebase, or null. A dashboard version and a folder are compared ONCE (the pair is claimed before the slow reads, so hooks landing together tell it once, and a
// pair already compared costs nothing): the checkout's version is `<git toplevel>/50ARMS_VERSION`, and a repo without that file carries none. A new dashboard version or another folder compares again.
async function appVersionNotice($: any, budget: Budget): Promise<string[]> {
  const dashboard = (await read($, appVersion)).dashboard
  if (dashboard === null) return []
  const cwd = String(await $.session.cwd())
  const pair = `${dashboard}\n${cwd}`
  const claim = { won: false }
  await update($, appVersion, cur => {
    if (cur.checked === pair) return cur
    claim.won = true
    return { ...cur, checked: pair }
  })
  if (!claim.won) return []
  try {
    const behind = checkoutBehind(await checkoutVersionText($, cwd), dashboard)
    return behind === null ? [] : textsOrNotice(await tellEvent($, 'checkout.behind', null, budget, { extra: { dashboard_version: behind.dashboard, checkout_version: behind.checkout } }))
  } catch (err: any) {
    return [versionFaultLine(dashboard, String(err?.message ?? err))]
  }
}

// the content of the checkout's version file, or null when the folder is no git checkout or the repo has no such file
async function checkoutVersionText($: any, cwd: string): Promise<string | null> {
  const top = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd, timeoutMs: GIT_STATUS_TIMEOUT_MS })
  if (top.exitCode !== 0) return null
  const path = `${String(top.stdout).trim()}/${APP_VERSION_FILE}`
  return (await $.fs.exists(path)) ? String(await $.fs.read(path)) : null
}

// The machine's free-space notice (hooks/context/disk.ts), in every repo: a person's prompt, a session start (it clears the memory, so the first
// tool call after it tells) and autonomous tool calls, sub-agents' included. A tool call answers from the last measurement and, once it is older
// than DISK_MEASURE_MS, refreshes it in the background (a person's prompt measures again before it answers). An unchanged notice is repeated to
// the same agent only after DISK_REPEAT_MS.
async function diskEntries($: any, trigger: 'prompt' | 'tool', agent: string, budget: Budget): Promise<string[]> {
  const now = await $.clock.now()
  const facts = await diskReading($, trigger, now)
  let tell = false
  await update($, diskTold, told => {
    const d = diskDecision(diskKey(facts), now, told, trigger, agent)
    tell = d.line !== null
    return d.told
  })
  if (!tell) return []
  // the window is the more urgent, then the plugin's own fault lines, then the free space; every sentence about them is the bundle's
  const agentId = agent === MAIN_AGENT ? null : agent
  const entries: string[] = []
  if (facts.window !== null) entries.push(...textsOrNotice(await tellEvent($, 'disk.maintenance_window', agentId, budget, { extra: { window_opened_at: facts.window.openedAt, window_reason: facts.window.reason } })))
  entries.push(...facts.floor)
  if (facts.low !== null) {
    entries.push(...textsOrNotice(await tellEvent($, 'disk.low', agentId, budget, { extra: { disk_free_amount: facts.low.free, disk_floor_amount: facts.low.floor } })))
    if (facts.low.hardMinimum !== null) entries.push(...textsOrNotice(await tellEvent($, 'disk.below_hard_minimum', agentId, budget, { extra: { disk_hard_minimum_amount: facts.low.hardMinimum } })))
  }
  return entries
}

async function diskReading($: any, trigger: 'prompt' | 'tool', now: number): Promise<DiskFacts> {
  const last = await read($, diskMeasured)
  if (trigger === 'tool' && last !== null) {
    if (now - last.at >= DISK_MEASURE_MS) detach($, 'Disk check', probeDisk($))
    return last.facts
  }
  return probeDisk($)
}

// What is running now, by session, so concurrent hooks share one probe and one home lookup instead of each starting their own.
const diskProbes = new Map<string, Promise<DiskFacts>>()
const homeLookups = new Map<string, Promise<string | null>>()
function sharedRun<T>(running: Map<string, Promise<T>>, key: string, run: () => Promise<T>): Promise<T> {
  const found = running.get(key)
  if (found !== undefined) return found
  const started = run().finally(() => running.delete(key))
  running.set(key, started)
  return started
}

async function probeDisk($: any): Promise<DiskFacts> {
  return sharedRun(diskProbes, String(await $.session.id()), async () => {
    const measured = await measureDisk($)
    const at = await $.clock.now()
    await update($, diskMeasured, () => ({ facts: measured.facts, freeBytes: measured.freeBytes, at }))
    return measured.facts
  })
}

const WSL_INTEROP_TIMEOUT_MS = 10_000
const DISK_PROBE_TIMEOUT_MS = 10_000
const WSL_USERS_DIR = '/mnt/c/Users'

// '' for a machine this policy does not concern (no C:, or no Windows home holding a `.danxbot` directory: the machine has not opted in to 50 Arms'
// machine tooling) or when all is well; else the notice. Every fault is ONE line, never silence.
async function measureDisk($: any): Promise<{ facts: DiskFacts; freeBytes: number | null }> {
  try {
    // each variable by its own literal name: `$.env.get` takes a literal so the variables a module reads can be listed
    const env: DiskEnv = {
      SystemDrive: await $.env.get('SystemDrive'),
      WSL_DISTRO_NAME: await $.env.get('WSL_DISTRO_NAME'),
      USERPROFILE: await $.env.get('USERPROFILE'),
      DANXBOT_DISK_FLOOR_GIB: await $.env.get('DANXBOT_DISK_FLOOR_GIB'),
      DANXBOT_DISK_HARD_MINIMUM_GIB: await $.env.get('DANXBOT_DISK_HARD_MINIMUM_GIB'),
    }
    const kind = hostKindOf(env)
    if (kind === null) return { facts: NO_DISK_FACTS, freeBytes: null }
    const home = await machineHome($, kind, env)
    if (home === null) return { facts: NO_DISK_FACTS, freeBytes: null }
    const dir = joinPath(kind, home, '.danxbot')
    const floorsPath = joinPath(kind, dir, 'machine-disk-floors')
    const windowPath = joinPath(kind, dir, 'compaction-window')
    const floorsText = (await $.fs.exists(floorsPath)) ? String(await $.fs.read(floorsPath)) : null
    const windowText = (await $.fs.exists(windowPath)) ? String(await $.fs.read(windowPath)) : null
    // `$` has no statfs: the system drive's free space is asked of a bounded process (powershell.exe, or df in WSL)
    const free = await $.process.run(freeSpaceArgv(kind, env), { timeoutMs: DISK_PROBE_TIMEOUT_MS })
    if (free.exitCode !== 0) throw new Error(`the free-space command exited ${free.exitCode}`)
    const freeBytes = parseFreeBytes(free.stdout)
    return { facts: diskNotice({ env, freeBytes, floorsText, floorsPath, windowText }), freeBytes }
  } catch (err) {
    return { facts: diskFault(err), freeBytes: null }
  }
}

// The Windows home that holds `.danxbot`, or null when the machine has not opted in. Found and failed answers are kept for the session (a stalled
// interop call is never retried per tool call); "not opted in" is asked again, which costs a directory listing and never an interop call.
async function machineHome($: any, kind: HostKind, env: DiskEnv): Promise<string | null> {
  return sharedRun(homeLookups, String(await $.session.id()), async () => {
    const kept = await read($, diskHome)
    if (kept !== null) {
      if ('fault' in kept) throw new Error(kept.fault)
      return kept.home
    }
    try {
      const home = kind === 'windows' ? await windowsProfileHome($, env) : await wslHome($)
      if (home !== null) await update($, diskHome, () => ({ home }))
      return home
    } catch (err: any) {
      await update($, diskHome, () => ({ fault: String(err?.message ?? err) }))
      throw err
    }
  })
}

async function windowsProfileHome($: any, env: DiskEnv): Promise<string | null> {
  if (!env.USERPROFILE) throw new Error('USERPROFILE is not set, so the Windows home cannot be located')
  return (await $.fs.exists(joinPath('windows', env.USERPROFILE, '.danxbot'))) ? env.USERPROFILE : null
}

// In WSL the opt-in is decided from the mounted C: alone: the user folders holding `.danxbot`. No interop call happens before that, so a machine
// that has not opted in is never told anything, even with interop off. Only several candidates need cmd.exe, to say which one is the signed-in user's.
async function wslHome($: any): Promise<string | null> {
  if (!(await $.fs.exists(WSL_USERS_DIR))) return null
  const candidates: string[] = []
  for (const entry of await $.fs.list(WSL_USERS_DIR)) {
    if (entry.kind === 'dir' && (await $.fs.exists(joinPath('wsl', WSL_USERS_DIR, entry.name, '.danxbot')))) candidates.push(joinPath('wsl', WSL_USERS_DIR, entry.name))
  }
  if (candidates.length <= 1) return candidates[0] ?? null
  const cmd = await $.process.run(['cmd.exe', '/c', 'echo %USERPROFILE%'], { timeoutMs: WSL_INTEROP_TIMEOUT_MS })
  if (cmd.exitCode !== 0) throw new Error(`cmd.exe exited ${cmd.exitCode}`)
  const converted = await $.process.run(['wslpath', '-u', parseWindowsProfile(cmd.stdout)], { timeoutMs: WSL_INTEROP_TIMEOUT_MS })
  if (converted.exitCode !== 0) throw new Error(`wslpath exited ${converted.exitCode}`)
  const profile = String(converted.stdout).trim()
  const chosen = candidates.find(c => c.toLowerCase() === profile.toLowerCase())
  if (chosen === undefined) throw new Error(`the Windows home ${profile} has no .danxbot directory, but ${candidates.join(' and ')} do`)
  return chosen
}

// the prompt as typed (a task notification included) reaches the model with its time beside it, and with the session start it carries, if any.
// The desktop app's notice that a side session this session started ended a turn arrives as a prompt too, and it also carries the reminder to
// archive that session once its work is finished (the registry's side_session_turn_end text). A finished sub-agent's reminder to record its result,
// owed by the main session, rides this prompt too when it has not ridden a tool result.
async function onPromptStamp($: any, e: any, next: any) {
  // runs beside the reads below, and is over, or past its wait, before the prompt enters: an agreed clear that has not run is taken back before the turn its person starts
  const reporting = reportTyped($, e)
  // noted before the turn this message starts: a question of that turn answers them
  if (personMessageOf(e.origin, e.text) !== null) {
    const now = await $.clock.now()
    await update($, personPresence, cur => personWrote(cur, now, String(e.text), e.turnId !== undefined))
    keepWroteAt($)
  }
  // a person's message ends a Stop's leave of the ready loop (Claude Code dropped the plugin's prompts until it); the loop starts detached, so it never holds the prompt
  readyStopped = false
  $.clock.after(0, () => detach($, 'Ready list', ensureReadyLoop($)))
  if (!raisedByPlugin(next.origin, e)) $.clock.after(0, () => detach($, 'Update notice', updateNoticeAtTurn($)))
  // from here no leave starts until this prompt's turn has begun, and one under way is over, and told, before the prompt enters (`leaveOwed`)
  const beginning = {}
  turnBeginning = beginning
  await leaveSettled($)
  const budget = await hookBudget($, next.signal)
  // the clock is stamped and the start taken (`promptItems`) in the one order of arrival, before the start's own slow reads: of two prompts landing together, whoever takes the first stamp also takes the start
  // the stamp is the plugin's own line, no bundle text. It comes first, and it is no item of `hookTells`: kept for a later hook it would tell the wrong time
  const stamp = await timeLine($)
  // the report's own answer can hold a text for the model, so it is waited for before what this prompt tells is settled; a text whose answer comes later waits for the next prompt
  let answered: string[] = []
  const told = await hookTells($, budget, MAIN_KEY, async () => {
    const items = await promptItems($, e, budget)
    await reporting
    answered = await personContextsNow($)
    return { items: [...items, ...contextItems(answered)] }
  })
  // why the update still waits: the plugin's own line, like the stamp
  const owed = await claimOwedReason($)
  let entered = false
  try {
    const r = await next({ ...e, context: [...(e.context ?? []), stamp, ...(owed === null ? [] : [owed.text]), ...told.items.map(i => i.text)] })
    entered = r?.drop === undefined
    if (!entered) await update($, personPresence, presenceNoTurn)
    if (entered && owed !== null && !budget.isStopped()) await reasonTold($, owed)
    // only a prompt that entered carried them: after any other, and one whose hook the engine gave up, they still wait
    if (entered && answered.length > 0 && !budget.isStopped()) await update($, personContexts, cur => contextsLeft(cur, answered))
    return r
  } finally {
    if (owed !== null) isReasonBeingTold = false
    // a prompt can also start no turn (a local command): what it held back is then left a moment later
    $.clock.after(entered ? TURN_BEGINS_MS : 0, () => detach($, 'Leaving a card worktree', noTurnBegan($, beginning)))
    // a prompt that did not enter (a hook or a settings hook beneath blocked it, a Stop stands) told nothing
    if (!entered && told.tries.length + told.wereKept.length > 0) await update($, behavior, cur => promptRefused(cur, budget, told))
  }
}

// What a prompt of the main conversation tells after its time stamp: what the bundle tells at a prompt, or the line that holds it, then the rest
async function promptItems($: any, e: any, budget: Budget): Promise<Item[]> {
  const pending = await takeTry($, budget, takeStart)
  const signedIn = await signedInWithAgent($)
  // the finish this prompt announces waits with the others before anything is told, so a held context's line counts it as owed
  const notice = taskNoticeOf(e.origin, e.text)
  const finished = await finishNoticeLabel($, notice)
  if (finished.length > 0) await update($, finishedAgents, cur => [...cur, ...finished])
  const bundled = signedIn ? textsOrNotice(await tellEvent($, 'prompt.submit', null, budget, { waitMs: pending === null ? BUNDLE_WAIT_MS : CONTEXT_DEADLINE_MS })) : []
  // the moments the conversation still owes ride with the prompt, as the start events it was owed did
  const owed = await owedMomentEntries($, budget)
  const owedItems = [...owed.items, ...(owed.held === null || owed.held.text === null ? [] : asItems([owed.held.text]))]
  const entries = await noticeStartEntries($, pending, 'prompt', MAIN_AGENT, budget)
  const side = isSideSessionNotice(e.text) && signedIn ? textsOf(await tellEvent($, 'side_session.turn_end', null, budget)) : []
  const stopped = await subagentStopEntries($, budget)
  return [...asItems(bundled), ...owedItems, ...entries, ...asItems(side), ...asItems(stopped), ...asItems(await waitLines($, notice))]
}

// the texts the bundle tells for a finished tool call of a signed-in session: the matcher fields are the tool, its command and its path
async function toolBundleTexts($: any, e: any, budget: Budget): Promise<string[]> {
  if (!(await signedInWithAgent($))) return []
  const matchers: Record<string, string> = { tool_name: String(e.tool) }
  if (typeof e.command === 'string') matchers.tool_command = e.command
  const path = typeof e.file_path === 'string' ? e.file_path : typeof e.path === 'string' ? e.path : null
  if (path !== null) matchers.tool_path = path
  // a delivery that failed is told as the hold line (textsOrNotice, once) and kept on the hold to be told again, never dropped
  const texts = [...textsOrNotice(await tellEvent($, 'tool.before', e.agentId, budget, { matchers })), ...textsOrNotice(await tellEvent($, 'tool.after', e.agentId, budget, { matchers }))]
  if (e.tool === 'Skill' && typeof e.skill === 'string') texts.push(...textsOrNotice(await tellEvent($, 'skill.loaded', e.agentId, budget, { extra: { skill_name: e.skill } })))
  return texts
}

// a tool call's result is never stamped; the MAIN loop's result carries the session start, if any, the disk notice, and
// a finished sub-agent's reminder to record its result; a denied call has no result to put them beside. A call with an `agentId` is a sub-agent's or an engine fork's, and the start and the reminder are the main session's
async function onToolStamp($: any, e: any, next: any) {
  // a plugin's own `$.mcp.call` (this one's dashboard reads) is raised as a `tool.call` too, with no agentId. Its result goes to the plugin,
  // never the model, so the start text or a reminder put beside it is lost. The signal is the
  // documented `next.origin` (`e.origin` does not exist on tool.call): `engine` for the model's call, the plugin's name for one it raised (probed against the real engine). These calls also carry `toolu_plugin_` ids on 2.1.295, which is not relied on.
  // Returning here also skips the session start, the disk notice and the finished sub-agent's reminder, which would be lost. A test pins that it is seated.
  if (raisedByPlugin(next.origin, e)) return next(e)
  const budget = await hookBudget($, next.signal)
  const key = agentKeyOf(e.agentId)
  let notice: Item[] = []
  let r: any
  try {
    // the call runs inside: what is told before it is told for good only with its result, so a call the person stops, however long it ran, loses none of it
    const told = await hookTells($, budget, key, async () => {
      // dan, 2026-11-28: every call runs. A held context is told so beside the result (noticeBeforeTool), never refused
      notice = await noticeBeforeTool($, e.agentId, budget)
      r = await next(e)
      return toolItems($, e, r, notice, budget)
    })
    if (r.deny !== undefined) return told.items.length === 0 ? r : { ...r, deny: `${r.deny}\n\n${told.items.map(i => i.text).join('\n\n')}` }
    // why the update still waits: the plugin's own line; a call the person stopped leaves it owed
    const owed = e.agentId === undefined && !budget.isStopped() ? await takeOwedReason($) : null
    // the loading and hold lines lead the result, as they always did
    return { ...r, context: [...told.items.filter(i => i.lead === true).map(i => i.text), ...(r.context ?? []), ...told.items.filter(i => i.lead !== true).map(i => i.text), ...(owed === null ? [] : [owed])] }
  } catch (err: any) {
    // what the notice holds besides moments was counted told before the call ran: a step that throws now leaves it for the context's next hook (its tries are put back by themselves)
    await update($, behavior, cur => keepItems(cur, key, notice.filter(i => i.tryId === undefined)))
    throw err
  }
}

// what the finished call `r` has to tell the model, `notice` (built before it ran) with it
async function toolItems($: any, e: any, r: any, notice: Item[], budget: Budget): Promise<{ items: Item[]; defers?: boolean }> {
  // a background shell a ready-agent loop must not reset under, whether or not the loop is on yet: `reportShellEnds` clears the list
  if (r.deny === undefined && typeof r.result?.backgroundTaskId === 'string') {
    const started = r.result.backgroundTaskId as string
    const startedAt = await $.clock.now()
    await update($, shellStarts, cur => (cur[started] === undefined ? { ...cur, [started]: { label: labelOf(e.description), startedAt } } : cur))
    await update($, readyShells, cur => (cur.includes(started) ? cur : [...cur, started]))
  }
  // the main loop's result carries the notes appended so far: they are read, so the turn end asks the engine only about notes after the last result (a sub-agent's or a fork's result is not the main loop's)
  // asked inside an `update`: a `read` shows the turn as this hook began, without a note appended while the tool ran
  if (e.agentId === undefined) {
    let shown: string[] = []
    await update($, turn, cur => {
      shown = shownReportsOf(cur, cur.pending)
      return toolResultSent(cur)
    })
    if (shown.length > 0) detach($, SHOWN_TASK, reportShown($, shown))
  }
  // a background shell's start, and a working sub-agent's liveness
  detach($, '50 Arms activity report', reportShellStart($, e, r))
  if (e.agentId !== undefined) detach($, '50 Arms activity report', reportSubagentAlive($, e.agentId))
  // a call another hook or the person denied still carries the notice
  if (r.deny !== undefined) return { items: notice }
  // the model's own connect whose reply carries the role whole has told it: it is not told again beside that very result, and the next hook finds it told.
  // It is counted before anything else of this result is told, so a held context's line never calls that role owed
  const connected = e.agentId === undefined ? await noteConnect($, e, r, budget) : { told: false, notice: [] as Item[] }
  // a sub-agent's compaction briefs that sub-agent, in its own tool result
  const briefing = e.agentId === undefined ? null : await takeAgentBriefing($, e.agentId, budget)
  // what the bundle tells at this call: the tool events (matched by the tool, its command and its path) and, for a skill, the skill's own
  const bundled = await toolBundleTexts($, e, budget)
  // a finished sub-agent's reminder to record its result is the MAIN session's, handed with its next action
  const stopped = e.agentId === undefined ? await subagentStopEntries($, budget) : []
  const start = e.agentId === undefined ? await noticeStartEntries($, await takeTry($, budget, takeStart), 'tool', MAIN_AGENT, budget) : await noticeStartEntries($, null, 'tool', e.agentId, budget)
  // a connect's result whose role is whole is already large, and how much one result and the plugin's entries may carry together is unmeasured: all of these ride the next hook
  return { items: [...notice, ...connected.notice, ...start, ...asItems(briefing === null ? [] : [briefing]), ...asItems(bundled), ...asItems(stopped)], defers: connected.told }
}

// what the dashboard says of this session's plan. `signed-out`: the session holds no usable key (never approved, or lapsed): a session start gives it the one sign-in invitation. `silent`:
// nothing can be said, never a line: a person revoked its key, or the agent gate holds it (its own tools already tell the model). `failed`: the read itself broke (a dashboard fault).
// `connected` carries the plan the session is on (the relay starts from it); `unreachable` is the plugin's server not connected yet (quiet to
// the model, retried by the relay's start).
// `me`: the whole answer, for the ask that stands for a session holding nothing (`standingAskOf`).
// `roleKey`: what the session's row says it holds, for the role (`roleKeyOf`): a session on no plan can hold a card.
type SessionPlan = { kind: 'connected'; planId: number; roleKey: string } | { kind: 'not-connected'; roleKey: string; me: unknown } | { kind: 'signed-out' } | { kind: 'silent' } | { kind: 'unreachable' } | { kind: 'failed'; reason: string; refusal?: Refusal }

// The ONE place a key that is gone or revoked is made quiet (its own tools say so, never a failure line): this read is the first of every
// context lookup, so a later read that finds the key gone in between is an ordinary failure line.
// a `GET /api/plan-sessions/me` answer that carries no `session` field at all (a null one is a session on no row) is malformed
const ME_NO_SESSION = 'bad_response: GET /api/plan-sessions/me answered no session field'
function meLacksSession(r: Api): boolean {
  return !('session' in (r.body ?? {}))
}

function meIsQuiet(r: Api): boolean {
  return isSignedOut(r) || outcomeRevokedBy(r) !== null || agentBlockOf(r) !== null
}

async function sessionPlan($: any): Promise<SessionPlan> {
  const r = await api($, 'GET', '/api/plan-sessions/me')
  if (r.unreachable === true) return { kind: 'unreachable' }
  if (isSignedOut(r)) return { kind: 'signed-out' }
  // the agent gate holds the session (no team agent yet, or a resume after the agent was released): quiet here, because the dashboard's 403 {state, instruction} on the model's first dashboard call is what tells the model what to do
  if (meIsQuiet(r)) return { kind: 'silent' }
  if (!r.ok) return { kind: 'failed', reason: errText(r), refusal: r.refusal }
  if (meLacksSession(r)) return { kind: 'failed', reason: ME_NO_SESSION }
  const holds = readSessionHolds(r.body.session)
  if ('error' in holds) return { kind: 'failed', reason: `bad_response: ${holds.error}` }
  // a session with no row, or a registered one on no plan (it holds a team agent, a stand-alone card, or neither yet: a row whose plan_id is null)
  const planId = r.body.session === null ? null : r.body.session.plan_id
  if (planId === null) return { kind: 'not-connected', roleKey: roleKeyOf({ card: holds.card, connected: null }), me: r.body }
  return typeof planId === 'number' ? { kind: 'connected', planId, roleKey: roleKeyOf({ card: holds.card, connected: { id: planId } }) } : { kind: 'failed', reason: 'bad_response: GET /api/plan-sessions/me answered a session whose plan_id is neither a plan id nor null' }
}

// Whether the session is KNOWN to be on a plan without asking the dashboard: the connection record the dashboard MCP server writes
// at `session_connect` (`~/.config/danxbot/plan-sessions/<session id>.json`, only its existence is
// read). It decides who a dashboard fault speaks to: a connected session gets one warning line, any other stays silent.
async function isPlanConnected($: any, id: string, resolve: boolean = true): Promise<boolean> {
  const home = await homeDir($)
  const path = home === null ? null : sessionFilePath(home, 'plan-sessions', id)
  // an id that names no file has no connection record
  if (path === null) return false
  if (await $.fs.exists(path)) return true
  if (!resolve) return false
  // after a /clear the record is under the MCP server's own id
  const own = (await mcpSessionId($, id)).id
  return own !== id && $.fs.exists(sessionFilePath(home!, 'plan-sessions', own)!)
}

// The id the MCP server writes its per-session files under, for the engine's session `id`. Those files are named by the id the server booted with; a /clear changes `$.session.id()` and not the
// server's id (measured on claude.exe 2.1.308/2.1.309), so a reader that names a file by `$.session.id()` finds nothing after a /clear. Local first: when `id`'s own compaction file exists the server
// runs under `id` (no read). Otherwise, for the live session only, the dashboard's row of this session names the server's id (`sessionIdOf`), asked once and kept; a failed ask is retried after
// MCP_ID_RETRY_MS. Anything it cannot establish answers `id` itself, so the readers fail open exactly as before. An id other than the live one (a predecessor) cannot ask and is its own.
async function mcpSessionId($: any, id: string): Promise<{ id: string; fault: string | null }> {
  const home = await homeDir($)
  const own = home === null ? null : sessionFilePath(home, 'compaction', id)
  if (own === null || (await $.fs.exists(own)) || id !== String(await $.session.id())) return { id, fault: null }
  if ((await read($, bootEngineId)) === id) return { id, fault: null }
  const known = (await read($, mcpIds))[id]
  if (known !== undefined && 'id' in known) return { id: known.id, fault: null }
  const now = await $.clock.now()
  if (known !== undefined && now - known.failedAt < MCP_ID_RETRY_MS) return { id, fault: known.fault }
  let found: string | null = null
  let fault: string | null = null
  try {
    const me = await api($, 'GET', '/api/plan-sessions/me')
    // the same sorting as sessionPlan: a plugin server not there, a gone or revoked key and the agent gate are quiet (the engine's id stands); only a real dashboard fault is told
    if (me.unreachable === true || meIsQuiet(me)) {
      // nothing to say
    } else if (!me.ok) fault = errText(me).slice(0, TOAST_ERROR_MAX)
    else if (meLacksSession(me)) fault = ME_NO_SESSION
    else if (me.body.session !== null) found = sessionIdOf(me.body.session)
  } catch (err: any) {
    fault = errMessage(err).slice(0, TOAST_ERROR_MAX)
  }
  await update($, mcpIds, cur => ({ ...cur, [id]: found === null ? { failedAt: now, fault } : { id: found } }))
  return { id: found ?? id, fault: found === null ? fault : null }
}

// The home directory the session's MCP server keeps its per-session files under (`sessionFilePath`): HOME, else Windows' USERPROFILE; null when neither names one.
async function homeDir($: any): Promise<string | null> {
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  return typeof home === 'string' && home !== '' ? home : null
}

// What a session start's wait for the plugin's server came to: it is there, its environment was unloaded, or the deadline came first.
type ServerState = 'ready' | 'unloaded' | 'not-yet'

// A session START may reach its hook before the plugin's own server has connected: one of the server's tools shows in the session's tool list once it has (a session with no key is served only the
// bootstrap tools, so that is a server that is there, not an absent one). Polled until `deadlineAt`, the hook's one deadline (its `Budget`), and not a tick after. A sub-agent's start is mid-session
// and does not call this.
async function serverState($: any, deadlineAt: number): Promise<ServerState> {
  const standing = await untilStanding($, deadlineAt, s => s !== 'absent')
  // the wait rejects when the plugin's environment is unloaded (a reload): this start's lookup ends with it
  return standing === 'unloaded' ? 'unloaded' : standing === 'absent' ? 'not-yet' : 'ready'
}

// ONE deadline over the plugin's own work in a context lookup, as the bash hook's `timeout 8s` was: a hung dashboard answers `late()` instead of
// holding the start, however many reads the work makes (the plugin puts no time limit on one read, and whether the engine bounds one is UNVERIFIED).
async function withinDeadline<T>($: any, ms: number, work: Promise<T>, late: () => T): Promise<T> {
  let cancel = () => {}
  const timedOut = new Promise<T>(resolve => {
    const timer = $.clock.after(ms, () => resolve(late()))
    cancel = () => timer.cancel()
  })
  try {
    return await Promise.race([work, timedOut])
  } finally {
    cancel()
  }
}

const toldLine = (t: Told, failure: (reason: string) => string): string | null => {
  if (t.kind === 'text') return t.text
  return t.kind === 'failed' ? failure(t.reason) : null
}

// a session that is not on a plan (or has no key yet) but replaced one that was is told which plan and what waits there. The
// session's own dashboard server finds the earlier session and answers; its `restart_notice` tool works before sign-in and owns its
// lookup's 8 s deadline (a `lookup_timeout` stop carries the server's fix text), so the plugin sets no deadline of its own around the call. A stop
// it answers, or a call that fails, is one warning line, never quiet. The arguments depend on how the session started (restartAsk).
async function restartNotice($: any, asked: RestartAsk): Promise<string | null> {
  let told: Told
  if (asked.kind === 'failed') {
    told = asked
  } else {
    try {
      const answer = await $.mcp.call(SERVER, RESTART_NOTICE_TOOL, asked.args)
      told = restartNoticeText(answer, await updateIsComing($))
    } catch (err: any) {
      const message = String(err?.message ?? err)
      const refusal = classifierRefusal(message)
      // a refused call says the person's sentence, the session's line carries the fix
      told = { kind: 'failed', reason: refusal === null ? `error: ${message.slice(0, CALL_ERROR_MAX)}` : `${BLOCKED_LINE} ${refusal.fix}` }
    }
  }
  return toldLine(told, restartFailureLine)
}

// What the plugin's own reads of a session start came to: the lines and the role to tell, and whether the restart notice is to be asked next.
type StartReads = { lines: Texts; role: string[]; askRestart: boolean; tryId?: string }

// A /clear: it has no event text, and it is a restart only when the session it ended was on a plan (that session's connection record is on disk),
// which is also what names the predecessor to the server. Any other clear is quiet, the server is never asked.
async function clearNotice($: any, start: NonNullable<PendingStart>, deadlineAt: number): Promise<string | null> {
  const ended = start.predecessorId
  if (ended === null || !(await isPlanConnected($, ended)) || (await isPlanConnected($, start.sessionId, false))) return null
  const server = await serverState($, deadlineAt)
  if (server === 'unloaded') return null
  if (server === 'not-yet') return restartFailureLine(SERVER_NOT_CONNECTED_REASON)
  return restartNotice($, { kind: 'ask', args: { predecessor_id: ended } })
}

// The reads a pending start asks of the dashboard: the wait for the plugin's server, the plan read and the moment's read share ONE deadline, the hook's (`budget.deadlineAt`), which the hook's own bundle wait obeys too. A session
// the plan read finds signed in is told the moment's texts, on a plan or not; one on no plan then also asks the restart notice. Whatever fails before
// the plan read answers, the moment is owed: a session KNOWN to be on a plan (its record on disk) is also held; any other is told nothing and, on a start
// or resume whose plan read the dashboard answered with a failure, still asks the restart notice, which is the server's own lookup and needs neither the dashboard read nor a key.
async function sessionContext($: any, taken: MomentTry, budget: Budget): Promise<StartTold> {
  const at = taken.at as MomentAt
  const start = taken.start as NonNullable<PendingStart>
  // a clear a person typed is told the clear's texts and, when it ended a session on a plan, the restart notice
  const clear = asGroups(start.source === 'clear' && !isFreshStart(start) ? await clearNotice($, start, budget.deadlineAt) : null)
  const deadlineAt = budget.deadlineAt
  const connected = await isPlanConnected($, start.sessionId)
  // a sign-in's start is the same session going on: it asks no restart notice; a compaction and a clear are the same session too
  const askRestart = start.source !== 'compact' && start.source !== 'clear' && start.source !== SIGN_IN_SOURCE && !isFreshStart(start)
  // set once the session read says the session is signed in: a start given up from there is a known session's, whatever its view or its connection record say
  let signedIn = false
  const fault = (failure: Failure): Promise<Texts | null> => startUnread($, taken, budget, failure, connected || signedIn)
  const unreachable = async (): Promise<Failure> => fetchFailureOf({ status: 0, body: {}, serverNotConnected: true, classifierRefused: false, keyRevoked: false, staleMcp: false, relayDown: await relayDownOf($) })
  const server = await serverState($, deadlineAt)
  if (server === 'unloaded') {
    await oweTry($, budget, taken)
    return toldTexts(clear)
  }
  if (server === 'not-yet') return toldTexts([...((await fault(await unreachable())) ?? []), ...clear])
  const reads = async (): Promise<StartReads> => {
    const heldBefore = await read($, connectHeld)
    const plan = await sessionPlan($)
    // the server lists its tools but cannot be asked: a sign-in has just been completed and the dashboard tools are not listed yet (or the server went away since). The start is owed like any other that could not be read, and the first hook after the
    // load that finds the session signed in reads it, with the id it has. It asks no restart notice, as a sign-in's start asks none
    if (plan.kind === 'unreachable') return { lines: (await fault(await unreachable())) ?? [], role: [], askRestart: false }
    if (plan.kind === 'failed') {
      const failure: Failure = { reason: 'fetch_failed', detail: `the session could not be read (${plan.reason.slice(0, CALL_ERROR_MAX)})`, values: {} }
      return { lines: (await fault(failure)) ?? [], role: [], askRestart: !connected && askRestart }
    }
    if (plan.kind === 'signed-out' || plan.kind === 'silent') {
      await oweAtSignIn($, taken, budget)
      // a signed-out resume is the one a restart leaves without a key: the notice is for it. A signed-out startup carries the one invitation to sign in and nothing else: no notice, no lookup, no failure line
      return plan.kind === 'signed-out' && start.source === 'startup' ? { lines: [[SIGN_IN_INVITATION]], role: [], askRestart: false } : { lines: [], role: [], askRestart }
    }
    signedIn = true
    // the deadline passed meanwhile, the conversation was replaced or the person stopped this hook: the moment is another hook's to tell
    if ((await tryNow($, budget, taken)) === null) return { lines: [], role: [], askRestart: false }
    // a key that works asks for the start texts now, so none are owed to a sign-in
    await update($, mantraOwed, () => false)
    // the role is claimed under what the row just read says the session holds, which the stored view says only once a load has landed. A connect made while the row was read is newer than it
    await noteRoleKey($, plan.roleKey, heldBefore)
    // the moment's texts, read with the role, its bundle wait within what is left of the deadline; a session on no plan also asks the restart notice, if it replaced one that was on a plan
    const outcome = await tellMoment($, taken, at, budget, CONTEXT_DEADLINE_MS)
    return { lines: groupsOf(outcome), ...(outcome.kind === 'texts' ? { role: outcome.role, tryId: taken.id } : { role: [] }), askRestart: outcome.kind !== 'gone' && plan.kind === 'not-connected' && askRestart }
  }
  const pending = reads()
  let done = await withinDeadline<StartReads | null>($, Math.max(deadlineAt - (await $.clock.now()), 0), pending, () => null)
  if (done === null) {
    // the reads outlast the hook's deadline: the start is owed (AC 72591), and the try, which goes on in the background, finds itself gone and changes nothing. No restart notice, which has its own 8 s
    const late = await fault(timeoutFailure(await relayDownOf($)))
    if (late !== null) return toldTexts([...late, ...clear])
    // the try was over already: it had owed the start itself, and its answer, with the loading line, is this hook's (or the conversation was replaced, and it tells nothing)
    done = await pending
  }
  const notice = done.askRestart ? await restartNotice($, restartAsk(start)) : null
  return { groups: [...done.lines, ...asGroups(notice), ...clear], role: done.role, ...(done.tryId === undefined ? {} : { tryId: done.tryId }) }
}

// The session turned out signed out: its start is told once it signs in (`mantraOwed`, giveOwedMantra), so its try ends here (state.ts `tryForSignIn`). A start that another hook told or took meanwhile is left alone.
async function oweAtSignIn($: any, taken: MomentTry, budget: Budget): Promise<void> {
  let mine = false
  await update($, behavior, cur => {
    const next = tryForSignIn(cur, budget, taken)
    mine = next !== cur
    return next
  })
  if (mine) await update($, mantraOwed, () => true)
}

// the entries still within COMPACTING_NOTE_TTL_MS
function liveCompacting(cur: CompactingState, now: number): CompactingState {
  const fresh = (at: number) => now - at <= COMPACTING_NOTE_TTL_MS
  return { main: cur.main !== null && fresh(cur.main) ? cur.main : null, agents: Object.fromEntries(Object.entries(cur.agents).filter(([, a]) => fresh(a.at))) }
}

// A `compact` restart. The main agent is briefed when it has an entry (consumed here), or when no agent has one (a compaction nobody noted, the unattributable kinds); a restart that only
// sub-agents account for briefs nobody here: each of them is told on its own first tool result, whichever restart came first. `briefsMain` says whether the main agent is briefed;
// `own` says the main agent's OWN entry was consumed: the only proof the main agent was compacted, since the fallback also fits an unattributed sub-agent compaction.
async function restartBriefsMain($: any): Promise<{ briefsMain: boolean; own: boolean }> {
  const now = await $.clock.now()
  let result = { briefsMain: true, own: false }
  await update($, compacting, cur => {
    const live = liveCompacting(cur, now)
    result = { briefsMain: live.main !== null || Object.keys(live.agents).length === 0, own: live.main !== null }
    return { ...live, main: null }
  })
  return result
}

async function noteCompacting($: any, agentId: string | null): Promise<void> {
  const now = await $.clock.now()
  await update($, compacting, cur => {
    const live = liveCompacting(cur, now)
    return agentId === null ? { ...live, main: now } : { ...live, agents: { ...live.agents, [agentId]: { at: now, done: false } } }
  })
}

// The compaction of this agent finished (`done`), or did not happen (skipped, or failed: the entry goes).
async function settleCompacting($: any, agentId: string | null, completed: boolean): Promise<void> {
  const now = await $.clock.now()
  await update($, compacting, cur => {
    if (agentId === null) return completed ? cur : { ...cur, main: null }
    const entry = cur.agents[agentId]
    if (entry === undefined) return cur
    const { [agentId]: _gone, ...rest } = cur.agents
    return { ...cur, agents: completed ? { ...rest, [agentId]: { at: now, done: true } } : rest }
  })
}

async function forgetCompactingAgent($: any, agentId: unknown): Promise<void> {
  if (typeof agentId !== 'string' || agentId === '') return
  await update($, compacting, cur => {
    if (!(agentId in cur.agents)) return cur
    const { [agentId]: _gone, ...rest } = cur.agents
    return { ...cur, agents: rest }
  })
}

// the briefing of the sub-agent whose tool result this is, once its own compaction finished: once, to that sub-agent only, and only when the session is on a plan (an unconnected
// session gets no 50 Arms text at all). The engine's list names its type and task; a list that fails is toasted and the briefing names the id alone.
async function takeAgentBriefing($: any, agentId: string, budget: Budget): Promise<string | null> {
  const now = await $.clock.now()
  let waiting = false
  await update($, compacting, cur => {
    const live = liveCompacting(cur, now)
    waiting = live.agents[agentId]?.done === true
    if (!waiting) return live
    const { [agentId]: _taken, ...rest } = live.agents
    return { ...live, agents: rest }
  })
  if (!waiting || !(await signedInWithAgent($))) return null
  let listed: { id: string; type: string; description: string }[] = []
  try {
    listed = await $.agent.list()
  } catch (err: any) {
    $.ui.toast(`The sub-agent briefing could not read the agent list: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
  const found = listed.find(a => a.id === agentId)
  // the sub-agent's own compaction, told to it by its id: the bundle's texts for the event, owed and held like a start when there is no bundle
  // the sub-agent's own context size (`context_tokens`) is the last one its model requests noted; none is a slot left unfilled and named
  const size = agentSizes.get(subagentKey(agentId))
  const outcome = await tellEvent($, 'subagent.compacted', agentId, budget, { owes: true, extra: { sub_agent_id: agentId, sub_agent_name: found === undefined ? agentId : `${found.type} ${found.description}`.trim(), ...(size === undefined ? {} : { context_tokens: String(size.tokens) }) } })
  return textsOrNotice(outcome).join('\n\n') || null
}

// SessionStart: the session title is noted and the start is recorded for the next prompt or tool result. The session is not bound yet on a
// desktop or headless startup, resume or fork, so no `$.mcp.call` or `$.tool.list` here (the next prompt or tool result tells the model, see noticeStartEntries).
// The one exception: a compaction that ends with no turn running detaches the resume prompt, whose reads wait for the session to bind.
async function onClassicSessionStart($: any, e: any, next: any) {
  // first, so every read below (the ended session, the start's own `loopReset`) sees what the ended conversation held
  await restoreCarried($, e.source)
  // after the restore, so a report the ended conversation still owed is kept and no prompt it had open is
  await endAllPrompts($)
  const below = await onTitle($, e, next)
  const path = typeof e.transcript_path === 'string' ? e.transcript_path : null
  // the ended session is consumed by this start only: a later clear that saw no end must not be asked about this one's
  const ended = await takeEndedSession($)
  // a restart only sub-agents account for is theirs to be briefed about; the main agent's pending start is for its own compaction (and every other start, and a restart nobody noted)
  const restart = e.source === 'compact' ? await restartBriefsMain($) : { briefsMain: true, own: false }
  // every start, a sub-agent's compaction included, loses what the model was told: the disk notice is told again and measured afresh
  await update($, diskTold, () => ({}))
  await update($, diskMeasured, () => null)
  // the rebase line is told again too: the dashboard's version stays, the comparison starts over
  await update($, appVersion, cur => ({ ...cur, checked: null }))
  if (!restart.briefsMain) return below
  const loopResetting = (await read($, readyLoop))?.phase === 'resetting'
  // a process's first start is read after the carried values are back, so a /clear (which carries it) is never one
  const firstOfProcess = !(await read($, startSeen))
  await update($, startSeen, () => true)
  // only a new process may name its live sub-agents: a /clear, a /compact or a typed /resume runs inside the same process (startSeen is carried), whose background sub-agents still run
  if (firstOfProcess && (e.source === 'startup' || e.source === 'resume')) {
    // no sub-agent of this process has started yet, so each one shows its first sign of life after this time
    const processStartedAt = await $.clock.now()
    await update($, liveAgentsReport, () => liveAgentsReportOf(processStartedAt))
    // after this hook: on most starts Claude Code has not tied its process to the session inside it, and every call would be refused
    $.clock.after(0, () => detach($, LIVE_AGENTS_TASK, sendLiveAgents($)))
  }
  const clearedHolds = await takeCompactionClearMark($, e, firstOfProcess)
  // a clear that ended the process left the update's last step to this new process: it reports `done` once the server answers (a start is not bound yet)
  if (firstOfProcess) detach($, UPDATE_TASK, waitForMcp($, false).then(() => finishMarkedUpdate($)))
  const clearedForCompaction = clearedHolds !== null
  // a compaction that ends while no turn runs (the plugin's own after a ready, or a typed /compact) leaves nothing to carry the briefing: the plugin starts the turn, but only for
  // the main agent's OWN compaction (`restart.own`). A restart with no entry at all (an unattributed sub-agent compaction, a host without session.compact) is briefed passively and starts no turn.
  // The isRunning read is a deliberate fast path: a running turn carries the briefing on its next tool result, with no reads or take here.
  // The same for a compaction by clear: the new conversation holds nothing, so the plugin starts its turn with the resume briefing (only a plan-connected session gets one, as for a compaction).
  const startsTurn = (restart.own || clearedForCompaction) && !(await read($, turn)).isRunning
  const start: NonNullable<PendingStart> = {
    sessionId: e.session_id,
    source: e.source,
    transcriptPath: path,
    predecessorId: ended,
    momentId: mintMomentId(),
    ...(loopResetting && e.source === 'clear' ? { loopReset: true as const } : {}),
    ...(clearedHolds !== null ? { compactionClear: true as const, reconnect: clearedHolds.holds } : {}),
    ...(startsTurn ? { startsTurn: true as const } : {}),
  }
  await settleMoments($)
  // this start is told, owed or left to a sign-in by itself, so one an earlier start left to a sign-in is not told beside it (a fork's start reads nothing, and leaves it)
  if (startMoment(start) !== null) await update($, mantraOwed, () => false)
  await update($, behavior, cur => startArrived(cur, start))
  if (startsTurn) detach($, 'Resume after compaction', resumeAfterCompaction($))
  return below
}

async function resumeCutOff($: any): Promise<void> {
  if ((await settleMoments($)).pendingStart?.startsTurn === true && !(await read($, turn)).isRunning) await resumeAfterCompaction($)
}

// `session_connect` to each target a cleared session held, as the model would; the refusals, one per target that did not connect. The plan view is read again either way.
async function reconnectHeld($: any, targets: string[]): Promise<string[]> {
  const failed: string[] = []
  for (const target of targets) {
    try {
      const outcome = connectToolOutcome(await $.mcp.call(SERVER, 'session_connect', { target }))
      if (!outcome.ok) failed.push(`${target}: ${refusalText(outcome)}`)
    } catch (err: any) {
      failed.push(`${target}: ${errMessage(err).slice(0, CALL_ERROR_MAX)}`)
    }
  }
  detach($, 'Plan refresh', refresh($, true))
  return failed
}

// the main agent's resume prompt, by the relay's one prompt path (submitEvent). Only a session on a plan gets one (its connection record is on disk, as
// isPlanConnected says; any other session stays quiet). The pending start is TAKEN first, so the briefing it renders is in this prompt and the prompt's own
// stamp hook finds none (told once). A turn that began while the reads ran is the person's: the built briefing goes into that running turn as a note (no prompt queues
// behind it); a note the session refuses puts the start back for the next tool result. A prompt the session refuses puts it back the same way.
async function resumeAfterCompaction($: any): Promise<void> {
  // no dispatch of its own to be given up: it is heard while its conversation is the current one
  const budget = await hookBudget($, null)
  // checked before the start is taken: a session that is not on a plan leaves it for the prompt or tool result that tells it (or nothing)
  const { pendingStart: pending } = await settleMoments($)
  if (pending === null) return
  const owed = pending.reconnect ?? []
  const connected = await isPlanConnected($, pending.sessionId)
  if (!connected && owed.length === 0) return
  const made: { resume: { text: string; told: MomentTry | null } | null } = { resume: null }
  const { tries } = await hookTells($, budget, MAIN_KEY, async () => {
    const { role, ...resume } = await resumeText($, budget, connected ? [] : owed)
    if (resume.text !== null) made.resume = { text: resume.text, told: resume.told }
    // the role the moment's read answered is told as it was after a compaction before the read carried it: by the conversation's next hook (this prompt's own, or the next tool result), as an entry of its own
    return { items: role, defers: true }
  })
  const { resume } = made
  if (resume === null || (resume.told !== null && !tries.some(t => t.id === resume.told?.id))) return
  // The moment is told from here: a prompt that waits for the session to take it holds nothing back. One the session refused was not told, so its start waits again for the next prompt or tool result (its role waits there already), unless the conversation
  // was replaced since; a moment that could not be read is owed, and does not wait as well
  const refused = async (): Promise<void> => {
    const start = resume.told?.start ?? null
    if (start !== null) await update($, behavior, cur => (cur.conversation === budget.conversation ? startWaits(cur, start) : cur))
  }
  // asked of the newest value: the person may have started a turn while this read
  if ((await update($, turn, cur => cur)).isRunning) {
    // by the relay's one note path, so a turn that ends before a request carried it still wakes the session to read the briefing
    if ((await appendTrackedNote($, relayLine(resume.text))) !== null) await refused()
    return
  }
  // a turn can still start ahead of the prompt: a background command's notice queued during the compaction is taken first, and its turn must not run without the briefing
  const failure = await submitEvent(relayLine(resume.text), { entersTurn: true })
  if (failure === null) return
  await refused()
  $.ui.toast(`The resume prompt was not taken by the session: ${failure}`.slice(0, TOAST_ERROR_MAX))
}

// The text of the resume prompt, or null when there is none, the try that told its moment (null: it could not be read, and the text is the loading line) and the role its read answered.
// `reconnect`: what a clear that left the session unconnected (the new conversation has no connection record) is connected to again, and told when that was refused
async function resumeText($: any, budget: Budget, reconnect: string[]): Promise<{ text: string | null; told: MomentTry | null; role: Item[] }> {
  const taken = await takeTry($, budget, takeStart)
  if (taken === null) return { text: null, told: null, role: [] }
  const reconnectFailures = reconnect.length === 0 ? [] : await reconnectHeld($, reconnect)
  // the briefing is the moment's texts (the loading line when they could not be read: the moment is owed and told when a read answers); a start that said nothing starts no turn
  // the groups are joined with a line break and the pieces of one text with nothing, so a cut at the limit is never given a break
  // its reads have the whole of a hook's time from here, however long the reconnect took
  budget.deadlineAt = (await $.clock.now()) + CONTEXT_DEADLINE_MS
  const told = await renderStart($, taken, budget)
  const briefing = told.groups.map(g => g.join('')).join('\n') || null
  const text = briefing === null || reconnectFailures.length === 0 ? briefing : `${briefing}
The clear left you unconnected and reconnecting failed (${reconnectFailures.join('; ')}): call session_connect for what you held first.`
  return { text, told: told.tryId === undefined ? null : taken, role: momentItems({ ...told, entries: [] }) }
}

// the new sub-agent also gets 50 Arms' pacing line (additionalContext), when 50 Arms has one for this session
// and, first, the registry's sub_agent_start text when its parent session is on a plan
async function onSubagentStart($: any, e: any, next: any) {
  await noteRunningAgent($, e.agent_id, true)
  // a run begins: its first, or a resume, which takes the message that waited for it
  if (typeof e.agent_id === 'string' && e.agent_id !== '') await updateSpawned($, e.agent_id, runStarted)
  const r = await onSubagentChange($, e, next, true)
  // its activity row opens
  detach($, '50 Arms activity report', reportSubagentStart($, e))
  // the sub-agent's type is a matcher field as well as a slot, so an attachment can leave a type out (a fork, which carries its parent's conversation and all it was told)
  const profile = String(e.agent_type ?? '')
  const started = (await signedInWithAgent($)) ? textsOrNotice(await tellEvent($, 'subagent.start', e.agent_id, await hookBudget($, next.signal), { owes: true, matchers: { profile }, extra: { sub_agent_id: String(e.agent_id), profile, ...(pacingLevel(await $.clock.now()) === null ? {} : { pacing_level: pacingLevel(await $.clock.now()) as string }) } })) : []
  const pacing = await pacingLine(pacingEnv($, next.signal))
  return withLine(started.reduce((acc, text) => withLine(acc, text), r), pacing)
}

// the spawn record of agent `id` changed by `change`; an agent the session never recorded as spawned has none
async function updateSpawned($: any, id: string, change: (agent: SpawnedAgent) => SpawnedAgent): Promise<void> {
  await update($, spawnedAgents, cur => {
    const agent = cur[id]
    const changed = agent === undefined ? agent : change(agent)
    return changed === undefined || changed === agent ? cur : { ...cur, [id]: changed }
  })
}

// a sub-agent's run ended: the cards of the last message to it are done with (its own brief stays, for a resume)
async function endBrief($: any, agentId: string) {
  await update($, agentBriefs, cur => briefEnded(cur, agentId))
}

// a sub-agent's run ended: it stops counting as running, and its activity row closes (once: a row already closed is owed nothing)
async function noteRunEnded($: any, agentId: string): Promise<void> {
  detach($, '50 Arms activity report', reportSubagentEnd($, agentId))
  await noteRunningAgent($, agentId, false)
}

// The own-work check's one-toast-per-reason memory: each fault (a missing transcript path, an unreadable file) is told once in the session, not at every sub-agent stop.
// A reason never holds the transcript's path: the path names its agent, so every agent would be a new reason and a new toast.
const ownWorkFaultsTold = new Set<string>()
const ownWorkFault = ($: any, reason: string) => {
  if (ownWorkFaultsTold.has(reason)) return
  ownWorkFaultsTold.add(reason)
  $.ui.toast(`50 Arms sub-agent background-wait check skipped: ${reason}`)
}

// A failed read's cause with the transcript's path taken out, so the same cause is the same reason for every agent's file (the file name is taken out too, for a spelling of the path the event did not use)
function transcriptReadCause(err: any, path: string): string {
  const fileName = path.split(/[\\/]/).pop() ?? path
  return String(err?.message ?? err).split(path).join('the transcript').split(fileName).join('the transcript').slice(0, CALL_ERROR_MAX)
}

// the most bytes one `$.fs.read` answers: the engine refuses a larger file whole
const FILE_READ_MAX_BYTES = 4 * 1024 * 1024

// A file's whole text, whatever its size: a long-running sub-agent's transcript is larger than one read may answer
async function readWholeFile($: any, path: string): Promise<string> {
  const { size } = await $.fs.stat(path)
  const decoder = new TextDecoder()
  let text = ''
  for (let offset = 0; offset < size; offset += FILE_READ_MAX_BYTES) {
    const { base64 } = await $.fs.read(path, { as: 'bytes', offset, length: FILE_READ_MAX_BYTES })
    text += decoder.decode(Uint8Array.fromBase64(base64), { stream: true })
  }
  return text + decoder.decode()
}

// Whether a stopping sub-agent leaves background work of its own running (reports/own-work.ts). It reads the sub-agent's OWN transcript (`agent_transcript_path`; the event's `transcript_path` is the main
// session's and holds none of its lines, so there is never a fallback to it). A missing path or an unreadable file is one toast and counts as nothing left. A file that does not exist is no fault: an agent that
// wrote no transcript started nothing. A moved run's output file counts only when it exists.
async function leavesOwnWork($: any, e: any): Promise<boolean> {
  // asked inside an `update`: a `read` answers what stood as the stop's hook began. The report of a sub-agent it resumed that the plugin still owes it wakes it
  if (typeof e.agent_id === 'string' && owesReportTo(await update($, ownStartReports, cur => cur), e.agent_id)) return true
  const path = e.agent_transcript_path
  if (typeof path !== 'string' || path === '') return ownWorkFault($, 'the SubagentStop event has no agent_transcript_path'), false
  try {
    if (!(await $.fs.exists(path))) return false
    const lines = parseTranscript(await readWholeFile($, path))
    const existing = new Set<string>()
    for (const out of movedOutputPaths(lines)) {
      // a path that cannot be looked up (a quote naming a path this host never had) is a file this host does not have
      if (await $.fs.exists(out).catch(() => false)) existing.add(out)
    }
    // a run that another agent resumed since may send this one no task notice: that it is no longer this agent's is in the record
    const ended = Object.entries(await read($, spawnedAgents)).flatMap(([id, agent]) => (firstRunOver(agent) ? [id] : []))
    return openWork(lines, e.agent_id, existing, new Set(ended)).length > 0
  } catch (err: any) {
    ownWorkFault($, `reading the transcript failed (${transcriptReadCause(err, path)})`)
    return false
  }
}

// ---- an open permission prompt is reported to 50 Arms (hooks/permission/prompts.ts) ---------------------------------------------------------------------------------
// The engine's permission request event fires only for a tool call held for its person, never for one auto mode settled alone. While the session's person has the refusal setting on, the bundle's
// `permission_prompt.refused` event has a text and the prompt is refused with it at once (no report: nothing waits). Otherwise the prompt is kept open and reported once it has stayed open 10 s.
const permissionPrompts = atom({ plugin: '50arms', key: 'permissionPrompts' } as const, NO_PROMPTS as PromptState)
let promptWake: { cancel(): void } | null = null
let promptRetry: { cancel(): void } | null = null
let promptSending = false

// the agent context a prompt belongs to: the main conversation or a sub-agent by its id
const promptKey = (agentId: unknown): string => agentKeyOf(agentId)

// Report what is true now (see `decided`), wake when the oldest open prompt becomes reportable, then send what is owed.
async function syncPrompts($: any, force = false): Promise<void> {
  const now = await $.clock.now()
  await update($, permissionPrompts, cur => decided(cur, now, force))
  promptWake?.cancel()
  promptWake = null
  const due = dueIn(await read($, permissionPrompts), now)
  if (due !== null) promptWake = $.clock.after(due, () => detach($, 'Reporting an open permission prompt', syncPrompts($)))
  await sendPrompt($)
}

// The newest unsent report goes out, single-flight, until 50 Arms takes it. A failure that may pass (the dashboard unreachable, a 5xx, another write in the way) keeps it and tries again; a session with no key, a revoked one or a refusal that
// no retry changes ends it, the last with a toast, since a report 50 Arms does not take is never swallowed.
async function sendPrompt($: any): Promise<void> {
  if (promptSending) return
  promptSending = true
  try {
    for (let owed = (await read($, permissionPrompts)).pending; owed !== null; owed = (await read($, permissionPrompts)).pending) {
      const done = async (): Promise<void> => void (await update($, permissionPrompts, cur => delivered(cur, owed as PromptReport)))
      if (!(await signedInWithAgent($))) {
        await done()
        continue
      }
      const r = await api($, 'PUT', PERMISSION_PROMPT_PATH, { body: bodyOf(owed) })
      if (r.ok || isSignedOut(r) || outcomeRevokedBy(r) !== null) {
        await done()
        continue
      }
      if (isFinalRefusal(r.status, r.body?.error)) {
        await done()
        $.ui.toast(`50 Arms did not take the report of an open permission prompt: ${errText(r)}`.slice(0, FAILURE_TOAST_MAX))
        continue
      }
      await update($, permissionPrompts, cur => failedSend(cur, owed as PromptReport))
      const tries = (await read($, permissionPrompts)).tries
      promptRetry?.cancel()
      promptRetry = $.clock.after(retryDelay(tries), () => detach($, 'Reporting an open permission prompt', sendPrompt($)))
      return
    }
  } finally {
    promptSending = false
  }
}

const settlePrompt = ($: any, key: string, tool: string): Promise<void> => update($, permissionPrompts, cur => settled(cur, key, tool)).then(() => syncPrompts($))
const endPrompts = ($: any, change: (s: PromptState) => PromptState): Promise<void> => update($, permissionPrompts, change).then(() => syncPrompts($))

// A prompt opens: refused at once when the held, current bundle gives the refusal a text (the agent reads it as the refusal's message and goes on), else left to its person and kept open for the report. A hook
// before this one that already answered the request leaves nothing to ask. No bundle, a held context or a text that is not there leave the prompt to its person.
async function onPermissionRequest($: any, e: any, next: any) {
  const r = await next(e)
  if (r?.decision !== undefined) return r
  if (await signedInWithAgent($)) {
    const told = textsOf(await tellEvent($, REFUSED_EVENT, e.agent_id, await hookBudget($, next.signal), {}))
    if (told.length > 0) return { ...r, decision: { behavior: 'deny', message: told.join('\n\n') } }
  }
  const at = await $.clock.now()
  await update($, permissionPrompts, cur => opened(cur, promptKey(e.agent_id), String(e.tool_name), at))
  detach($, 'Reporting an open permission prompt', syncPrompts($))
  return r
}

// the call is about to run: an approved prompt is answered before the command runs
async function onPromptRun($: any, e: any, next: any) {
  if ((await read($, permissionPrompts)).open.length > 0) await settlePrompt($, promptKey(e.agentId), String(e.tool))
  return next(e)
}

// a call's end, a refusal: the prompt it waited on is over
async function onPromptCallEnd($: any, e: any, next: any) {
  if ((await read($, permissionPrompts)).open.length > 0) await settlePrompt($, promptKey(e.agent_id), String(e.tool_name))
  return next(e)
}

// an interrupt ends the whole turn; a turn's end ends its own context's prompts
async function onPromptInterrupt($: any, e: any, next: any) {
  await endPrompts($, allEnded)
  return next(e)
}

// a context's turn end or sub-agent stop ends its prompts (called from those events' hooks: the engine takes one unmatched registration of an event)
const endAgentPrompts = ($: any, agentId: unknown): Promise<void> => endPrompts($, cur => agentEnded(cur, promptKey(agentId)))

// a session start, resume or clear: no prompt is open, whatever 50 Arms holds from before
async function endAllPrompts($: any): Promise<void> {
  await update($, permissionPrompts, cur => allEnded(cur))
  detach($, 'Reporting that no permission prompt is open', syncPrompts($, true))
}

// ---- what the session's person typed is reported to 50 Arms (hooks/reports/person-message.ts) ----------------------------------------------------------------------
const personReport = atom({ plugin: '50arms', key: 'personReport' } as const, NO_PERSON_REPORT as PersonReport)
// the texts those reports were answered with, until a prompt carries them to the model
const personContexts = atom({ plugin: '50arms', key: 'personContexts' } as const, [] as string[])
const PERSON_TASK = 'Reporting what you wrote'
let personRetry: { cancel(): void } | null = null
// the sends and their stored copies, one after another: what was typed last is told last
let personSends: Promise<unknown> = Promise.resolve()

// as it stands now, asked inside an `update`: a `read` answers what stood as the hook began
const personReportNow = ($: any): Promise<PersonReport> => update($, personReport, cur => cur)
const personContextsNow = ($: any): Promise<string[]> => update($, personContexts, cur => cur)

// A prompt the person typed is reported before it enters the session, or goes on being sent once PERSON_REPORT_WAIT_MS is over. Never throws: a fault of the report is told, and never the prompt's.
async function reportTyped($: any, e: any): Promise<void> {
  const message = personMessageOf(e.origin, e.text)
  if (message === null) return
  const sent = update($, personReport, cur => personTyped(cur, message)).then(() => sendPersonReport($))
  detach($, PERSON_TASK, sent)
  await withinDeadline($, PERSON_REPORT_WAIT_MS, sent.catch(() => {}), () => undefined)
}

function sendPersonReport($: any): Promise<void> {
  const sent = personSends.then(() => postPersonReport($))
  const kept = sent.then(() => keepPersonReport($))
  personSends = kept.catch(() => {})
  detach($, 'Keeping the report of what you wrote', kept)
  return sent
}

// One send of the report owed now. A signed-out session keeps it for its sign-in (the load that follows sends it); any other failure is sent again until 50 Arms takes it or a newer message replaces it.
async function postPersonReport($: any): Promise<void> {
  const { owed, seq } = await personReportNow($)
  if (owed === null) return
  personRetry?.cancel()
  personRetry = null
  const r = await withinDeadline($, REPORT_TIMEOUT_MS, askPersonReport($, owed), (): Api => ({ ok: false, status: 0, body: { error: 'the dashboard did not answer in time' }, sentence: true }))
  if (r.ok) {
    await update($, personReport, cur => personReportTaken(cur, seq))
    return
  }
  if (isSignedOut(r) || outcomeRevokedBy(r) !== null) return
  // a server that is not connected is already shown by the band's start-up line
  const tells = r.unreachable !== true
  let first = false
  const after = await update($, personReport, cur => {
    first = tells && cur.seq === seq && !cur.told
    return { ...personReportRefused(cur, seq), told: cur.told || first }
  })
  // toast: the person wrote and 50 Arms has not heard it, so a clear the agent agreed to may still wipe it; nothing else on screen says so
  if (first) $.ui.toast(personNotToldLine(owed, errText(r)).slice(0, FAILURE_TOAST_MAX))
  if (after.seq === seq) personRetry = $.clock.after(retryDelay(after.tries), () => detach($, PERSON_TASK, sendPersonReport($)))
}

// The text of an answer is kept as the answer comes, even past the send's deadline: 50 Arms gives each text once.
async function askPersonReport($: any, message: PersonMessage): Promise<Api> {
  const r = await api($, 'POST', PERSON_MESSAGE_PATH, { body: { message } })
  const context = r.ok ? contextAnswered(r.body) : null
  if (context !== null) await update($, personContexts, cur => [...cur, context])
  return r
}

// The copy of an owed report a desktop session's next process finds (its processes share the host's session id); written and deleted only when it changes.
async function keepPersonReport($: any): Promise<void> {
  const { owed, saved } = await personReportNow($)
  if (owed === saved) return
  const host = await hostSessionId($)
  if (host === null) return
  if (owed === null) await storeOp($, { op: 'delete', key: personReportKey(host) })
  else await storeOp($, { op: 'set', key: personReportKey(host), value: { message: owed, at: await $.clock.now() } })
  await update($, personReport, cur => ({ ...cur, saved: owed }))
  if (owed !== null) detach($, 'Cleaning up old reports of what you wrote', pruneSessionRecords($, PERSON_REPORT_PREFIX))
}

async function restorePersonReport($: any): Promise<void> {
  const host = await hostSessionId($)
  const message = host === null ? null : storedMessageOf(await storeOp($, { op: 'get', key: personReportKey(host) }))
  if (message !== null) await update($, personReport, cur => personReportRestored(cur, message))
  await sendPersonReport($)
}

// ---- a question the main agent asks its person inside the session is reported to 50 Arms (hooks/reports/question-asked.ts) ---------------------------------------
const personPresence = atom({ plugin: '50arms', key: 'personPresence' } as const, NO_PRESENCE as PersonPresence)
const QUESTION_TASK = 'Reporting a question the session asked'
// the stored copies of when the person last wrote, one after another: the newest is written last
let presenceStores: Promise<unknown> = Promise.resolve()
// the failures of a question's report already told, each told once
const questionLinesTold = new Set<string>()

const presenceNow = ($: any): Promise<PersonPresence> => update($, personPresence, cur => cur)

// The id the session's next process finds its record by: the host's, else (a terminal) the conversation's own, which a `/clear` changes
const wroteAtKey = async ($: any, conversation?: string): Promise<string> => personWroteKey((await hostSessionId($)) ?? conversation ?? String(await $.session.id()))

// When the person last wrote, kept for the session's next process
function keepWroteAt($: any): void {
  const kept = presenceStores.then(async () => {
    const { wroteAt } = await presenceNow($)
    if (wroteAt === null) return
    const key = await wroteAtKey($)
    const before = await storeOp($, { op: 'get', key })
    if (wroteAt === 'never') {
      // never stored, since the next process finds it in the transcript; only a `lost` a late lookup settled is taken back
      if (storedWroteAt(before) === 'lost') await storeOp($, { op: 'delete', key })
      return
    }
    if (storedWroteAt(before) === wroteAt) return
    await storeOp($, { op: 'set', key, value: wroteAtRecord(wroteAt, await $.clock.now()) })
    if (before === undefined || before === null) detach($, 'Cleaning up old records of when you wrote', pruneSessionRecords($, PERSON_WROTE_PREFIX))
  })
  presenceStores = kept.catch(() => {})
  detach($, 'Keeping when you last wrote', kept)
}

// The lookup of a /clear that had not ended when its wait was over: what it finds, `lost` when it fails; null when none is under way
let lateWroteAt: Promise<WroteAt> | null = null

// When the person last wrote, as the session's earlier process stored it, else as the transcript shows it. Throws when neither can say. The path is read first: a slow store must not lead to
// the transcript of the conversation after this one.
async function lookUpWroteAt($: any, conversation?: string): Promise<number | 'never' | 'lost'> {
  const path = await update($, transcript, cur => cur)
  return storedWroteAt(await storeOp($, { op: 'get', key: await wroteAtKey($, conversation) })) ?? (await wroteAtInTranscript($, path))
}

// When the person last wrote: as held, else as looked up. Throws when neither can say.
async function lastWroteAt($: any): Promise<number | 'never'> {
  let { wroteAt } = await presenceNow($)
  if (wroteAt === null) {
    const found = await lookUpWroteAt($)
    wroteAt = (await update($, personPresence, cur => presenceFound(cur, found))).wroteAt
  }
  if (wroteAt === 'lost' && lateWroteAt !== null) wroteAt = await lateWroteAt
  if (wroteAt === null || wroteAt === 'lost') throw new Error('it was lost when an earlier conversation of this session was cleared')
  return wroteAt
}

async function wroteAtInTranscript($: any, path: string | null): Promise<number | 'never'> {
  if (path === null) throw new Error('the session has named no transcript')
  try {
    return lastWroteIn(await readWholeFile($, path))
  } catch (err: any) {
    throw new Error(`the transcript cannot be read: ${transcriptReadCause(err, path)}`)
  }
}

// A conversation ends by a /clear, and its transcript and id go with it: a time not looked up yet is looked up now, and one that cannot be found is `lost` for the conversation after it, never
// `never`. A lookup still running after the wait goes on, and what it finds replaces `lost` (`takeLateWroteAt`).
const WROTE_AT_SETTLE_MS = 3_000
async function settleWroteAt($: any, conversation: unknown): Promise<void> {
  if ((await presenceNow($)).wroteAt !== null) return
  lateWroteAt = null
  const looked: Promise<WroteAt> = lookUpWroteAt($, typeof conversation === 'string' ? conversation : undefined).catch(() => 'lost' as const)
  const found = await withinDeadline<WroteAt>($, WROTE_AT_SETTLE_MS, looked, () => {
    lateWroteAt = looked
    return 'lost'
  })
  await update($, personPresence, cur => presenceFound(cur, found))
}

// Run from the conversation after the /clear, whose state the old one's end emptied
async function takeLateWroteAt($: any, looked: Promise<WroteAt>): Promise<void> {
  const found = await looked
  // a later /clear carries the state on and takes the same lookup again
  if (lateWroteAt !== looked) return
  await update($, personPresence, cur => presenceRecovered(cur, found))
  keepWroteAt($)
}

// toast: a question the agent asked in its session has not reached 50 Arms, so nobody may ever see it; nothing else on screen says so
function tellQuestionLine($: any, line: string): void {
  if (questionLinesTold.has(line)) return
  questionLinesTold.add(line)
  $.ui.toast(line.slice(0, FAILURE_TOAST_MAX))
}

// One report of a question, and the message 50 Arms answers with for the agent; null when there is none. The call has no deadline of its own: 50 Arms counts its message as sent once it
// has answered, so a late answer is still handed over. A signed-out session, a caller that is not the session's own key and an unconnected server are skipped quietly.
async function reportQuestion($: any, askedThrough: AskedThrough, question: string, answersPerson: boolean): Promise<string | null> {
  const { phase }: PlanView = await read($, view)
  if (phase === 'signed-out' || phase === 'key-revoked') return null
  let wroteAt: number | 'never'
  try {
    wroteAt = await lastWroteAt($)
  } catch (err: any) {
    tellQuestionLine($, timeUnknownLine(errMessage(err)))
    return null
  }
  const secondsAgo = secondsSince(wroteAt, await $.clock.now())
  const r = await api($, 'POST', QUESTION_PATH, { body: { question, asked_through: askedThrough, person_typed_seconds_ago: secondsAgo, answers_person: answersPerson } })
  if (r.ok) return messageAnswered(r.body)
  const quiet = isSignedOut(r) || outcomeRevokedBy(r) !== null || r.unreachable === true || (r.body as { error?: unknown } | undefined)?.error === 'session_key_required'
  if (!quiet) tellQuestionLine($, questionNotToldLine(errText(r)))
  return null
}

const handQuestionMessage = ($: any, message: string | null): void => {
  if (message !== null) tellModelAwake($, message, { entersTurn: true })
}

// The question dialog of the main agent. A message from 50 Arms refuses the call with it; else the dialog opens, and a message that only comes after DIALOG_WAIT_MS follows as a prompt.
async function onQuestionDialog($: any, e: any, next: any) {
  const asked = e.agentId === undefined && !raisedByPlugin(next.origin, e) ? dialogQuestionOf(e) : null
  if (asked === null) return next(e)
  const { answers } = await presenceNow($)
  const sent = reportQuestion($, 'dialog', questionText(asked, asked), answers).catch(err => {
    tellQuestionLine($, questionNotToldLine(errMessage(err)))
    return null
  })
  let late = false
  const message = await withinDeadline($, DIALOG_WAIT_MS, sent, () => {
    late = true
    return null
  })
  if (message !== null) return { deny: message }
  if (late) detach($, QUESTION_TASK, sent.then(answered => handQuestionMessage($, answered)))
  return next(e)
}

// Words of the person another session passes on reach the model only in this tool's result
async function onReadNotifications($: any, e: any, next: any) {
  const r = await next(e)
  const at = e.agentId === undefined ? voiceWordsAt(r?.result) : null
  if (at !== null) {
    await update($, personPresence, cur => personSpoke(cur, at))
    keepWroteAt($)
  }
  return r
}

async function onSubagentStop($: any, e: any, next: any) {
  await endAgentPrompts($, e.agent_id)
  const id = typeof e.agent_id === 'string' && e.agent_id !== '' ? e.agent_id : null
  // written before the stop goes on: the report of a start of the plugin's own follows its stop within a second, and must find it
  if (id !== null) {
    await update($, ownStartReports, cur => inTurnUntold(cur, id))
    const ownWorkLeft = await leavesOwnWork($, e)
    await updateSpawned($, id, cur => turnStopped(cur, ownWorkLeft))
    // the agent is recorded as waiting now, so a report held during its turn can be sent to it
    detach($, 'Telling a sub-agent report', deliverOwnReports($))
  }
  const agent = id === null ? undefined : (await read($, spawnedAgents))[id]
  if (!outlivesTurn(agent)) await noteRunningAgent($, e.agent_id, false)
  // a message that waits for the agent resumes it with that message: this stop ends nothing, and the run's real end comes after
  const by = agent?.messageWaiting === true ? null : announcedBy(agent)
  const ends = agent?.messageWaiting !== true
  // read before the brief ends: the cards a foreground agent's finish names are among them
  const refs = id === null || by !== 'stop' ? [] : briefRefsOf(await read($, agentBriefs), id)
  // a background agent's brief stays until its final notice ends it: a stop is no end for it (it fires at every turn's end, and the agent may only be waiting on background work)
  if (id !== null && ends && announcedBy(agent) !== 'notice') await endBrief($, id)
  // a foreground sub-agent's stop is its real end: a hold it still has is released and reported, its owed texts dropped. A background one's stop fires at every turn end while it lives; its real end is its final notice (finishNoticeLabel). An agent never recorded as spawned has no known end.
  if (id !== null && ends && agent !== undefined && !agent.background) await endAgentContext($, id, false)
  const r = await onSubagentChange($, e, next, false)
  // the shells' ends (its own row closes when its run ends, noteRunEnded)
  detach($, '50 Arms shell-end report', reportShellEnds($, 'SubagentStop', e))
  // the finish is for the MAIN session that started the sub-agent: context a SubagentStop hook returns goes back to the stopping sub-agent and wakes it for a turn, and a message of
  // its own to the main session costs a turn per sub-agent. It is owed here and handed with the main session's next tool result or prompt (subagentStopEntries), one text for all that finished.
  // Only a foreground sub-agent's stop is its finish (announcedBy): a background one's is its task notice (finishNoticeLabel), which the engine sends only when no work it knows of is left (it does not know of a run the sub-agent resumed, waitsForResumedRun).
  if (by === 'stop' && agent !== undefined && id !== null && (await signedInWithAgent($))) {
    const finished = await finishRecord($, id, agent, refs)
    await update($, finishedAgents, cur => [...cur, finished])
  }
  return r
}

// The cards among the refs a brief or a message names, as 50 Arms answers them, or why it could not say in time.
async function cardsNamed($: any, refs: readonly string[]): Promise<Read<string[]>> {
  if (refs.length === 0) return { ok: true, value: [] }
  const answer = async (): Promise<Read<string[]>> => {
    const r = await api($, 'GET', BRIEFED_CARDS_PATH, { query: { ids: refs.join(',') } })
    return r.ok ? cardsAmong(refs, r.body) : { ok: false, reason: errText(r) }
  }
  return withinDeadline<Read<string[]>>($, BRIEFED_CARDS_DEADLINE_MS, answer(), () => ({ ok: false, reason: `no answer within ${BRIEFED_CARDS_DEADLINE_MS / 1000} s` }))
}

// A finish as the main session is told it. When 50 Arms cannot say which refs are cards, the finish is told all the same, with every ref and the reason.
async function finishRecord($: any, id: string, agent: SpawnedAgent, refs: readonly string[]): Promise<FinishedAgent> {
  const cards = await cardsNamed($, refs)
  return { id, label: cards.ok ? finishedAgentLabel(id, agent, cards.value) : finishedAgentLabel(id, agent, refs, cards.reason) }
}

// The cards a SendMessage names join the brief of the agent it goes to. 50 Arms is asked only when they would replace those of an earlier message: one that names no card must not.
async function noteResume($: any, to: string, text: unknown): Promise<void> {
  const refs = cardShapedRefsIn(text)
  if ((await read($, agentBriefs)).resumed?.[to] !== undefined) {
    const cards = await cardsNamed($, refs)
    if (cards.ok && cards.value.length === 0) return
  }
  await update($, agentBriefs, cur => briefResumed(cur, to, refs))
}

// A final task notice for a sub-agent the main loop spawned in the background is that agent's finish (an interim notice is none: the sub-agent only waits for work of its own): the
// finish rides the notice's own prompt (with the registry's `sub_agent_stop` text). The cards of the last message to the agent end with it; its own brief stays, so a resume that ends again names those cards too.
async function finishNoticeLabel($: any, notice: TaskNotice | null): Promise<FinishedAgent[]> {
  if (notice === null || notice.interim) return []
  const agent = (await read($, spawnedAgents))[notice.taskId]
  if (announcedBy(agent) !== 'notice' || agent === undefined || isEarlierRunsNotice(agent, notice.toolUseId) || (await waitsForResumedRun($, notice.taskId))) return []
  return endBackgroundAgent($, notice.taskId, agent)
}

// Whether a sub-agent ended its turn to wait for a run it resumed. The engine does not know that it waits, so its notice for the waiting sub-agent reads as final; the run goes on, since the awaited report resumes it.
async function waitsForResumedRun($: any, id: string): Promise<boolean> {
  return waitsForOwnWork((await read($, spawnedAgents))[id]) && owesReportTo(await read($, ownStartReports), id)
}

// What the main session is told beside such a notice, which says only that the sub-agent completed
async function waitLines($: any, notice: TaskNotice | null): Promise<string[]> {
  if (notice === null || notice.interim || !(await waitsForResumedRun($, notice.taskId))) return []
  return [waitingNotice((await read($, spawnedAgents))[notice.taskId]?.description ?? '', notice.taskId, '')]
}

// A background sub-agent's real end (its final task notice, or the report `agent.report` reads as the end of a start of the plugin's own): its holds and owed texts end with it, a hold past the hold line reported, and its brief ends.
// It stops counting as running and its activity row closes.
// The label of its finish is returned when the main loop spawned it (announcedBy), for the next prompt or tool result to name.
async function endBackgroundAgent($: any, id: string, agent: SpawnedAgent | undefined): Promise<FinishedAgent[]> {
  // a message that waits for it resumes it, and the resume's own end ends it; a run already ended (its report and its task notice, or a notice sent again) ends once
  if (agent !== undefined && !endsRun(agent)) return []
  if (agent !== undefined) await updateSpawned($, id, cur => ({ ...cur, runEnded: true }))
  await noteRunEnded($, id)
  await endAgentContext($, id, true)
  if (!(await signedInWithAgent($))) return []
  const refs = briefRefsOf(await read($, agentBriefs), id)
  await endBrief($, id)
  return announcedBy(agent) === 'notice' && agent !== undefined ? [await finishRecord($, id, agent, refs)] : []
}

// The end of a background sub-agent that no task notice tells: the engine gives the first run of a start of the plugin's own no task, so its report is the one thing that says it ended, and one a waiting message held is found ended by a look of
// the ready loop. The finish goes through the same record as every sub-agent's (`finishedAgents`, taken by the main loop's next prompt or tool result),
// and the report's own text is told by `deliverOwnReports`.
async function finishBackgroundAgent($: any, id: string, agent: SpawnedAgent | undefined): Promise<void> {
  const labels = await endBackgroundAgent($, id, agent)
  if (labels.length > 0) await update($, finishedAgents, cur => [...cur, ...labels])
}

const OWN_REPORT_RETRY_MS = 15_000
let ownReportPump: Promise<void> | null = null
let ownReportRetry: { cancel: () => void } | null = null

// reports the session refused, held out of every pass until the retry: a pass still running would otherwise tell a put-back report again at once
const heldOwnReports = new Set<string>()

function retryOwnReports($: any): void {
  ownReportRetry?.cancel()
  ownReportRetry = $.clock.after(OWN_REPORT_RETRY_MS, () => {
    heldOwnReports.clear()
    detach($, 'Telling a sub-agent report', deliverOwnReports($))
  })
}

// the next report owed that this pass has not failed on and that waits for no retry, read inside an `update` so it is the state as it stands now (a `read` shows the state as the hook began), null when none
async function nextOwedReport($: any, failed: ReadonlyMap<string, string>): Promise<OwedReport | null> {
  let next: OwedReport | null = null
  await update($, ownStartReports, cur => {
    next = ownReportsOwed(cur).find(o => !failed.has(o.run) && !heldOwnReports.has(o.run)) ?? null
    return cur
  })
  return next
}

const REFUSED_REPORT = 'A sub-agent report the session refused'

// the sub-agents a report is being sent to now: a resume raised meanwhile with no caller is that message's
const reportSends = new Set<string>()

// Which callers Claude Code may tell the end of a run they resumed: those whose turn runs now. One that stopped to wait is told by the plugin, and so is every one while the engine's list cannot be read: told twice is better than never woken.
async function callersInTurn($: any): Promise<(caller: string) => boolean> {
  const spawned = await update($, spawnedAgents, cur => cur)
  const listed: { id: string; status: string }[] = await $.agent.list().catch(() => [])
  return caller => listedAlive(listed, caller) && !waitsForOwnWork(spawned[caller])
}

// The report of the run a resume begins is owed just before the engine starts it, so the report always finds its record and an earlier run's late report hardly ever does; a resume that started nothing owes nothing.
// `resumed`: null for any start that no resume owes to a sub-agent.
async function startOwing($: any, resumed: { run: string; owed: Omit<OwnStartReport, 'notice'> } | null, start: () => Promise<any>): Promise<any> {
  if (resumed === null) return start()
  const { run, owed } = resumed
  await update($, ownStartReports, cur => ownStartRecorded(cur, run, owed))
  let started = false
  try {
    const answer = await start()
    started = answer.deny === undefined && typeof answer.agentId === 'string' && answer.agentId !== ''
    return answer
  } finally {
    if (!started) await update($, ownStartReports, cur => ownReportSettled(cur, run))
  }
}

// Tells each owed report of a start of the plugin's own, or of a run a sub-agent resumed, oldest first, one pump at a time. A report is DELIVERED when the engine call that carries it is made (as the relay's events are): it leaves `$.state` then, so a reload
// of the plugin neither strands it nor tells it twice, and the pump does not wait for a prompt that settles only when the turn ends. A report to the main conversation that the session then refuses is put back (after the ones now owed)
// and tried again. A send to a calling sub-agent that fails, or a caller list that cannot be read, leaves that report where it is for the next try and holds no other report back. A failure is shown once however often it is tried again.
// A calling sub-agent that has ended is sent nothing, since a message would resume it. One that ended its turn to wait for this report is sent it: the resume is what it waits for.
function deliverOwnReports($: any): Promise<void> {
  if (ownReportPump !== null) return ownReportPump
  ownReportPump = (async () => {
    const failed = new Map<string, string>()
    try {
      for (let owed = await nextOwedReport($, failed); owed !== null; owed = await nextOwedReport($, failed)) {
        const { run } = owed
        try {
          const { to } = owed.entry
          if (to !== null) {
            // with its caller ended, nobody waits for this resumed run any more, and Claude Code told its end to the main conversation
            if (await callerRuns($, to)) {
              reportSends.add(to)
              const sent = await $.session.send({ to: { agentId: to }, text: owed.notice }).finally(() => reportSends.delete(to))
              if (sent?.isDelivered !== true) throw new Error(`the report of ${run} to ${to} was not delivered (${sent?.reason ?? 'no reason given'})`)
            }
            await update($, ownStartReports, cur => ownReportSettled(cur, run))
            continue
          }
          // a running turn reads the report as a note, beside its next tool result: the engine keeps a prompt until that turn ends, and would then start another for work already done. An idle session is woken by a prompt.
          // Whether a turn runs is asked of the newest state: a `read` shows it as the hook that raised the report began.
          const asNote = useActiveTurn(true, (await update($, turn, cur => cur)).isRunning)
          // the call is made here (a prompt's own promise settles when the turn ends): the report is delivered, and watched for a refusal. A settling write that fails after the call leaves the report owed, so the next try
          // tells it again and its refusal goes unwatched: the one repeat, as the relay's after a reload between its call and its cursor write.
          const { done } = await issueLine($, owed.notice, asNote)
          await update($, ownStartReports, cur => ownReportSettled(cur, run))
          void done.then(failure => (failure === null ? void toldFailures.delete(REFUSED_REPORT) : refusedOwnReport($, owed, failure))).catch(err => lostOwnReport($, owed, err))
        } catch (err: any) {
          failed.set(run, errMessage(err))
        }
      }
    } finally {
      ownReportPump = null
    }
    if (failed.size > 0) {
      retryOwnReports($)
      throw new Error(`a sub-agent's report was not told, and is tried again: ${[...failed.values()].join('; ')}`)
    }
  })()
  return ownReportPump
}

// the session refused a report the engine call carried: it is owed again, held until the retry, and said so once. The text names no sub-agent, so refusals of several reports for one cause are one failure, not toasts that alternate.
async function refusedOwnReport($: any, owed: OwedReport, failure: string): Promise<void> {
  heldOwnReports.add(owed.run)
  await update($, ownStartReports, cur => ownReportPutBack(cur, owed.run, owed.entry))
  detach($, REFUSED_REPORT, Promise.reject(new Error(`a sub-agent's report was not told to the session, and is tried again: ${failure}`)))
  retryOwnReports($)
}

// a refused report that could not be put back is lost: said loudly, naming it
function lostOwnReport($: any, owed: OwedReport, err: unknown): void {
  detach($, `A sub-agent report was lost (${owed.run})`, Promise.reject(new Error(`the report of sub-agent ${owed.run} ("${owed.entry.description}") was refused by the session and could not be put back (${errMessage(err)}), so it is lost: ${owed.notice.slice(0, FAILURE_TOAST_MAX)}`)))
}

// whether the sub-agent that resumed a run still runs (a message to one that ended would resume it), or waits for work of its own; a list that cannot be read is a failure, tried again
async function callerRuns($: any, agentId: string): Promise<boolean> {
  let waits = false
  // read inside an `update`, so it is the state as it stands now
  await update($, spawnedAgents, cur => {
    waits = waitsForOwnWork(cur[agentId])
    return cur
  })
  return waits || listedAlive(await $.agent.list(), agentId)
}

// The uuids among `pending` that a model request of the turn carried: the engine stored the request's answer after the note's row. A read that fails
// leaves its note unread (the session is woken for it) and is toasted, since nothing else shows it.
async function carriedNotes($: any, pending: string[]): Promise<string[]> {
  const carried: string[] = []
  for (const uuid of pending) {
    try {
      const read = await hostCall($, 'reading what the turn stored after a note', Promise.resolve($.session.messages({ after: uuid })))
      if (typeof read?.deny === 'string') throw new Error(read.deny)
      if (Array.isArray(read) && read.length > 0) carried.push(uuid)
    } catch (err: any) {
      $.ui.toast(`A note could not be checked as read, so the session is woken for it: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
    }
  }
  return carried
}

// the main loop's turn ended (a sub-agent's `turn.complete` carries its agentId and is not this).
async function onTurnComplete($: any, e: any, next: any) {
  if (e.agentId === undefined) shortenWaits()
  // read first: a `read` answers what stood as this hook began, before a next turn began
  const presence = e.agentId === undefined ? read($, personPresence) : null
  const r = await next(e)
  const question = presence !== null && e.isAborted !== true && e.reason === 'answer' ? questionOf(e.answer) : null
  // detached: the turn end never waits on the report
  if (question !== null) detach($, QUESTION_TASK, Promise.resolve(presence).then(p => reportQuestion($, 'text', questionText(question, e.answer), p!.answers)).then(message => handQuestionMessage($, message)))
  await endAgentPrompts($, e.agentId)
  if (e.agentId === undefined) {
    mainTurnEnds++
    // a break is waiting for this turn end: the record shows the host raised the event (a missing turn-complete after a flag-set means it did not, or a step below threw before the decision)
    if (clearAtBreak) await noteBreak($, 'turn-complete', { isAborted: e.isAborted === true, reason: e.reason })
    // the notes appended after the last tool result: a model request of the turn that followed carried each one the engine stored a row after
    const carried = e.isAborted === true ? [] : await carriedNotes($, (await read($, turn)).pending)
    // `unread` is set inside the updater, which sees the turn as it is when the write happens (a note appended during the reads is still pending in it)
    let unread = null as UnreadNotes | null
    let shown: string[] = []
    let unshown: string[] = []
    await update($, turn, cur => {
      const left = notesCarried(cur, carried)
      shown = shownReportsOf(cur, carried)
      unshown = shownReportsOf(left, left.pending)
      const ended = turnEnded(left, e.isAborted === true)
      unread = ended.unread
      return ended.turn
    })
    if (shown.length > 0) detach($, SHOWN_TASK, reportShown($, shown))
    // detached: the turn.complete hook does not wait on the session taking a prompt
    if (unread !== null) detach($, 'Telling the session', pointAtNotes($, unread, unshown))
    // a card let go of during the turn: the engine holds a queued prompt's turn until this hook has answered, so the next turn begins in the place this one tells
    await leaveOwed($, true)
    await reportTurnActivity($, 'idle')
    // a sub-agent's end is not the session going idle
    await armKeepalive($, false)
    // the agent's ready, said during this turn, starts the compaction now that the turn is over
    await syncCompaction($, { start: true })
    await clearAtNaturalBreak($)
    // a person's Stop takes the session off the ready list; any other turn's end is when finished work is noticed
    if (e.isAborted === true && (await read($, readyLoop)) !== null) detach($, 'Ready list', leaveReady($, READY_STOPPED, true))
    else detach($, 'Ready list', syncReady($))
    await syncTitleOnTurn($)
    await leaveSettled($)
  } else {
    // a sub-agent's turn ended: its run ends with it, unless it is a background one that answered and whose end is still to come. A turn that failed or was interrupted is the end of any run
    if (e.reason !== 'answer' || !outlivesTurn((await read($, spawnedAgents))[e.agentId])) await noteRunEnded($, e.agentId)
    // a turn that failed has no stop: a report held for it is owed to nobody any more, which the pump settles
    if (e.reason !== 'answer') {
      await update($, ownStartReports, cur => inTurnUntold(cur, e.agentId))
      detach($, 'Telling a sub-agent report', deliverOwnReports($))
    }
  }
  detach($, 'Plan refresh', refresh($))
  void watchRelay($)
  return r
}

// the main loop's turn began. Turn.start also fires for a sub-agent's turn and an engine fork (they carry an agentId), and only the main loop's
// turn.complete clears the turn state, so a sub-agent's start is no part of the main loop's state: it would leave isRunning true and the resume prompt unsent.
async function onTurnStart($: any, e: any, next: any) {
  if (e.agentId !== undefined) return next(e)
  // a look of the ready loop acts on nothing it read before a turn began (lookGoesOn)
  readyTurns++
  turnBeginning = {}
  idleSinceLastWait = false
  askSawIdle = false
  if (relayRun !== null) relayRun.shortWaits = 0
  cancelKeepalive()
  await update($, personPresence, cur => presenceTurnStarted(cur, String(e.text ?? '')))
  const since = await read($, idleSince)
  const now = await $.clock.now()
  // a running turn is no idle period; a reload that finds one running resumes from nothing (armKeepalive), never from the last turn's end
  await update($, idleSince, () => null)
  if (keepalivePlan !== null && since !== null && now >= since + KEEPALIVE_GIVE_UP_MS) detach($, 'Plan tab re-check', recheckTab($))
  await update($, turn, () => turnStarted())
  turnBeginning = null
  const begun = nudgesBegunBy(String(e.text ?? ''))
  await reportTurnActivity($, 'in_turn', false, () => begun.forEach(n => n.startTried()))
  await syncCompaction($, { start: false })
  await syncTitleOnTurn($)
  return next(e)
}

// The app's session title (without any mark), handed to `session_connect`; and the main transcript's path. The answer's `sessionTitle` sets
// the marks (sessionTitle) on Claude Code's own title, the one a terminal shows; the desktop app's title is syncTitleMark's.
async function onTitle($: any, e: any, next: any) {
  await noteTranscript($, e)
  const held = typeof e.session_title === 'string' ? e.session_title.trim() : ''
  // a session start or a prompt: the session is about to act, so its turn counts as running (the waiting mark follows the turn's end)
  const marked = held ? sessionTitle(held, await read($, view), await read($, relay), { ...(await titleActivity($)), turnRunning: true }) : ''
  const t = unmarkedTitle(held)
  // on a desktop session the app's title, which syncTitleMark keeps in `title`, is the latest; the event's copy may be older
  if (t && (!(await read($, desktopHosted)) || (await read($, title)) === null)) await update($, title, () => t)
  const below = await next(e)
  return marked && marked !== held ? { ...below, sessionTitle: marked } : below
}

// a prompt also checks the desktop app's title, which may have been renamed since the last load (a session start does not: the session is not
// bound yet, so `$.mcp.call` throws there)
async function onPromptTitle($: any, e: any, next: any) {
  const r = await onTitle($, e, next)
  requestTitleSync($)
  return r
}

// the events warning's reason, toasted once on the transition into the warning (a redraw that shows the same warning says nothing).
// One pass: read the view and relay, compute the warning, store it atomically, toast if the update changed it. The update cannot read those two
// atoms itself, so a snapshot that went stale between the read and the update can only repeat one toast or miss one, never store a wrong warning
// for long: the next write path (a load or a relay state change) computes it again from the latest state.
async function noteEventsWarning($: any): Promise<void> {
  const v: PlanView = await read($, view)
  const relayState: RelayState = await read($, relay)
  const warning = eventsWarning(v, relayState)
  // a listener still starting is no warning, but a later reading may be one: the plan is loaded again until the reading changes
  if (listenerStarting(v)) holdListenerRecheck($)
  let changed = false
  await update($, eventsWarned, cur => {
    changed = cur !== warning
    return warning
  })
  if (!changed) return
  const reason = eventsReason(v, relayState)
  if (reason === null) return
  // a relay fault raised while the session is still starting is held for the rest of the grace period and told then if it is still true
  const left = await startupOf($).graceLeft()
  if (left > 0) holdEventsToast($, left)
  else $.ui.toast(reason.slice(0, TOAST_ERROR_MAX))
}

// one held toast at a time: when the grace period has passed the warning the session carries NOW is told (never a stale one)
function holdEventsToast($: any, left: number): void {
  if (eventsToastHeld) return
  eventsToastHeld = true
  detach($, 'Events warning', (async () => {
    try {
      await $.clock.sleep(left)
    } catch {
      // the wait rejects when the plugin's environment is unloaded
      return
    } finally {
      eventsToastHeld = false
    }
    const v: PlanView = await read($, view)
    const relayState: RelayState = await read($, relay)
    const reason = eventsWarning(v, relayState) === null ? null : eventsReason(v, relayState)
    if (reason !== null) $.ui.toast(reason.slice(0, TOAST_ERROR_MAX))
  })())
}

// one waiting reload at a time while the dashboard reads the listener as starting. The reload's own events-warning pass holds the next one
// while the reading still says starting, so the reloads end when the listener comes up or the dashboard's grace ends (a warning, told once).
function holdListenerRecheck($: any): void {
  if (listenerRecheckHeld) return
  listenerRecheckHeld = true
  detach($, 'Listener recheck', (async () => {
    try {
      await $.clock.sleep(LISTENER_STARTING_RECHECK_MS)
    } catch {
      // the wait rejects when the plugin's environment is unloaded
      return
    } finally {
      listenerRecheckHeld = false
    }
    await refresh($, true)
  })())
}

async function drawBand($: any, e: any, next: any) {
  if (e.props.hasSurvey) return next(e)
  const v = await read($, view)
  // a dismissed band draws nothing, whatever the connection (the footer button brings it back)
  if (await read($, dismissed)) return next(e)
  const permissions = await read($, permissionRequests)
  const newestPermission = permissions.at(-1)
  const relayState: RelayState = await read($, relay)
  const heldInput = relayState.phase === 'held' && v.connected !== null && relayState.planId === v.connected.id ? HELD_FOR_INPUT_BAND : null
  // a report to 50 Arms that failed loudly shows here until a later report is sent
  const held = heldInput ?? bandLine((await read($, behavior)).queue)
  return renderBand(
    $.ui.resolve(e),
    handlers($),
    v,
    e.surface === DESKTOP_SURFACE,
    await read($, busy),
    newestPermission === undefined ? null : { count: permissions.length, newest: asApproval(newestPermission) },
    await read($, signInRequest),
    e.props.bodyColumns,
    held,
    await read($, machineRegistration),
    shownStatus(v, await read($, startup)),
    computerPart(await read($, computerConnect)),
  )
}

// The footer: the engine's own mode labels (next) stay, with ONE plan button beside them. Nothing
// to say (loading) leaves the site untouched; no MCP server reads `50 Arms · off`.
async function drawSessionMode($: any, e: any, next: any) {
  const v = await read($, view)
  const label = footerLabel(v)
  if (label === null) return next(e)
  return renderFooter($.ui.resolve(e), handlers($), label, footerTone(v), await next(e), e.surface)
}

// 50 Arms refs in an assistant reply drawn as links to the dashboard's ref redirect. Reads only the `view` atom (filled at refresh): no network in the draw.
// The text is rewritten in the props and handed on (the engine's type declarations, ui.render: "rewrite `props`"), so the engine's own drawing
// and any hook below stay in effect; the stored message is untouched, and `onScreen` rides along as received. Nothing to link
// (the view not loaded, no dashboard origin known, no ref in the text) leaves the event as it is.
async function drawAssistantMessage($: any, e: any, next: any) {
  const v = await read($, view)
  // a view not loaded or with no dashboard origin: the reply is drawn as written. So is a text that is not a string (the engine's declarations type it `string`;
  // this only guards the engine one day sending a block with none, which `linkRefs` would throw on)
  if (v.phase !== 'ready' || v.dashboardUrl === null || typeof e.props.text !== 'string') return next(e)
  const text = linkRefs(e.props.text, v.dashboardUrl, v.connected?.id ?? null)
  return next(text === e.props.text ? e : { ...e, props: { ...e.props, text } })
}

// The dashboard server this session has now (serverOf, hooks/plan/server.ts, reads the session's tool list). A session with neither name, or a list
// that cannot be read (the engine has not bound the session yet), is the plugin's own name: the call then fails as the engine's "no such server",
// which the pacing claim waits out and then refuses (the strict cap). Nothing is remembered: the list is the live state.
async function liveServer($: any): Promise<string> {
  try {
    return serverOf((await $.tool.list()).map((t: any) => t.name)) ?? SERVER
  } catch {
    return SERVER
  }
}

// What the repo of the held card declares, read once a minute and not at every edit. The card names its board (`board_id`) and its type, the board its repo (`repo_name`: two reads that need only the permission to view
// cards), and the repo's row its card-form worktree command; a Job card wants none. While 50 Arms cannot be read, only the answer that none is wanted stands, and is asked again a minute later: a command is never run from an old answer.
const CARD_FORM_TTL_MS = 60_000
let cardForm: { card: string; at: number; form: CardForm } | null = null

// A read of 50 Arms on a card's behalf: its body, or a failure that names the card
async function readFor($: any, card: string, path: string, extra?: object): Promise<unknown> {
  const r = await api($, 'GET', path, extra)
  if (!r.ok) throw new Error(`50 Arms could not be read for ${card}'s repo: ${errText(r)}`)
  return r.body
}

// The repo of a card: its board's `repo_name` (the card's `board_id`, then the board's row). null: a Job card, which has no card worktree and is never moved for. Throws when 50 Arms cannot be read.
async function readCardRepo($: any, card: string): Promise<string | null> {
  const { boardId, isJob } = cardRowOf(await readFor($, card, `/api/issues/${card}`, { query: { fields: { board_id: true } } }), card)
  return isJob ? null : repoOfBoard(await readFor($, card, `/api/boards/${boardId}`), boardId)
}

async function readCardForm($: any, card: string): Promise<CardForm> {
  const now = await $.clock.now()
  const kept = cardForm?.card === card ? cardForm.form : null
  if (kept !== null && now - cardForm!.at < CARD_FORM_TTL_MS) return kept
  let form: CardForm
  try {
    const repo = await readCardRepo($, card)
    form = repo === null ? { kind: 'none' } : cardFormOf(repo, await readFor($, card, `/api/repos/${encodeURIComponent(repo)}`, { query: { fields: { github_remote: true, worktree_card_command: true } } }))
  } catch (err) {
    if (kept?.kind !== 'none') throw err
    form = kept
  }
  cardForm = { card, at: now, form }
  return form
}

// ONE git call: where the session stands, asked in its project root, which a shell's `cd` does not move and a worktree move does; or what the folder `at` is. A call that fails to run is `unknown`, never a guess.
async function sessionStanding($: any, at?: string): Promise<Standing> {
  try {
    const out = await $.process.run([...GIT_QUESTION], { cwd: at ?? (await $.session.root()), timeoutMs: GIT_STATUS_TIMEOUT_MS })
    return standingOf({ exitCode: out.exitCode, stdout: String(out.stdout), stderr: String(out.stderr) })
  } catch (err: any) {
    return unknownStanding(errMessage(err))
  }
}

// The engine's own EnterWorktree or ExitWorktree, or the shell's own `cd` (Bash), through the plugin's tool call: null when the session or its shell was moved, else why not. The move itself is the engine's: where the app asks the person, or refuses, that is the answer here.
async function moveSession($: any, call: { tool: 'EnterWorktree'; path: string } | { tool: 'ExitWorktree'; action: 'keep' } | { tool: 'Bash'; command: string }): Promise<{ error: string } | null> {
  try {
    const out = await $.tool.call(call)
    return out.deny !== undefined || out.isError === true ? { error: String(out.deny ?? out.text ?? 'the engine refused') } : null
  } catch (err: any) {
    return { error: errMessage(err) }
  }
}

// Waits for what another hook is doing. A hook's own 10 s stand still only while a `$` call of its own is in flight, and `$.clock.sleep` is the one call that does not stop them, so the wait is a process that does nothing
// for `stepMs` (a minute unless the caller names less), again until the other hook is done (the wait ends the moment that hook does: the process left behind only finishes its step). Where that process does not run, what is left of the 10 s is the wait.
const WAIT_STEP_MS = 60_000
const WAIT_MARGIN_MS = 30_000
async function waitForHook<T>($: any, run: Promise<T>, stepMs = WAIT_STEP_MS): Promise<T> {
  const done = run.then(() => 'done', () => 'done')
  const waited = () => nodeProgram($).then(node => $.process.run([node, '-e', `setTimeout(() => {}, ${stepMs})`], { timeoutMs: stepMs + WAIT_MARGIN_MS })).then((r: any) => (r.exitCode === 0 ? 'waited' : 'broken'), () => 'broken')
  while ((await Promise.race([done, waited()])) === 'waited');
  return run
}

// The card worktree check's environment: every `$` call of the check (builder/guard.ts is the pure order of its steps). A process run through `$` does not count against the hook's 10 s, so the repo's real command runs here.
function checkEnv($: any, signal: AbortSignal): CheckEnv {
  return {
    record: () => read($, cardWorktree),
    beside: () => read($, cardsBeside),
    remember: async (card, change) => {
      await update($, cardWorktree, cur => (cur?.card === card ? { ...cur, ...change } : cur))
      await update($, cardsBeside, cur => (cur.some(record => record.card === card) ? cur.map(record => (record.card === card ? { ...record, ...change } : record)) : cur))
    },
    standing: () => sessionStanding($),
    worktree: async (card, top) => {
      const form = await readCardForm($, card)
      if (form.kind === 'none') return null
      const folder = await folderRepo($, top)
      const notItsRepo = folderIsRepoError(form.repo, folder, form.remote)
      if (notItsRepo !== null) return { error: notItsRepo, isOtherRepo: folderIsOtherRepo(folder, form.remote) }
      const made = await runWorktreeCommand($, cardArgv(form.template, card), top)
      return 'error' in made ? { error: made.error, isOtherRepo: false } : made
    },
    // the shell's folder as the hook began: the plugin's own `cd` does not change what this reads within the hook (EV-1375)
    folders: async () => ({ shell: String(await $.session.cwd()), root: String(await $.session.root()) }),
    cd: folder => moveSession($, { tool: 'Bash', command: `cd "${folder}"` }),
    enter: path => moveSession($, { tool: 'EnterWorktree', path }),
    exit: () => moveSession($, { tool: 'ExitWorktree', action: 'keep' }),
    tell: text => tellModel($, text),
    now: () => $.clock.now(),
    waitFor: run => waitForHook($, run),
    signal,
  }
}

// The session's own EnterWorktree and ExitWorktree, passed on as they are: what the app answers is read. An accepted one ends what the check remembered of its last decision, and a refused entry into the card's worktree is the one
// thing that ends a refusal of the check without a move. A call a person stopped is no answer of the app (by the app's code a plain No to its question stops the turn too; a No with words comes back as a refusal). The app
// takes a relative path, and judges the whole call, from the shell's folder.
async function onOwnMove($: any, e: any, next: any): Promise<any> {
  const r = await next(e)
  if (e.agentId !== undefined || raisedByPlugin(next.origin, e)) return r
  const env = checkEnv($, next.signal)
  if (r.deny === undefined && r.isError !== true) await noteOwnMove(env)
  else if (e.tool === 'EnterWorktree' && typeof e.path === 'string' && !next.signal.aborted) {
    const shell = await $.session.cwd()
    const at = /^([A-Za-z]:|[\\/])/.test(e.path) ? e.path : `${shell}/${e.path}`
    await noteRefusedEntry(env, { at: await sessionStanding($, at), shell: await sessionStanding($, shell), text: String(r.deny ?? r.text) })
  }
  return r
}

// The answer of a registration whose worktree check threw or ran out of time (a timeout has no message of its own)
async function afterCheckFault($: any, e: any, next: any): Promise<any> {
  const verdict = await faultVerdict(checkEnv($, next.signal), `the worktree check failed (${next.error.message ?? next.error.kind})`)
  return verdict.go ? next(e) : { deny: verdict.deny }
}

// The card the session holds, as 50 Arms just answered it (null: none, its key has ended, or the ready loop clears a finished job). One update changes the record, so of two callers one sees the old card go and owes the leave of its
// worktree (`leaveOwed`). The worktree itself is never removed: the repo's cleanup does that.
async function noteCard($: any, card: string | null): Promise<void> {
  const before: { record: CardWorktree | null } = { record: null }
  await update($, cardWorktree, cur => {
    before.record = cur
    if ((cur?.card ?? null) === card) return cur
    return card === null ? null : heldCard(card)
  })
  // held now, so no longer beside
  if (card !== null) await update($, cardsBeside, cur => besideWithout(cur, card))
  const left = before.record
  if (left !== null && left.card !== card) await update($, leavesOwed, cur => [...cur, left])
  // a card let go of and held again before the leave: the session stays where it is
  else if (card !== null) await update($, leavesOwed, cur => (cur.some(owed => owed.card === card) ? cur.filter(owed => owed.card !== card) : cur))
  if ((await update($, leavesOwed, cur => cur)).length > 0) await leaveOwed($, false)
}

// A transition of the card the session holds, as the dashboard answered it: one that ends the card's work (Done or Cancelled) takes the session out of the card's worktree at once, before its next step, since the
// next thing a finished card's session does is remove that worktree, which the app cannot do while the session stands in it; one that opens the card again lets the check move it back in. The session still holds the card.
async function noteCardMoved($: any, body: unknown, action: unknown): Promise<void> {
  const moved = movedCardOf(body)
  await noteCardBeside($, moved, action)
  const ending: { record: CardWorktree | null } = { record: null }
  await update($, cardWorktree, cur => {
    ending.record = null
    if (cur === null || cur.card !== moved.card || cur.ended === moved.ended) return cur
    if (moved.ended) ending.record = cur
    // the session leaves the place an earlier decision found for it, so nothing that decision remembered holds when the card opens again
    return moved.ended ? { ...cur, ended: true, stays: null, last: null } : { ...cur, ended: false }
  })
  const ended = ending.record
  if (ended === null) return
  await update($, leavesOwed, cur => [...cur, ended])
  await leaveOwed($, true)
}

// The same answer for a card beside the held one: a pickup claims it, and a hand-back or the end of its work lets it go.
async function noteCardBeside($: any, moved: { card: string; ended: boolean }, action: unknown): Promise<void> {
  if (moved.ended || action === 'rollback_pickup') await update($, cardsBeside, cur => besideWithout(cur, moved.card))
  else if (action === 'pickup' && (await read($, cardWorktree))?.card !== moved.card) await update($, cardsBeside, cur => besideWith(cur, moved.card, null))
}

// A move out that the model does not know of makes its next relative path act on the shared checkout. So the session leaves only where the model is told before it chooses its next command: between turns, as a
// turn ends, and within the call of the model's own that ends the work or takes something new (`now`). A card let go of in the middle of a turn, which only a load or another call hears of, is owed until that turn ends: the
// model may already be writing its next command. A row appended as a turn starts misses that turn's first request, so a prompt waits for a leave under way (`leaveSettled`) and holds back a new one (`turnBeginning`).
let leaving: Promise<void> | null = null
// set from a prompt's arrival, or a turn's start, until the turn's state says it runs
let turnBeginning: object | null = null
// how long an entered prompt may take to start its turn before it is read as one that starts none
const TURN_BEGINS_MS = 5_000

// One leave runs at a time, and `leaving` is set before its first step, so whoever asks finds it.
function leaveOwed($: any, now: boolean): Promise<void> {
  const run: Promise<void> = takeOwedLeaves($, now, leaving).finally(() => {
    if (leaving === run) leaving = null
  })
  leaving = run
  return run
}

async function takeOwedLeaves($: any, now: boolean, before: Promise<void> | null): Promise<void> {
  if (before !== null) await waitForHook($, before.catch(() => undefined))
  // both asked of the newest values: a load that began before the turn would read that none runs
  const owed: CardWorktree[] = await update($, leavesOwed, cur => cur)
  if (owed.length === 0) return
  // a sub-agent start or an edit has the session's folder to itself for a moment: the leave stays owed, and the turn's end makes it
  if (isPlaceTaken()) return
  if (!now && (turnBeginning !== null || (await update($, turn, cur => cur)).isRunning)) return
  const root = String(await $.session.root())
  const standing = await sessionStanding($)
  const left = owed.find(record => standsInCardsPlace(root, standing, record))
  if (left !== undefined) await leaveCardsPlace($, left, root)
  // taken off the list only now, so a reload in the middle of a leave still owes it
  await update($, leavesOwed, cur => cur.filter(record => !owed.some(done => done.card === record.card)))
}

// waits for a leave under way, if any; how it went is its own caller's to say
async function leaveSettled($: any): Promise<void> {
  if (leaving !== null) await waitForHook($, leaving.catch(() => undefined))
}

// The prompt that held the leaves back started no turn: what is owed is left now. A later prompt's, or a turn's, own mark stands.
async function noTurnBegan($: any, beginning: object): Promise<void> {
  if (turnBeginning !== beginning) return
  turnBeginning = null
  await update($, personPresence, presenceNoTurn)
  await leaveOwed($, false)
}

// The session leaves the place it was put for its card, its project root `root`, with the engine's own ExitWorktree and `keep`, and is told where it stands and where the worktree is. A leave that fails is told with the one call to make.
async function leaveCardsPlace($: any, left: CardWorktree, root: string): Promise<void> {
  const refused = await moveSession($, { tool: 'ExitWorktree', action: 'keep' })
  if (refused === null) return tellModel($, leftText(left.card, root, String(await $.session.root())))
  // a session opened in the worktree entered none: the engine answers that as an error which says `No-op`, and there is nothing to leave
  if (!/\bno-op\b/i.test(refused.error)) await tellModel($, leaveFailedText(left.card, refused.error))
}

// A structured brief's start runs as its own agent type (builder/card-type.ts). The types registered live in this module's memory and in the engine's, which drops a plugin's types when it unloads it, so a
// reload starts with none on both sides. Each load tags its types with a mark of its own, so a start after a reload never takes the name of a type a sub-agent started before it was
// started as (its resume asks for that name).
const cardTypes = new CardTypes(Math.random().toString(36).slice(2, 8))
const CARD_TYPE_FAULT = 'A 50 Arms card agent type'

// One text for every caller: the profile's instruction for the target (and a gate reviewer's gate), read whole from its reply file, with the role's tools and hints as answered (card-type.ts
// `toolsOf` reads the tools, pacing-guard.ts `designerCallCheck` the hints); a profile, target or gate the dashboard does not know answers its refusal. `startName`: the start it is read for; a read that starts nothing is the main conversation's
async function readInstruction($: any, profile: string, query: Record<string, string>, startName?: string): Promise<InstructionRead> {
  const r = await api($, 'GET', `/api/agent-profiles/${profile}/instruction`, { query, reply_to_file: true, ...(startName === undefined ? {} : { conversation: startName }) })
  if (!r.ok) throw new Error(errText(r))
  const text = r.body?.instruction
  if (typeof text !== 'string' || text === '') throw new Error('bad_response: the answer carried no instruction')
  return { instruction: text, tools: r.body?.tools, hints: r.body?.hints }
}

// how often a start name's end is sent before it is given up as lost: about six minutes of `retryDelay`
const START_NAME_TRIES = 10
// the refusal of a key that belongs to no session (a dispatched agent's): 50 Arms holds its claims by the dispatch and keeps no start name of it, so there is nothing to end
const NO_START_NAMES_OF_KEY = 'start_name_needs_session_key'

// Tells 50 Arms that a start name became the sub-agent `agentId`, or was given up (null). Until it is told, a reviewer's verdict does not match its own claim, or the gate of a failed start stays claimed, so a failure that may pass is sent again.
async function reportStartNameEnd($: any, startName: string, agentId: string | null): Promise<void> {
  const path = `/api/plan-sessions/me/start-names/${startName}/${agentId === null ? 'given-up' : 'started'}`
  for (let tries = 1; ; tries += 1) {
    const r = await api($, 'POST', path, agentId === null ? {} : { body: { agent_id: agentId } })
    if (r.ok || r.body?.error === NO_START_NAMES_OF_KEY || isSignedOut(r) || outcomeRevokedBy(r) !== null) return
    if (tries === START_NAME_TRIES || isFinalRefusal(r.status, r.body?.error)) throw new Error(errText(r))
    await $.clock.sleep(retryDelay(tries))
  }
}

function cardTypeEnv($: any): CardTypeEnv {
  return {
    instruction: (profile, query, startName) => readInstruction($, profile, query, startName),
    endStartName: (startName, agentId) => detach($, agentId === null ? 'Telling 50 Arms that a sub-agent did not start' : 'Telling 50 Arms which sub-agent started', reportStartNameEnd($, startName, agentId)),
    // the role's platform tools are named for the server the session has: a dispatched agent's is `platform`, not the plugin's (DASHBOARD_SERVERS)
    server: () => liveServer($),
    baseText: () => CARD_TYPE_BASE,
    register: (spec) => $.agent.register(spec),
    statusOf: async (card: string) => {
      const r = await api($, 'GET', `/api/issues/${card}`)
      if (!r.ok) throw new Error(errText(r))
      const status = r.body?.status
      if (typeof status !== 'string') throw new Error('bad_response: the card read carried no status')
      return status
    },
    warn: (text: string) => void $.ui.toast(`${CARD_TYPE_FAULT}: ${text}`),
    designerCheck: async (call, hints) => {
      const refused = await designerCallCheck(pacingEnv($, null), call, async () => hints)
      return refused === null ? null : { deny: refused.reason }
    },
    // signed in: the session's dashboard server lists the tools of a session with a key (or its list cannot be read, which the call itself would say)
    inFiftyArmsSession: async () => {
      const standing = await serverStanding($, await liveServer($))
      return standing === 'ready' || standing === 'sign-in-due'
    },
    // the plugin's own start: it passes the `agent.spawn` hooks (the worktree check, the pacing claim, the spawn records) like the model's own start, and is checked against no list of types
    start: input => $.agent.spawn(input),
    isBackground: async () => (await $.agent.limits()).isBackgroundEnabled === true,
    wait: run => waitForHook($, run),
    now: () => $.clock.now(),
  }
}

// the engine calls the pacing guard makes, as closures (the engine follows `$` only into a function in this file). `signal`: whether the engine gave the hook up (`hookBudget`), for the words of a refusal it tells.
function pacingEnv($: any, signal: AbortSignal | null) {
  return {
    refusalWords: (parts: readonly WorkflowPart[], agentId: string | undefined) => refusalWords($, parts, agentId, signal),
    now: () => $.clock.now(),
    within: <T,>(ms: number, work: Promise<T>, late: () => T) => withinDeadline($, ms, work, late),
    // the pacing calls go to the server the session has: a dispatched agent's is `platform`, not the plugin's (DASHBOARD_SERVERS)
    call: async (method: string, path: string, body?: object, query?: object) => api($, method, path, { ...(body === undefined ? {} : { body }), ...(query === undefined ? {} : { query }) }, await liveServer($)),
    reading: () => currentUsageBody($),
    signedIn: async () => dashboardAnswered || isSignedIn(await read($, view)),
    signInDue: async () => (await serverStanding($, SERVER)) === 'sign-in-due',
    sleep: (ms: number) => $.clock.sleep(ms),
    toast: (text: string) => $.ui.toast(text),
    // the hourglass is the title's: a change of the slot-refused state redraws it (desktop; a terminal's title follows at each prompt)
    onSlotChange: () => requestTitleSync($),
  }
}

// The reason of a refused sub-agent start, told to the loop that asked for it (`agentId`, undefined for the main conversation): its parts in order, each worded by `workflowWords`, all within one hook deadline. A held context's line
// met on the way ends the reason, so it is never lost. Never rejects: the start is refused whatever the bundle does, so a fault is shown to the person and the reason is the floor lines.
// A session not signed in with an agent (a dispatched orchestrator, which has the server `platform` only) reads no bundle: its reason is the floor lines at once.
async function refusalWords($: any, parts: readonly WorkflowPart[], agentId: string | undefined, signal: AbortSignal | null): Promise<string> {
  try {
    if (!(await signedInWithAgent($))) return parts.map(part => workflowText(part, null)).join('\n\n')
    const budget = await hookBudget($, signal)
    const words: string[] = []
    const notices: string[] = []
    for (const part of parts) {
      const worded = await workflowWords($, part, agentId, budget)
      words.push(worded.words)
      if (worded.outcome.kind === 'held' && worded.outcome.text !== null) notices.push(worded.outcome.text)
    }
    return [...words, ...notices].join('\n\n')
  } catch (err: any) {
    $.ui.toast(`50 Arms' words for a refused sub-agent start could not be read: ${errMessage(err)}`.slice(0, TOAST_ERROR_MAX))
    return parts.map(part => workflowText(part, null)).join('\n\n')
  }
}

// the session's usage reading right now, as the usage report's body, for the spawn claim to carry. A spawn is a model tool call, so the
// harness holds windows from an API response by then; `measuredAt` (the last response the main thread's measure event saw) may not be set yet in a
// session's very first turn, and the reading is then measured now. Null when the reading fails or has no window; never rejects.
async function currentUsageBody($: any): Promise<UsageBody | null> {
  try {
    const now = await $.clock.now()
    const limits = (await $.session.usage()).rateLimits
    return usageBody(limits, now, (await read($, measuredAt)) ?? now, await usageAccount($))
  } catch {
    return null
  }
}

// the reports. A plan session tells the dashboard what it is running (activity rows). Every call goes through the session's own server (`api`) and runs detached, so no event
// waits on it; a report the dashboard does not take is one toast, never swallowed (`report`).
//
// What each needs of the state the module holds (`reportingState`):
// - OPENING something (a sub-agent's row, a shell's row, a liveness post) needs the session known to be signed in (`on`): on a plan or not
//   (a sub-agent is a row of the account's running-agent count, plan or not; the dashboard opens the session's dispatch for it).
// - CLOSING what was opened (a sub-agent's finish, a shell's end) is owed because its start was posted, so it is posted whatever the view
//   says, while it is `unknown` too (a failed refresh empties the view's plan for a moment; a stuck row would be exactly a close
//   that never went out). Only `off` drops it: the key was revoked, and the dashboard refuses every report from it.

// `on`: the view holds the plan the session is on, or the session is signed in on no plan. `off`: a person revoked its key. `unknown`:
// nothing is known (loading, a failed load, a session signed out with its key lapsed).
type ReportingState = 'on' | 'off' | 'unknown'
async function reportingState($: any): Promise<ReportingState> {
  const v = await read($, view)
  if (v.connected !== null) return 'on'
  // a signed-in session on no plan reports its sub-agents too: they are rows of the account's running-agent count, plan or not
  if (isSignedIn(v)) return 'on'
  return v.phase === 'key-revoked' ? 'off' : 'unknown'
}

// A plan state that is `off` takes the reports' memory with it: nothing opened under the plan can be closed from here any more.
async function forgetReports($: any): Promise<void> {
  await update($, reports, () => ({ agents: {}, shells: [], planId: null }))
}

// The plan a new row opens under: the one the view holds, or null when the session is not known to be on one (nothing opens then).
async function openingPlan($: any): Promise<number | null> {
  return (await read($, view)).connected?.id ?? null
}

// What the closes before a leave came to: the memory they took, how many rows they posted, and whether the dashboard took them.
type LeaveCloses = { owed: ReportState; rows: number; posted: boolean }

const activities = (n: number) => `${n} running activit${n === 1 ? 'y' : 'ies'}`

// before the session leaves its plan or moves to another, every close it owes (a running sub-agent's finish, an
// open shell's end) is posted, in one call: after the leave the dashboard takes no report from it, and rows left running would stay stuck.
// Bounded by LEAVE_CLOSE_DEADLINE_MS so a dead dashboard never holds
// the leave; a failure is one toast naming what may stay running, and the leave goes on. The memory is cleared first, so a sub-agent's turn.complete racing the leave
// posts nothing twice. `why` names the leave in the toast. The caller hands the answer to `leaveDidNotHappen` when the leave failed.
async function closeOwedBeforeLeave($: any, why: string): Promise<LeaveCloses> {
  const owed = await read($, reports)
  await forgetReports($)
  const now = await $.clock.now()
  const rows = [...Object.keys(owed.agents).map(id => agentRow(id, null, now, now)), ...owed.shells.map(id => shellRow(id, null, now, now))]
  if (rows.length === 0) return { owed, rows: 0, posted: false }
  const failure = await withinDeadline(
    $,
    LEAVE_CLOSE_DEADLINE_MS,
    api($, 'POST', ACTIVITY_PATH, { body: { activities: rows } }).then(r => (r.ok ? null : errText(r))),
    () => `timeout: no answer within ${LEAVE_CLOSE_DEADLINE_MS / 1000} s`,
  )
  if (failure !== null) $.ui.toast(`50 Arms could not close ${activities(rows.length)} before ${why} (${failure.slice(0, TOAST_ERROR_MAX)}): the dashboard may show them running`)
  return { owed, rows: rows.length, posted: failure === null }
}

// hands the closes a leave took back when the leave did not happen (`left` false); nothing to do when the leave took none (`closes`
// null: a move that left no reported plan) or happened.
async function settleLeave($: any, closes: LeaveCloses | null, left: boolean, why: string): Promise<void> {
  if (closes !== null && !left) await leaveDidNotHappen($, closes, why)
}

// the leave did not happen (refused, or the call failed): the session is still on its plan, so what the closes took comes back.
// Closes the dashboard did not take are owed again: the memory returns, merged with anything opened since (one finish each, later). Closes
// it took cannot be undone: the dashboard keeps a row's FIRST finish (a stored finish is never overwritten), so a reopening post would change nothing; they stay forgotten (nothing is posted twice) and one toast says
// they read as finished while they run. The plan always comes back.
async function leaveDidNotHappen($: any, closes: LeaveCloses, why: string): Promise<void> {
  const { owed } = closes
  const rowsBack = !closes.posted
  await update($, reports, cur => ({
    agents: rowsBack ? { ...owed.agents, ...cur.agents } : cur.agents,
    shells: rowsBack ? [...owed.shells.filter(s => !cur.shells.includes(s)), ...cur.shells] : cur.shells,
    planId: cur.planId ?? owed.planId,
  }))
  if (closes.posted) $.ui.toast(`50 Arms: ${why} did not happen, but its ${activities(closes.rows)} were already reported finished: the dashboard keeps them finished while they run`)
}

// Whether a move to `planId` leaves the plan the open rows belong to.
async function movesOffReportedPlan($: any, planId: number): Promise<boolean> {
  const from = (await read($, reports)).planId
  return from !== null && from !== planId
}

async function report($: any, what: string, method: string, path: string, body: object): Promise<void> {
  const r = await api($, method, path, { body })
  if (!r.ok) $.ui.toast(`50 Arms ${what} report failed: ${errText(r).slice(0, TOAST_ERROR_MAX)}`)
}

// the session's activity (idle, in a turn, compacting) and when it began: 50 Arms decides by it whether the agent has something to do, and the dashboard's Comments drawer shows it. The newest word is owed
// (`turnReport`) until 50 Arms takes it or a newer one replaces it, and no event waits on its sending. `connected`: a connect just landed, so the session has a row whatever the view says.
const TURN_TASK = '50 Arms turn activity report'
// the word on its way, by its start; `askedAgain`: a send of the same word was asked for meanwhile, and a sign-in that landed then must not be lost with the refusal this try gets; `done`: the try ended
let turnSending: { since: number; askedAgain: boolean; done: Promise<void> } | null = null
let turnRetry: { cancel(): void } | null = null

// `onTried` is called once the word's first try has ended, taken or not.
async function reportTurnActivity($: any, activity: TurnActivity, connected = false, onTried: () => void = () => {}): Promise<void> {
  const now = await $.clock.now()
  await update($, turnReport, cur => turnWord(cur, activity, now))
  detach($, TURN_TASK, sendTurnReport($, connected).finally(onTried))
}

// One try. A newer word never waits for an older one still on its way: the server keeps the newest start, whichever lands last.
async function sendTurnReport($: any, connected = false): Promise<void> {
  // both asked inside an `update`: a `read` answers what stood as the hook that began this began, and a load that landed since found no word owed
  const { owed, since } = await update($, turnReport, cur => cur)
  if (owed === null || since === null) return
  const v = await update($, view, cur => cur)
  if (turnSending?.since === since) {
    turnSending.askedAgain = true
    return turnSending.done
  }
  turnRetry?.cancel()
  turnRetry = null
  const retryIn = (ms: number) => void (turnRetry = $.clock.after(ms, () => detach($, TURN_TASK, sendTurnReport($))))
  const holdsWork = v.connected !== null || v.card !== null
  if (!connected && !holdsWork && !isSignedIn(v)) {
    // the first load is still out: looked at again until it lands or fails, with no call made
    if (v.phase === 'loading') return retryIn(REPORT_RETRY_MS)
    // signed out, revoked or refused by the classifier: the load that ends it sends the word. A load that only failed says nothing of the session, so the word is tried all the same
    if (v.phase !== 'load-failed' && v.phase !== 'unreachable') return
  }
  let ended = () => {}
  const sending = { since, askedAgain: false, done: new Promise<void>(resolve => (ended = resolve)) }
  turnSending = sending
  let r: Api
  try {
    r = await withinDeadline($, REPORT_TIMEOUT_MS, api($, 'PUT', TURN_ACTIVITY_PATH, { body: turnActivityBody(owed, since) }), (): Api => ({ ok: false, status: 0, body: { error: `timeout: no answer within ${REPORT_TIMEOUT_MS / 1000} s` } }))
  } finally {
    if (turnSending === sending) turnSending = null
    ended()
  }
  // a signed-in session on no plan and no card may hold no `plan_sessions` row (404): that is no failure, it has nothing to report on
  if (r.ok || (r.status === 404 && !connected && !holdsWork)) {
    await update($, turnReport, cur => turnWordTaken(cur, since))
    return
  }
  if (isSignedOut(r) || outcomeRevokedBy(r) !== null || agentBlockOf(r) !== null) {
    if (sending.askedAgain) await sendTurnReport($)
    return
  }
  // a session that is only starting is no failure to tell: the band's start-up line says it
  const tells = r.unreachable !== true && !isSessionNotBound(errText(r))
  let first = false
  const after = await update($, turnReport, cur => {
    first = tells && cur.since === since && !cur.told
    return turnWordRefused(cur, since, tells)
  })
  // toast: 50 Arms may take a working agent for idle, or an idle one for working, and nothing else on screen says so
  if (first) $.ui.toast(`${TURN_TASK} failed: ${errText(r).slice(0, TOAST_ERROR_MAX)}`)
  // a server older than the plugin refuses every try the same way: the next word asks it again
  if (after.since === since && r.staleMcp !== true) retryIn(reportWaitMs(after.tries))
}

// The main agent's compaction ended (finished, skipped or failed): back to the turn it interrupted, else idle.
async function reportCompactionEnd($: any): Promise<void> {
  await reportTurnActivity($, afterCompaction((await read($, turn)).isRunning))
}

// A plan or card connect landed (a first connect, a move or a reconnect): the dashboard's row has no activity yet, or a stale one, so the session's current
// activity is sent now. The view is not loaded yet at this point (its refresh is detached), so the send does not wait on it.
async function reportActivityOnConnect($: any): Promise<void> {
  await reportTurnActivity($, await activityNow($), true)
}

// A sign-in alone gives the session its row on the dashboard and puts it on the ready list, where a session whose turn is not known to run is asked to take a card. A word sent before the row was there was
// dropped, so the current one is sent now; one the view cannot send yet stays owed until the load that follows the sign-in.
async function reportActivityOnSignIn($: any): Promise<void> {
  await reportTurnActivity($, await activityNow($))
}

async function activityNow($: any): Promise<TurnActivity> {
  if (await mainIsCompacting($)) return 'compacting'
  return (await read($, turn)).isRunning ? 'in_turn' : 'idle'
}

// The one report that names the sub-agents this process has alive (`liveAgents`), owed by a new process until 50 Arms takes it: 50 Arms ends every older sub-agent row of the session the list leaves out,
// which is how the runs a restart lost stop counting as running, and learns from it that a new process took over. It waits for no plan load and no team agent, since 50 Arms takes it without one and a session
// resumed late has none at first. One try at a time, each listing the sub-agents alive at that moment.
const LIVE_AGENTS_TASK = '50 Arms live sub-agents report'
let liveAgentsSending = false
// a send asked for while a try was under way: a sign-in that lands then must not be lost with the refusal the try before it gets
let liveAgentsAskedAgain = false
let liveAgentsRetry: { cancel(): void } | null = null

async function sendLiveAgents($: any): Promise<void> {
  if (liveAgentsSending) {
    liveAgentsAskedAgain = true
    return
  }
  liveAgentsSending = true
  try {
    do {
      liveAgentsAskedAgain = false
      await postLiveAgents($)
    } while (liveAgentsAskedAgain)
  } finally {
    liveAgentsSending = false
  }
}

// One try. A session signed out, or without the agent its server asks for, keeps the report for the load that follows its sign-in, and a server older than the plugin for the module's reload; after any other failure
// the next try is due by itself.
async function postLiveAgents($: any): Promise<void> {
  // both asked inside an `update`: a `read` answers what stood as the hook that began this began
  const owed: LiveAgentsReport = await update($, liveAgentsReport, cur => cur)
  if (owed === null) return
  liveAgentsRetry?.cancel()
  liveAgentsRetry = null
  const body = liveAgentsBody(await update($, runningAgents, cur => cur), owed.processStartedAt)
  const r = await withinDeadline($, LIVE_AGENTS_DEADLINE_MS, api($, 'POST', ACTIVITY_PATH, { body }), (): Api => ({ ok: false, status: 0, body: { error: `timeout: no answer within ${LIVE_AGENTS_DEADLINE_MS / 1000} s` } }))
  if (r.ok) {
    await update($, liveAgentsReport, () => null)
    return
  }
  if (isSignedOut(r) || outcomeRevokedBy(r) !== null || agentBlockOf(r) !== null) return
  const retryIn = (ms: number) => void (liveAgentsRetry = $.clock.after(ms, () => detach($, LIVE_AGENTS_TASK, sendLiveAgents($))))
  // a session that is only starting is no failure: Claude Code has not tied its process to the session, or the plugin's server is not connected (the band's start-up line says that one)
  const notUpYet = r.unreachable === true || isSessionNotBound(errText(r))
  if (notUpYet && (await $.clock.now()) < owed.processStartedAt + STARTUP_DEADLINE_MS) return retryIn(STARTUP_POLL_MS)
  const tries = owed.tries + 1
  const tells = !owed.told && r.unreachable !== true
  await update($, liveAgentsReport, () => ({ ...owed, tries, told: owed.told || tells }))
  // toast: the sub-agents a restart lost still count as running, and nothing else on screen says so
  if (tells) $.ui.toast(`50 Arms live sub-agents report failed (${errText(r).slice(0, TOAST_ERROR_MAX)}): sub-agents a restart lost may still show running until 50 Arms takes it`)
  if (r.staleMcp !== true) retryIn(reportWaitMs(tries))
}

// The shown reports (reports/shown.ts), sent one after another, single-flight, and never awaited by the tool call or delivery that found the record shown.
const SHOWN_TASK = '50 Arms shown report'
let shownSending = false
// a report asked for while a pass was under way: the pass goes round again, so neither it nor a sign-in that lands then is lost
let shownAskedAgain = false
let shownRetry: { cancel(): void } | null = null
// passes in a row that left a report to try again: the wait before the next steps with it
let shownTries = 0

async function reportShown($: any, paths: string[]): Promise<void> {
  if (paths.length === 0) return
  await update($, shownReportsOwed, cur => shownOwed(cur, paths))
  await sendShownReports($)
}

// The owed reports no pass sends yet: each waits for the start of the turn its nudge began to be reported. A reload empties it, so the next start sends them.
const shownAwaitingTurnStart = new Set<string>()
// one whole try of the start report, and the time the session takes to begin the turn of a prompt that entered
const NUDGE_TURN_DEADLINE_MS = REPORT_TIMEOUT_MS + 10_000

// A shown nudge's report. 50 Arms takes a turn that began after it decided the nudge for the nudge's answer, so told of the nudge first it would take an earlier turn for it: the start of the nudge's own turn is
// reported (`startTried`: tried, taken or not) before this. The path is owed from here on, and a start the session never raises holds it back no longer than the deadline.
async function reportShownAfterTurnStart($: any, path: string, startTried: Promise<void>): Promise<void> {
  shownAwaitingTurnStart.add(path)
  try {
    await update($, shownReportsOwed, cur => shownOwed(cur, [path]))
    await withinDeadline($, NUDGE_TURN_DEADLINE_MS, startTried, () => undefined)
  } finally {
    shownAwaitingTurnStart.delete(path)
  }
  await sendShownReports($)
}

async function sendShownReports($: any): Promise<void> {
  if (shownSending) {
    shownAskedAgain = true
    return
  }
  shownSending = true
  shownRetry?.cancel()
  shownRetry = null
  let failed = false
  try {
    do {
      shownAskedAgain = false
      failed = false
      // asked inside an `update`: a `read` answers what stood as the hook that began this began
      for (const path of await update($, shownReportsOwed, cur => cur)) if (!shownAwaitingTurnStart.has(path) && (await postShown($, path))) failed = true
    } while (shownAskedAgain)
  } finally {
    shownSending = false
  }
  shownTries = failed ? shownTries + 1 : 0
  if (failed) shownRetry = $.clock.after(reportWaitMs(shownTries), () => detach($, SHOWN_TASK, sendShownReports($)))
}

// One try; whether another is due by itself. Every answer 50 Arms gives settles the report, whatever its outcome. A session signed out or without its agent keeps it for the load that follows its sign-in, and a server older
// than the plugin for the module's reload. A refusal no retry changes drops it with a toast.
async function postShown($: any, path: string): Promise<boolean> {
  const r = await withinDeadline($, SHOWN_REPORT_DEADLINE_MS, api($, 'POST', path), (): Api => ({ ok: false, status: 0, body: { error: `timeout: no answer within ${SHOWN_REPORT_DEADLINE_MS / 1000} s` } }))
  const settle = () => update($, shownReportsOwed, cur => shownSettled(cur, path))
  if (r.ok) {
    await settle()
    return false
  }
  if (isSignedOut(r) || outcomeRevokedBy(r) !== null || agentBlockOf(r) !== null) return false
  const final = isFinalRefusal(r.status, r.body?.error)
  if (final) await settle()
  // toast: the slot 50 Arms holds for this session stays held, and nothing else on screen says so; one failure in a row of them is told
  if (final || (shownTries === 0 && r.unreachable !== true)) $.ui.toast(`${SHOWN_TASK} failed: ${errText(r)}`.slice(0, FAILURE_TOAST_MAX))
  return !final && r.staleMcp !== true
}

function postActivity($: any, rows: ActivityChange[]): void {
  detach($, '50 Arms activity report', report($, 'activity', 'POST', ACTIVITY_PATH, { activities: rows }))
}

// a sub-agent started: its row opens and it is remembered as running, its liveness clock starting now.
async function reportSubagentStart($: any, e: any): Promise<void> {
  if (typeof e.agent_id !== 'string' || e.agent_id === '') return
  if ((await reportingState($)) !== 'on') return
  const planId = await openingPlan($)
  const id = subagentKey(e.agent_id)
  const now = await $.clock.now()
  await update($, reports, cur => ({ ...cur, agents: { ...cur.agents, [id]: now }, planId: planId ?? cur.planId }))
  postActivity($, [agentRow(id, typeof e.agent_type === 'string' && e.agent_type !== '' ? e.agent_type : null, now, null)])
}

// a sub-agent's run ended (noteRunEnded): the
// finish its posted start is owed goes out, and it is forgotten. An agent this session never reported (an engine fork, a workflow's
// agent, one already finished) reports nothing; a resumed sub-agent is reported again from its resume.
async function reportSubagentEnd($: any, agentId: string): Promise<void> {
  const id = subagentKey(agentId)
  if ((await read($, reports)).agents[id] === undefined) return
  const state = await reportingState($)
  if (state === 'off') return forgetReports($)
  await update($, reports, cur => {
    const { [id]: _ended, ...running } = cur.agents
    return { ...cur, agents: running }
  })
  const now = await $.clock.now()
  postActivity($, [agentRow(id, null, now, now)])
}

// a tool call whose result names a background task (a `run_in_background` shell, or one the person backgrounded) opens that
// shell's row, keyed by its task id (the id the engine's `background_tasks` lists it under), labelled by the call's own
// `description`, redacted (never its command).
async function reportShellStart($: any, e: any, r: any): Promise<void> {
  const taskId = r.deny === undefined ? r.result?.backgroundTaskId : undefined
  if (typeof taskId !== 'string' || taskId === '') return
  // every signed-in session reports its shells, plan or card or neither, the same rule its sub-agent rows follow
  if ((await reportingState($)) !== 'on') return
  const planId = await openingPlan($)
  const now = await $.clock.now()
  await update($, reports, cur => ({ ...cur, shells: [...cur.shells.filter(s => s !== taskId), taskId], planId: planId ?? cur.planId }))
  postActivity($, [shellRow(taskId, labelOf(e.description), now, null)])
}

// a running sub-agent's own tool call re-posts its row with a fresh lastActivityAt, at most once a LIVENESS_MS, so a sub-agent
// working for minutes never reads as silent.
async function reportSubagentAlive($: any, agentId: string): Promise<void> {
  const id = subagentKey(agentId)
  const now = await $.clock.now()
  const state = await read($, reports)
  const lastPost = state.agents[id]
  if (lastPost === undefined || now - lastPost < LIVENESS_MS || (await reportingState($)) !== 'on') return
  await update($, reports, cur => (cur.agents[id] === undefined ? cur : { ...cur, agents: { ...cur.agents, [id]: now } }))
  postActivity($, [agentRow(id, null, now, null)])
}

// a Stop or SubagentStop carries the engine's list of the background work in flight. It finishes the row of every shell this
// session opened that the list no longer shows running (every start the reports open gets its end). A snapshot that is not
// a list is one toast.
async function reportShellEnds($: any, event: 'Stop' | 'SubagentStop', e: any): Promise<void> {
  if (Array.isArray(e.background_tasks)) {
    const ended = endedShells(await read($, readyShells), e.background_tasks)
    if (ended.length > 0) {
      await update($, readyShells, cur => cur.filter(s => !ended.includes(s)))
      await update($, shellStarts, cur => Object.fromEntries(Object.entries(cur).filter(([id]) => !ended.includes(id))))
    }
  }
  const state = await reportingState($)
  if (state === 'off') return forgetReports($)
  const tasks = e.background_tasks
  if (!Array.isArray(tasks)) {
    $.ui.toast(`50 Arms shell-end report failed: the ${event} event carried no background_tasks list`)
    return
  }
  const now = await $.clock.now()
  const ended = endedShells((await read($, reports)).shells, tasks)
  if (ended.length === 0) return
  await update($, reports, cur => ({ ...cur, shells: cur.shells.filter(s => !ended.includes(s)) }))
  postActivity($, ended.map(id => shellRow(id, null, now, now)))
}

// the main session's stop: the shells' ends are reported, and the turn ends. The plugin asks for no more work here: 50 Arms sends every reminder about open cards itself.
// The report runs in every plan state: off, it forgets what the reports owe (reportShellEnds)
async function onReportStop($: any, e: any, next: any) {
  detach($, '50 Arms shell-end report', reportShellEnds($, 'Stop', e))
  return next(e)
}

// ---- an operator session is compacted only after its agent says ready ----------------------------------------------
// The control is a local file the session's dashboard MCP relay writes (hooks/compaction/control.ts has the shape and the reasoning). This block
// starts the compaction when the agent says ready (`$.command.run({ command: 'compact' })` at the main loop's turn end), arms the sub-agents' early proposal,
// and answers every automatic compaction proposal (`classic.PreCompact`) with a refusal while the session is under the handshake. It fails
// OPEN: whatever it cannot establish lets Claude Code's own compaction through (a refusal with no way out ends the session), and says so once.

// The last reason told to the person that the control file is unreadable; the same reason is told once.
let compactionFaultTold: string | null = null
// true from the moment the plugin has decided to run a /clear until it has ended: the ready loop's released clear and a compaction by clear are never in progress together, whichever decided first
// (the decision and this flag are set with no await between them)
let clearInProgress = false
// the model left its plan or card, and the session is at a natural break: the next main turn end clears it when nothing runs. Set by the model's own call that the
// dashboard accepted; spent at that turn end whether or not it cleared (work still running means nothing new happens). A module variable, not $.state: a clear ends it either way.
let clearAtBreak = false
// the person was told once that the engine's release could not be read, so sub-agent compaction waits for the first compaction event
let engineVersionTold = false
// each sub-agent's last model response (its context size and model), noted at `turn.step`: `session.compact` names the proposing sub-agent but not its size, and
// `$.session.usage()` is the main conversation's. A Map keeps insertion order, so the oldest agent goes first once AGENT_SIZES_KEEP are held; a reload starts empty (the
// next response of each agent fills it), and an agent whose size is unknown is refused and told, never guessed (agentVerdict).
const agentSizes = new Map<string, AgentSize>()
// the sub-agent refusals already told to the person (`agent id: reason`), each once
// bounded like agentSizes: past AGENT_FAULT_TOLD_KEEP distinct faults the oldest is forgotten, so a long-lived process holds no more than that
const agentFaultTold = new Set<string>()
// true the first time `fault` is seen (the caller then tells the person), false after
function firstTimeAgentFault(fault: string): boolean {
  // the fault text can embed an id of any length, so the remembered key is cut to a fixed size
  const memory = fault.slice(0, AGENT_FAULT_KEY_MAX)
  if (agentFaultTold.has(memory)) return false
  agentFaultTold.add(memory)
  if (agentFaultTold.size > AGENT_FAULT_TOLD_KEEP) agentFaultTold.delete(agentFaultTold.values().next().value as string)
  return true
}
// the git read of the resume briefing is a local status: it needs no longer than this
const GIT_STATUS_TIMEOUT_MS = 5000
// how often an idle session looks for an agent's ready in the local control file (a file read, no network)
const COMPACTION_IDLE_CHECK_MS = 5000

async function compactionControl($: any): Promise<ControlFile> {
  const home = await homeDir($)
  if (home === null) return { kind: 'bad', reason: 'no home directory' }
  const engineId = String(await $.session.id())
  const { id, fault } = await mcpSessionId($, engineId)
  // a lookup that failed (not one that found no row) cannot say where the control is: told once as an unreadable control is, and Claude Code's own compaction applies
  if (fault !== null) return { kind: 'bad', reason: `the session's id on the dashboard could not be read: ${fault}` }
  const path = sessionFilePath(home, 'compaction', id)
  if (path === null) return { kind: 'bad', reason: `the session id ${JSON.stringify(engineId)} names no file` }
  if (!(await $.fs.exists(path))) return { kind: 'absent' }
  return parseControlFile(await $.fs.read(path), id)
}

// The size of the context now and the session's real window; each null when the engine cannot say yet (before the first response).
async function contextReading($: any): Promise<{ tokens: number | null; window: number | null }> {
  const context = (await $.session.usage())?.context
  const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  return { tokens: count(context?.tokens), window: count(context?.window) }
}

// The store keeps one record per spent release under USED_RELEASE_PREFIX: the oldest past USED_RELEASE_KEEP go.
async function pruneReleaseRecords($: any): Promise<void> {
  const entries: { key: string; at: number }[] = []
  for (const key of await storeOp($, { op: 'keys' })) {
    if (!key.startsWith(USED_RELEASE_PREFIX)) continue
    const rec: any = await storeOp($, { op: 'get', key })
    entries.push({ key, at: typeof rec?.at === 'number' ? rec.at : 0 })
  }
  for (const key of staleReleaseKeys(entries)) await storeOp($, { op: 'delete', key })
}

// The desktop's own id for this session (`CLAUDE_CODE_HOST_SESSION_ID`, the one the sidebar names it by): every process of one desktop session sees it, a clear that ends the process keeps it, and no other session has it. A terminal
// host does not set it (null): a terminal's clear keeps its process, so nothing needs to outlive it.
async function hostSessionId($: any): Promise<string | null> {
  const id = await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
  return typeof id === 'string' && id !== '' ? id : null
}

// The store keeps one record per session under `prefix` (a compaction's spent release, the ready loop's spent clear, or its judged mark) of every session ever held: the oldest sessions' past USED_RELEASE_KEEP go, the way pruneCursors does for the relay cursors.
async function pruneSessionRecords($: any, prefix: string): Promise<void> {
  const entries: { key: string; at: number }[] = []
  for (const key of await storeOp($, { op: 'keys' })) {
    if (!key.startsWith(prefix)) continue
    const rec: any = await storeOp($, { op: 'get', key })
    entries.push({ key, at: typeof rec?.at === 'number' ? rec.at : 0 })
  }
  for (const key of staleSessionKeys(entries, prefix)) await storeOp($, { op: 'delete', key })
}

// the release kept from the ready call's answer that expired is dropped (a spent one is dropped where it is spent)
async function dropExpiredHeldRelease($: any): Promise<void> {
  const now = await $.clock.now()
  await update($, heldRelease, cur => (cur !== null && cur.untilMs <= now ? null : cur))
}

// one read of the control file per main-loop moment (a turn's start, its end, the idle check) serves everything the plugin does with it: telling the person the
// file is unreadable, arming the sub-agents, and starting the compaction an agent asked for. Never throws: a failure is one line to the person.
async function syncCompaction($: any, { start }: { start: boolean }): Promise<void> {
  try {
    const file = await compactionControl($)
    if (file.kind === 'bad') {
      // the control's session id comes from the dashboard, which is not up yet at the start: a fault met before the start-up settled is told, if it holds, by the next read
      const { reason, fix } = file
      const fault = fix === undefined ? reason : `${reason}; ${fixFor(await isUpdating($), fix)}`
      if (compactionFaultTold !== fault && (await startupOf($).settled())) {
        $.ui.toast(`Compaction control unreadable (${fix === undefined ? reason : `${reason}; ${await fixNow($, fix)}`}): Claude Code's own automatic compaction applies until it is fixed.`)
        compactionFaultTold = fault
      }
    } else compactionFaultTold = null
    await dropExpiredHeldRelease($)
    syncCompactionTicker($, underHandshake(file) || (await read($, heldRelease)) !== null || owesNotice(await read($, sessionUpdate), await read($, outdatedStop)))
    await armSubAgents($, file)
    await noteUpdateReady($)
    if (start) await startReadyCompaction($, file)
  } catch (err: any) {
    $.ui.toast(`Compaction handshake could not run: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
}

// the idle check runs only while the session is under the handshake (its control file carries a control) or holds a release from its ready call's answer: a ready can only come to such a session. A session
// with no handshake and no release pays nothing; the check stops the moment the control goes (the switch off, the file pruned or unreadable) and no release is held. A ready lands after the sync that read the
// file, so the check cannot wait for a release to appear in it.
// A release the answer to the agent's ready call carried also starts the check, since a session with no handshake, or whose event stream stopped, has no control file carrying it. So does a notice
// the agent is owed for a stopped stream (owesNotice): its text could not be read, or the pause after a compaction has still to pass.
function syncCompactionTicker($: any, wanted: boolean): void {
  if (wanted && compactionTicker === null) compactionTicker = $.clock.every(COMPACTION_IDLE_CHECK_MS, () => idleCompactionCheck($))
  else if (!wanted && compactionTicker !== null) {
    compactionTicker.cancel()
    compactionTicker = null
  }
}

// a sub-agent has no command form that starts its compaction (`$.command.run` compacts the main session only), so the only compaction it can have is Claude Code's own
// automatic proposal. The plugin makes that proposal come early, from the floor: CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, a process-wide variable (the main loop proposes early too; the gate
// holds its proposals, onSessionCompact). It is armed while the session is under the handshake, re-armed when the floor moves, and taken back when the handshake ends or the file
// cannot be read: an armed percent with nothing holding the proposals would compact every agent at the floor. A variable set at runtime DOES reach a sub-agent that is already
// running (verified live, Claude Code 2.1.299: a running sub-agent proposed three times within 12 s of the set).
// It is armed only once this host is known to run `session.compact` (`hostRunsSessionCompact`: an event seen, or an engine release from the floor): the per-agent gate lives there, and on a host without it the classic gate alone
// would hold every agent's early proposal, which can end an agent's work.
// whether this host runs `session.compact`, known at the first sync without waiting for a compaction: the event was seen (`sessionCompactSeen`), or the engine's release is one that
// serves it per agent (SESSION_COMPACT_FLOOR; the runtime has no capability flag). A version reading that throws or names no release is a host that is not known to run it: nothing arms.
async function engineCompactState($: any): Promise<'runs' | 'older' | 'unreadable'> {
  const known = await read($, engineCompact)
  if (known !== 'unread') return known
  let state: 'runs' | 'older' | 'unreadable'
  try {
    const base = (await $.session.version()).base
    state = base === undefined ? 'unreadable' : runsSessionCompact(base) ? 'runs' : 'older'
  } catch {
    state = 'unreadable'
  }
  await update($, engineCompact, () => state)
  return state
}

// ONE answer for both decisions that hang on it: whether the sub-agents' percent is armed (armSubAgents) and whether the classic PreCompact gate steps aside for an automatic proposal
// (onPreCompact). Arming without stepping aside would hold, at the classic gate, every early proposal that never reaches `session.compact`, for good.
async function hostRunsSessionCompact($: any): Promise<boolean> {
  return (await read($, sessionCompactSeen)) || (await engineCompactState($)) === 'runs'
}

async function armSubAgents($: any, file: ControlFile): Promise<void> {
  const asked = armedPercentOf(file)
  const wanted = (await hostRunsSessionCompact($)) ? asked : null
  // an engine release that cannot be read is not armed, and the person is told once (the compaction handshake's sub-agent half is off until a compaction event shows the host runs it)
  if (!engineVersionTold && asked !== null && !(await read($, sessionCompactSeen)) && (await engineCompactState($)) === 'unreadable') {
    engineVersionTold = true
    $.ui.toast(ENGINE_VERSION_NOTICE)
  }
  if (wanted === (await read($, armedPercent))) return
  if (wanted === null) await $.env.set('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE')
  else await $.env.set('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE', String(wanted))
  await update($, armedPercent, () => wanted)
}

// whether the main agent's compaction is running: its entry stands from the moment core starts it until the session restarts from it (or it is skipped, fails, or outlives its TTL)
async function mainIsCompacting($: any): Promise<boolean> {
  return liveCompacting(await read($, compacting), await $.clock.now()).main !== null
}

// The release waiting to be acted on, by the shared core's rule: the control file's, else the one the agent's ready call answered (heldRelease). The record of a spent release is in $.store.
async function currentRelease($: any, file: ControlFile): Promise<ReadyRelease | null> {
  const held = await read($, heldRelease)
  const hostId = await hostSessionId($)
  const control = controlOf(file)
  const spent = new Set<string>()
  for (const id of candidateReleaseIds(control, held)) {
    const spentId = spentReleaseId(await storeOp($, { op: 'get', key: usedReleaseKey(hostId, id) }))
    if (spentId !== null) spent.add(spentId)
  }
  return waitingRelease(control, held, spent, await $.clock.now())
}

// The file's unexpired release, if the plugin has not spent it: spent now (kept in $.store, so one release is acted on once however many turns follow) and returned. `how` is the compaction or
// clear the caller starts with it, owed from the claim on until it starts; null when a compaction already under way answers the release, so it starts nothing.
async function spendReadyRelease($: any, file: ControlFile, how: 'compact' | 'clear' | null): Promise<string | null> {
  // the record names the release and the desktop session (never the engine id, which a clear moves): a clear that ends the process leaves a new process with a new engine id and an empty $.state, whose relay names its file
  // by its own id, while the dashboard keeps sending the same release until it expires. The desktop session's host id is the same in every process of the session, so the release stays spent for it.
  const ready = await currentRelease($, file)
  if (ready === null) return null
  const releaseId = ready.releaseId
  // the store record outlives this process (claimedRelease below does not): a new process must not start the same release again
  // the claim, one compare-and-set before any further await: of every caller that read the release as waiting, exactly one gets it
  let won = false
  await update($, claimedRelease, cur => {
    won = cur?.releaseId !== releaseId
    return won ? { releaseId, how: how ?? 'compact', started: how === null } : cur
  })
  if (!won) return null
  await recordSpent($, releaseId)
  return releaseId
}

// The claimed release as spent, in the record that outlives this process.
async function recordSpent($: any, releaseId: string): Promise<void> {
  const at = await $.clock.now()
  await storeOp($, { op: 'set', key: usedReleaseKey(await hostSessionId($), releaseId), value: { releaseId, at } })
  // a release kept from the ready call's answer is spent: a stream frame of the same id arriving later finds the record
  await update($, heldRelease, cur => (cur !== null && cur.releaseId === releaseId ? null : cur))
  detach($, 'Cleaning up old spent compaction releases', pruneReleaseRecords($))
}

// The compaction or clear of the claimed release starts now: a reload from here on finds nothing owed.
async function noteActStarted($: any): Promise<void> {
  await update($, claimedRelease, cur => (cur === null || cur.started ? cur : { ...cur, started: true }))
}

// After a reload of the module: the compaction or clear of a release the earlier instance claimed and had not started runs now, with the update before it, as if the reload had not come. An
// instance that still works on its claim holds `clearInProgress`, so a session start inside it (a /clear) starts nothing.
async function resumeClaimedAct($: any): Promise<void> {
  const claim: ClaimedRelease | null = await update($, claimedRelease, cur => cur)
  if (claim === null || claim.started || clearInProgress) return
  clearInProgress = true
  let goesOn = false
  try {
    await recordSpent($, claim.releaseId)
    // a compaction that runs already does what the ready asked for
    if (await mainIsCompacting($)) return await noteActStarted($)
    const how = claim.how === 'clear' && (await sessionIsIdleForClear($)) ? 'clear' : 'compact'
    goesOn = true
    startClaimedAct($, claim.releaseId, how)
  } finally {
    if (!goesOn) clearInProgress = false
  }
}

// the agent said ready, so the compaction runs: when no main-loop turn is running (its turn end, or the idle check below) the plugin queues Claude Code's own
// /compact, which the host runs once the session is idle. Never from inside a turn or a command hook. The file's unexpired release is the ready.
// The compaction reaches PreCompact and `session.compact` as trigger `manual`. The command takes no arguments: the control carries no instructions.
// A failure is one line to the person, and the dashboard re-asks once the release has expired.
// A control `mode` of `clear` is the main agent's own choice (it said `clear: true` on its ready, only when it knew nothing runs): the compaction is a clear instead, the conversation resets, the handoff lives on the cards,
// and the new conversation is briefed to resume from them (onClassicSessionStart).
// A /compact can run beside a sub-agent (it carries on through one); a /clear would end its work. So a `clear` ready that finds a sub-agent or a background command running compacts instead, and never waits:
// the agent's choice was a clear only for a session with nothing running, and a busy one must still shrink on time.
// Nothing starts while a /clear is in progress (the ready loop's, or an earlier compaction's): its release stays in the file for the next check. A release that arrives while
// the main agent compacts, also while that compaction is held for the update, is spent whatever the flag says.
async function startReadyCompaction($: any, file: ControlFile): Promise<void> {
  // the main agent's compaction is already running, so it has already done what this ready asked for: the release is spent without a second /compact or a /clear, as a person's own /compact
  // spends a waiting ready. A later release acts as usual
  if (await mainIsCompacting($)) {
    await spendReadyRelease($, file, null)
    return
  }
  if (clearInProgress) return
  const how = (await currentRelease($, file))?.mode === 'clear' && (await sessionIsIdleForClear($)) ? 'clear' : 'compact'
  // the guard is taken before the release is spent, on both branches: the spend awaits, the update before the compaction or clear takes minutes, and a ready-loop clear or a second released
  // compaction deciding meanwhile must find it held (item 101903). It is held until the compaction or clear has come back.
  if (clearInProgress) return
  clearInProgress = true
  let spent: string | null = null
  try {
    spent = await spendReadyRelease($, file, how)
  } finally {
    if (spent === null) clearInProgress = false
  }
  if (spent !== null) startClaimedAct($, spent, how)
}

// Starts the compaction or clear of the claimed release, the update before it. The caller holds `clearInProgress`.
function startClaimedAct($: any, releaseId: string, how: 'compact' | 'clear'): void {
  // the guard is given back by the act once its compaction has been started (and has come back) or its clear has ended, not after the update's judgement of it (a compaction queued behind a
  // person's turn would otherwise hold the ready list's clear for minutes); an act that throws before that gives it back here
  if (how === 'compact') {
    detach($, 'Compaction', withGuardUntilTaken(taken => actWithUpdate($, 'compact', async () => {
      try {
        // one step, the mark first: a reload finds the compaction either owed or started
        await Promise.all([noteActStarted($), runOwnCompact($)])
      } finally {
        clearInProgress = false
        taken()
      }
      return 'compact'
    })))
    return
  }
  detach($, 'Compaction clear', withGuardUntilTaken(taken => actWithUpdate($, 'clear', async hasRun => {
    await noteActStarted($)
    // whether nothing runs is judged again when the session has an update run (time may have passed): a turn can have begun, and a clear would end its work, so the agent's choice becomes a compaction, as when it was made
    if (!hasRun || (await sessionIsIdleForClear($))) {
      const holds = await heldTargets($)
      // the guard is given back here once the clear has ended (clearForCompaction neither takes nor frees it)
      taken()
      try {
        await clearForCompaction($, releaseId, holds)
      } finally {
        clearInProgress = false
      }
      return 'clear'
    }
    try {
      await runOwnCompact($)
    } finally {
      clearInProgress = false
      taken()
    }
    return 'compact'
  })))
}

// the guard of startReadyCompaction: `work` calls `taken()` once the act gives the guard back itself; a work that ends or throws before that gives it back here
async function withGuardUntilTaken(work: (taken: () => void) => Promise<void>): Promise<void> {
  let taken = false
  try {
    await work(() => void (taken = true))
  } finally {
    if (!taken) clearInProgress = false
  }
}

// the turn ended after the model left its plan or card: clear the session when nothing runs (no sub-agent, no background command), as the ready loop's own clear needs. The break is spent here
// whatever happens. Left to others: a ready-list session (its loop owns the clear), a compaction already running, and a /clear in progress. A failed /clear is one line to the person.
async function clearAtNaturalBreak($: any): Promise<void> {
  if (!clearAtBreak) return
  clearAtBreak = false
  // each gate's value, read once, is recorded with the outcome
  const gates = {
    inProgress: clearInProgress,
    readyLoop: (await read($, readyLoop)) !== null,
    compacting: await mainIsCompacting($),
    turnRunning: (await read($, turn)).isRunning,
    agents: (await read($, runningAgents)).length,
    shells: (await read($, readyShells)).length,
  }
  if (gates.inProgress || gates.readyLoop || gates.compacting || gates.turnRunning || gates.agents > 0 || gates.shells > 0 || clearInProgress) {
    await noteBreak($, 'skipped', gates)
    return
  }
  clearInProgress = true
  // the leave's own refresh may still be loading: what the session holds is read after it, never from a view that still shows what it left
  let holds: string[]
  try {
    await refresh($, true)
    holds = await heldTargets($)
  } catch (err) {
    clearInProgress = false
    throw err
  }
  // written before the clear: a clear that ends the process leaves no later chance to write
  await noteBreak($, 'clear-attempted', { ...gates, holds })
  detach($, 'Natural-break clear', clearCommandOnce($, holds))
}

// what the session holds now, as the targets `session_connect` names: its plan, and its card
async function heldTargets($: any): Promise<string[]> {
  const v = await read($, view)
  return [...(v.connected === null ? [] : [planTarget(v.connected.id)]), ...(v.card === null ? [] : [v.card.id])]
}

// A session that holds nothing (the leave was of the only thing it held) has nothing to brief or reconnect: it gets the plain /clear. One that still holds a plan or card gets the compaction by
// clear's own path: the cleared resume briefing, and a reconnect to what it held when the clear left it unconnected.
async function clearCommandOnce($: any, holds: string[]): Promise<void> {
  try {
    if (holds.length === 0) {
      const { failure } = await clearCommand($)
      if (failure !== null) throw new Error(failure)
    } else await clearForCompaction($, 'natural-break', holds)
    await noteBreak($, 'clear-done', {})
  } catch (err: any) {
    await noteBreak($, 'clear-failed', { error: errMessage(err).slice(0, 300) })
    throw err
  } finally {
    clearInProgress = false
  }
}

// What a natural-break decision leaves for an agent to read afterwards (the plugin has no log): the newest NATURAL_BREAK_KEEP entries, one `$.store` key, so the file is
// ~/.claude/plugins/store/<plugin>-<hash>.json, the one `$.store` writes (`50arms_inline-*.json` for the preview folder, `50arms_50arms-*.json` for the cache copy). It never throws:
// a diagnostic that failed must not turn a clear into a failure.
const NATURAL_BREAK_KEY = 'naturalBreakLog'
const NATURAL_BREAK_KEEP = 60
async function noteBreak($: any, stage: string, facts: Record<string, unknown>): Promise<void> {
  try {
    const at = new Date(await $.clock.now()).toISOString()
    const prior = await storeOp($, { op: 'get', key: NATURAL_BREAK_KEY })
    const entries = Array.isArray(prior) ? prior : []
    const entry = { at, stage, session: await hostSessionId($), engineSession: await $.session.id(), ...facts }
    await storeOp($, { op: 'set', key: NATURAL_BREAK_KEY, value: [...entries, entry].slice(-NATURAL_BREAK_KEEP) })
  } catch (err: any) {
    $.ui.toast(`50 Arms: the natural-break record could not be written: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
}

// how the host handed a call's answer to the hook: the fields answerOf reads, with a head of the text
function outcomeFacts(ran: any, outcome: { ok: boolean; status: number }): Record<string, unknown> {
  return { ok: outcome.ok, status: outcome.status, isError: ran?.isError === true, denied: ran?.deny !== undefined, hasText: typeof ran?.text === 'string', textHead: typeof ran?.text === 'string' ? ran.text.slice(0, 160) : null }
}

const sessionIsIdleForClear = async ($: any): Promise<boolean> => (await readyIsIdle($)) && (await read($, readyShells)).length === 0

// the plugin's own clear for a compaction. It runs under `clearInProgress`, which its caller took (startReadyCompaction, clearCommandOnce) and frees in the caller's own finally once this has ended;
// nothing here takes or frees it. The start of the conversation it opens must resume, so a mark is made first: in $.state
// (the clear's own start, in this process) and in $.store (a clear that ends the process: the new process's first start takes it, takeCompactionClearMark). A failure is one line to the person (detach), and the
// dashboard re-asks once the release has expired.
async function clearForCompaction($: any, releaseId: string, holds: string[]): Promise<void> {
  let host: string | null = null
  try {
    host = await hostSessionId($)
    const now = await $.clock.now()
    await update($, compactionClear, () => holds)
    if (host !== null) await storeOp($, { op: 'set', key: compactionClearMarkKey(host), value: { releaseId, at: now, until: now + CLEAR_MARK_TTL_MS, holds } })
    const { failure } = await clearCommand($)
    if (failure !== null) throw new Error(failure)
  } finally {
    // a clear that did not happen raised no start to take the marks; one that did has them taken already
    await update($, compactionClear, () => null)
    if (host !== null) await storeOp($, { op: 'delete', key: compactionClearMarkKey(host) })
  }
}

// The marks of a compaction clear for the start `e` of a conversation: the one in $.state (a /clear start in the process that ran the clear) and this desktop session's own in $.store (the clear's own start, or the first start of
// a new process, any source: the clear ended the process that made the mark). Only this session's own key is read, taken and deleted (an expired one is dropped without a resume), so another session's mark is never touched
// and one mark resumes one start. A host with no host id has no store mark.
async function takeCompactionClearMark($: any, e: any, firstOfProcess: boolean): Promise<{ holds: string[] } | null> {
  const own = e.source === 'clear' ? await read($, compactionClear) : null
  if (own !== null) await update($, compactionClear, () => null)
  if (own === null && !firstOfProcess) return null
  const ours = own === null ? null : { holds: own }
  const host = await hostSessionId($)
  if (host === null) return ours
  const key = compactionClearMarkKey(host)
  const mark = clearMarkOf(await storeOp($, { op: 'get', key }))
  if (mark === null) return ours
  await storeOp($, { op: 'delete', key })
  return ours ?? (mark.until > (await $.clock.now()) ? { holds: mark.holds } : null)
}

// The agent's ready is written to the control file by the relay, after its tool call returned, so it can land after the turn that made it already ended (an idle
// session: no turn.complete follows). The plugin cannot watch the file: its `$.fs` is read, write, list, stat, exists and ancestors only (the hook catalog of Claude Code
// 2.1.299 has no watch), so a local file read every COMPACTION_IDLE_CHECK_MS starts it, only while no main turn is running.
// a sub-agent's request is delivered while the main turn runs too (the sub-agents work inside it), so the check runs always and only the START waits for no turn.
async function idleCompactionCheck($: any): Promise<void> {
  await syncCompaction($, { start: !(await read($, turn)).isRunning })
}

// A compaction answers a waiting ready: the plugin must not run a second one at the turn's end (the plugin's own start has spent it already)
async function spendAnsweredReady($: any): Promise<void> {
  try {
    await spendReadyRelease($, await compactionControl($), null)
  } catch (err: any) {
    $.ui.toast(`Compaction handshake could not note the compaction: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
  }
}

// The verdict for one proposal. A person's own /compact passes whatever the file says (it reads the file only to spend a waiting ready, above). Every read that a decision needs happens only for an automatic proposal;
// whatever throws lets the compaction through (fail open, hooks/compaction/control.ts).
async function compactionVerdict($: any, e: any): Promise<Verdict> {
  if (e.trigger === 'manual') {
    await spendAnsweredReady($)
    return { pass: true, why: 'manual' }
  }
  try {
    // a `precompute` is judged like an automatic proposal (and, installing nothing, announces nothing)
    const judged = e.trigger === 'auto' || e.trigger === 'precompute'
    const reading = judged ? await contextReading($) : { tokens: null, window: null }
    const v = verdict({
      trigger: e.trigger,
      tokens: reading.tokens,
      window: reading.window,
      file: judged ? await compactionControl($) : { kind: 'absent' },
    })
    if (v.pass && v.why === 'valve' && e.trigger === 'auto') $.ui.toast('Compacting now: the context reached the size where holding it would end the session.')
    return v
  } catch (err: any) {
    const told = `Compaction gate could not decide, so Claude Code's own automatic compaction applies: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`
    if (compactionFaultTold !== told) $.ui.toast(told)
    compactionFaultTold = told
    return { pass: true, why: 'unreadable' }
  }
}

async function onPreCompact($: any, e: any, next: any) {
  // on a host that runs `session.compact` every automatic proposal that goes through it was judged there, per agent, before core ran this classic hook, which cannot tell the
  // agents apart (in 2.1.299 its input never names one): it is not judged a second time. Two proposals skip `session.compact` and reach only the classic hooks, and this passes
  // both: the in-process runner's, and an isolated sub-agent's (the built-in comment-thread-analyst, `delegatedObservation`). The main agent's compaction does not skip it,
  // on a model under 1M either (seen on 2.1.358). Holding either of the two by the MAIN agent's size would never release it (its own
  // context is not the main conversation's) and would end that agent's work at its window. Their contexts are short-lived and bounded, and the main agent's compaction stays held.
  if (e.trigger === 'auto' && (await hostRunsSessionCompact($))) return next(e)
  const v = await compactionVerdict($, e)
  let r: any
  try {
    r = await next(e)
  } catch (err) {
    if (v.pass) throw err
    return { block: v.reason }
  }
  return v.pass ? r : { ...r, block: v.reason }
}

// ---- each sub-agent is gated, and recommended, on its own --------------------------------------------------------------------------------------------

// Every model request, as it starts and as it is answered (`turn.step`, streaming). The main conversation's notes only what it runs on, as it starts; its response streams through untouched.
async function* noteStep($: any, e: any, next: any): any {
  if (e.agentId !== undefined) return yield* noteAgentStep($, e, next)
  mainRunsOn = runsOnOf(e)
  return yield* next(e)
}

// Every model request of a sub-agent notes its context: `turn.step` hands back the response with the usage the API reported and the model that answered. `noteStep` keeps the main loop out (its size is `$.session.usage()`).
// The request carries every message that waited for the sub-agent as it starts, so the message is taken here, before the request goes on: a tool call's end is too early to say so, since a message sent after it and before the request is carried too.
// The rest of the bookkeeping is plain arithmetic over a typed usage and a Map; the one thing that can throw is `subagentKey` on an id Claude Code never produces, which is caught, told once and ends the note without failing the request. It returns nothing, which the typed contract of a streaming hook defines as "its last next(e)'s result
// stands": the response the model gave passes on untouched (a test asserts the result a caller reads).
async function* noteAgentStep($: any, e: any, next: any): any {
  try {
    await updateSpawned($, e.agentId, messageTaken)
    await update($, ownStartReports, cur => inTurnTold(cur, e.agentId))
  } catch (err: any) {
    const told = `The message sub-agent ${JSON.stringify(e.agentId)} took could not be noted: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`
    if (firstTimeAgentFault(told)) $.ui.toast(told)
  }
  const response = yield* next(e)
  const size = response?.usage === null || response?.usage === undefined ? null : sizeOfUsage(response.usage)
  if (size !== null) {
    // sizes are kept under the canonical key the verdict and the handshake's `agents` map use; the event carries Claude Code's bare id
    // this is an observer on a model request, so an id of the wrong form is told once and leaves the request alone (the agent then has no known size, which agentVerdict refuses and tells)
    let key: string
    try {
      key = subagentKey(e.agentId)
    } catch (err: any) {
      const told = `Compaction could not note the context of sub-agent ${JSON.stringify(e.agentId)}: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`
      if (firstTimeAgentFault(told)) $.ui.toast(told)
      return
    }
    agentSizes.delete(key)
    agentSizes.set(key, size)
    if (agentSizes.size > AGENT_SIZES_KEEP) agentSizes.delete(agentSizes.keys().next().value as string)
  }
}

// Every `session.compact` event, whatever the trigger: this host runs it (`sessionCompactSeen`, one of the two inputs to `hostRunsSessionCompact`, with the engine release from 2.1.299), which arms
// the sub-agents' percent and hands the judging of automatic proposals to the per-agent gate below. Observes only.
async function onSessionCompactSeen($: any, e: any, next: any) {
  if (!(await read($, sessionCompactSeen))) await update($, sessionCompactSeen, () => true)
  // a person's own /compact (or the plugin's) is the main agent's, and replaces the note of a sub-agent proposal that never delivered a start
  if (e.trigger !== 'manual') return next(e)
  return compactMain($, e, next)
}

// runs core's compaction and settles the agent's entry by what came back: a result that is not a skip is a compaction that finished, a skip or a throw is one that did not happen
// (the throw goes on).
async function settledCompaction($: any, agentId: string | null, next: any, e: any) {
  // only the main agent's compaction is the session's activity; a sub-agent compacts beside the main loop
  const mainAgent = agentId === null
  if (mainAgent) await reportTurnActivity($, 'compacting')
  let r: any
  try {
    r = await next(e)
  } catch (err) {
    await settleCompacting($, agentId, false)
    // what the main agent's compaction came back with, which the update's step `compact` judges
    if (mainAgent) await noteStepCompaction($, { ok: false, reason: errMessage(err) })
    if (mainAgent) await reportCompactionEnd($)
    throw err
  }
  await settleCompacting($, agentId, r?.skip === undefined)
  if (mainAgent) await noteStepCompaction($, r?.skip === undefined ? { ok: true, reason: null } : { ok: false, reason: `the compaction was skipped: ${String(r.skip).slice(0, 200)}` })
  if (mainAgent) await reportCompactionEnd($)
  return r
}

// Claude Code's own automatic proposal (`session.compact`, trigger `auto`, and a `precompute`, the same compaction computed ahead of time) for the main agent or, with an `agentId`,
// for a sub-agent. A person's /compact (and the plugin's own start) is not matched here: the classic gate still sees it and spends a waiting ready. The main agent's verdict is the
// one the classic gate has always given (compactionVerdict); a sub-agent's is its own (agentCompactionVerdict). A `precompute` is judged the same way but SPENDS no release (it
// installs nothing; the compaction that follows is an `auto` proposal judged then) and announces nothing. A proposal that passes goes on to core, whose classic PreCompact hook
// leaves it alone (onPreCompact); one that does not is a skip, so core runs nothing.
async function onSessionCompact($: any, e: any, next: any) {
  const v = e.agentId === undefined ? await compactionVerdict($, e) : await agentCompactionVerdict($, e)
  if (!v.pass) return { skip: v.reason }
  // the proposal passed, so this agent compacts next (a precompute installs nothing and names nobody)
  if (e.trigger !== 'auto') return next(e)
  if (e.agentId === undefined) return compactMain($, e, next)
  await noteCompacting($, e.agentId)
  return settledCompaction($, e.agentId, next, e)
}

async function agentCompactionVerdict($: any, e: any): Promise<AgentVerdict> {
  // the event's `agentId` is Claude Code's bare id; the control's `agents` map is keyed `agent-<id>`, so it is converted once here and the verdict sees only the key
  const spends = e.trigger === 'auto'
  let agentId: string = e.agentId
  try {
    agentId = subagentKey(e.agentId)
    const v = agentVerdict({ agentId, file: await compactionControl($), size: agentSizes.get(agentId) ?? null })
    if (v.pass && v.why === 'valve' && spends) $.ui.toast(`Compacting sub-agent ${agentId} now: its context reached the size where holding it would end its work.`)
    else if (!v.pass && v.told && firstTimeAgentFault(`${agentId}: ${v.reason}`)) $.ui.toast(v.reason)
    return v
  } catch (err: any) {
    const told = `Compaction gate could not decide for sub-agent ${agentId}, so Claude Code's own automatic compaction applies: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`
    if (compactionFaultTold !== told) $.ui.toast(told)
    compactionFaultTold = told
    return { pass: true, why: 'unreadable' }
  }
}

// The briefing's sources, each read on its own: one that cannot be read says so in the briefing and does not take the others with it.
// ---- the policy bundle: every text an agent is told at a hook moment comes from it ---------------------------------------------------------
// 50 Arms renders one bundle per session (`GET /api/behavior-events/bundle`); the plugin caches it, decides each event from it locally (hooks/bundle/bundle.ts), fills the slots it owns,
// reports what it delivered, and keeps only the floor (hooks/bundle/floor.ts). An agent context (the main conversation, or a sub-agent by its id) with no current bundle is held.

const BUNDLE_WAIT_MS = 4_000

// One hook call has ONE deadline (`deadlineAt`, CONTEXT_DEADLINE_MS from its start) for everything it waits on: the bundle fetch and a session start's own reads both end by it, so a hung dashboard never holds a hook past it.
// A hook waits for the bundle fetch at most once, however many events it tells: the first call that finds no current bundle waits for the fetch in flight, and a later call of the same hook is answered
// from what that wait found (`waited.outcome`: null when it timed out), never refused at once with a timeout that may be false. A hook starts its own budget; no hook shares one with another.
// It is also who tells (`Teller`): the conversation the hook began in, and whether the engine gave its dispatch up (`signal`, the hook's `next.signal`; null for work of the plugin's own). `tries`: what it took to tell (`takeTry`).
type Budget = Teller & { deadlineAt: number; waited: { outcome: FetchOutcome | null } | null; tries: Set<string> }
const hookBudget = async ($: any, signal: AbortSignal | null): Promise<Budget> => {
  const { conversation } = await settleMoments($)
  return { deadlineAt: (await $.clock.now()) + CONTEXT_DEADLINE_MS, waited: null, conversation, isStopped: () => signal?.aborted === true, tries: new Set() }
}
const RETRY_GAP_MS = 5_000
const BUNDLE_CACHE_PREFIX = 'bundle-cache:'
const bundleCacheKey = (sessionId: string): string => `${BUNDLE_CACHE_PREFIX}${sessionId}`
const MAIN_KEY = mainContext
const agentKeyOf = (agentId: unknown): string => (typeof agentId === 'string' && agentId !== '' ? agentId : MAIN_KEY)

// the plugin's own version, read once from its manifest: the bundle read names it (a call below the bundle's floor is refused 426) and the floor and the reports carry it
let ownVersion: string | null = null
async function pluginVersion($: any): Promise<string> {
  if (ownVersion !== null) return ownVersion
  const text = await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)
  const version = typeof text === 'string' ? JSON.parse(text).version : undefined
  if (typeof version !== 'string') throw new Error('the plugin manifest names no version')
  ownVersion = version
  return version
}

// the session's bundle file, which the relay writes beside its other per-session files: it names the bundle's current version. A read that throws is a failure the caller tells, never "no file".
async function readBundleFile($: any): Promise<BundleFile> {
  try {
    const home = await homeDir($)
    if (home === null) return { kind: 'unreadable', reason: 'no home directory' }
    const { id, fault } = await mcpSessionId($, String(await $.session.id()))
    if (fault !== null) return { kind: 'unreadable', reason: `the session's id on the dashboard could not be read: ${fault}` }
    const path = sessionFilePath(home, 'behavior-bundle', id)
    if (path === null) return { kind: 'unreadable', reason: `the session id ${JSON.stringify(id)} names no file` }
    if (!(await $.fs.exists(path))) return { kind: 'absent' }
    return bundleFileOf(await $.fs.read(path), id)
  } catch (err: any) {
    return { kind: 'unreadable', reason: `the session file could not be read: ${errMessage(err).slice(0, CALL_ERROR_MAX)}` }
  }
}

// The unreadable session file last told to the person: each distinct reason is told once, and again after the file reads whole.
let signalFaultTold: string | null = null

// What tells this session its bundle changed. The session file counts only while the plugin's relay streams (the MCP never removes it when its stream stops); a file that cannot be read leaves the session with no signal and tells the person why.
async function readChangeSignal($: any): Promise<ChangeSignal> {
  const live = relayStreams((await read($, relay)).phase)
  const signal = changeSignalOf(live, live ? await readBundleFile($) : { kind: 'absent' })
  const why = signal.kind === 'down' ? signal.why : null
  // the session's id comes from the dashboard, which is not up yet at the start: a fault met before the start-up settled is told, if it holds, by the next read
  if (why !== null && !(await startupOf($).settled())) return signal
  if (why !== null && why !== signalFaultTold) $.ui.toast(`The relay's session file cannot tell this session when its policies change, so the plugin asks 50 Arms every minute instead: ${why}`.slice(0, TOAST_ERROR_MAX))
  signalFaultTold = why
  return signal
}

// The plugin holds a bundle and nothing tells it when that bundle changes: a fetch that fails is then the failed check for a change (the `relay_broken` hold).
async function relayDownOf($: any): Promise<{ why: string | null } | null> {
  if ((await read($, behavior)).held === null) return null
  const signal = await readChangeSignal($)
  return signal.kind === 'down' ? { why: signal.why } : null
}

// A fault of the saved copy, told once per distinct text: the copy is only a head start (a fetch follows), so it never stops a hook, but it is never silent.
let cacheFaultTold: string | null = null
function cacheFault($: any, what: string, err: unknown): void {
  const told = `${what}: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`
  if (told === cacheFaultTold) return
  cacheFaultTold = told
  $.ui.toast(told)
}

// The bundle kept on disk for this session and dashboard (the store), read when the process holds none: a resumed session finds it again, and it is current only while the session file names its version or an answer confirms it.
async function loadCachedBundle($: any): Promise<void> {
  let bundle: Bundle | null
  try {
    bundle = await cachedBundle($)
  } catch (err: any) {
    cacheFault($, 'The saved policy bundle was not used', err)
    return
  }
  if (bundle === null) return
  const kept = bundle
  await update($, behavior, cur => (cur.held === null ? { ...cur, held: { bundle: kept, confirmedAt: 0 } } : cur))
}

async function cachedBundle($: any): Promise<Bundle | null> {
  const cached: any = await storeOp($, { op: 'get', key: bundleCacheKey(String(await $.session.id())) })
  if (cached === undefined || cached === null) return null
  const origin = await storeOp($, { op: 'get', key: DASHBOARD_ORIGIN_KEY })
  if (cached.origin !== (typeof origin === 'string' ? origin : null)) return null
  const answer = readBundleBody(cached.bundle)
  return answer.kind === 'bundle' ? answer.bundle : null
}

async function cacheBundle($: any, bundle: Bundle): Promise<void> {
  const origin = await storeOp($, { op: 'get', key: DASHBOARD_ORIGIN_KEY })
  await storeOp($, { op: 'set', key: bundleCacheKey(String(await $.session.id())), value: { origin: typeof origin === 'string' ? origin : null, bundle, at: await $.clock.now() } })
  await pruneSessionRecords($, BUNDLE_CACHE_PREFIX)
}

// `ok` carries the bundle the answer left held: a hook that waited on another hook's fetch reads no state to learn it (a read may predate that fetch)
type FetchOutcome = { kind: 'ok'; bundle: Bundle } | { kind: 'signed-out' } | { kind: 'failed'; failure: Failure }

// a failed fetch as the hold reads it (`relayDown`: whether the failed fetch was also the plugin's only check for a change)
async function fetchFailure($: any, f: { status: number; body: unknown; serverNotConnected?: boolean; classifierRefused?: boolean; keyRevoked?: boolean; staleMcp?: boolean }): Promise<FetchOutcome> {
  return { kind: 'failed', failure: fetchFailureOf({ serverNotConnected: false, classifierRefused: false, keyRevoked: false, staleMcp: false, ...f, relayDown: await relayDownOf($) }) }
}

// The hold a failed dashboard answer makes (the one mapping of an answer to a hold reason, for the bundle fetch and the role fetch): `what` names the fetch in the hold line
async function answerFailure($: any, r: Api, what: string): Promise<Failure> {
  return fetchFailureOf({ status: r.status, body: r.body, serverNotConnected: r.unreachable === true, classifierRefused: r.refusal !== undefined, keyRevoked: outcomeRevokedBy(r) !== null, staleMcp: r.staleMcp === true, relayDown: await relayDownOf($) }, what)
}

let bundleFetch: Promise<FetchOutcome> | null = null

// ONE fetch at a time, whoever asks: the answer applies to the whole session, so a second caller waits for the one in flight
function fetchBundle($: any): Promise<FetchOutcome> {
  if (bundleFetch === null) bundleFetch = runFetch($).finally(() => void (bundleFetch = null))
  return bundleFetch
}

async function runFetch($: any): Promise<FetchOutcome> {
  let version: string
  try {
    version = await pluginVersion($)
  } catch (err: any) {
    return fetchFailure($, { status: 0, body: { message: `the plugin version could not be read: ${errMessage(err)}` } })
  }
  const before = (await read($, behavior)).held
  // the bundle comes only as a file (`reply_to_file`), never as a tool result: it is larger than Claude Code takes as one
  const r = await api($, 'GET', BUNDLE_PATH, { query: bundleQuery(version, before === null ? null : before.bundle.version), reply_to_file: true })
  if (!r.ok) {
    // no key, or the agent gate: the session's own tools tell the model, and nothing here holds it
    if (isSignedOut(r) || agentBlockOf(r) !== null) {
      // a session no key or the agent gate answers for holds nothing: every hold ends, each reported as any answer reports its end (a hold placed while the answer was unknown is dropped as one that was only ever loading)
      await releaseHolds($, null, await $.clock.now(), version, cur => cur, true)
      return { kind: 'signed-out' }
    }
    return { kind: 'failed', failure: await answerFailure($, r, `bundle fetch (GET ${BUNDLE_PATH})`) }
  }
  let answer: BundleRead
  try {
    answer = readBundleBody(r.body)
  } catch (err: any) {
    return fetchFailure($, { status: 0, body: { message: errMessage(err) } })
  }
  if (answer.kind === 'unchanged' && (before === null || before.bundle.version !== answer.version)) return fetchFailure($, { status: 0, body: { message: 'bad_response: the dashboard answered unchanged for a bundle the plugin does not hold' } })
  const now = await $.clock.now()
  const bundle: Bundle = answer.kind === 'bundle' ? answer.bundle : { ...(before as { bundle: Bundle }).bundle, floor_lines_plugin_version: answer.floorLinesPluginVersion }
  // an answer ends every hold of the session, in the same write that holds the bundle
  await releaseHolds($, null, now, version, cur => ({ ...cur, held: { bundle, confirmedAt: now } }))
  if (answer.kind === 'bundle') {
    // never awaited: the fetch has its answer, and the copy may wait for another session's lock on the store file
    detach($, 'Saving the policy bundle', cacheBundle($, bundle))
  }
  await queueFloorIfStale($, bundle, version)
  keepPolling($)
  return { kind: 'ok', bundle }
}

// THE way holds end: a current bundle for one context (`keys`), an answer for the whole session (`null`: every hold), a signed-out or agent-gate answer (every hold). A hold leaves the state and is reported by what it had
// reported, never by why it ended (`reportStepOf`):
//   never reported, still loading (inside the 2 minutes) ... dropped, nothing was reported and nothing is owed
//   never reported, past the hold line (any reason) ....... its one report, with its end time
//   reported open (`plugin_outdated`, `key_revoked` and `stale_mcp` only: the reasons whose fetch 50 Arms answered, or any other call of it did) ... its end report, which closes the alert episode 50 Arms opened for it
//   already ended .............................................. nothing
// `patch` is applied in the same write (the bundle an answer holds).
// A hold placed for a text that could not be delivered (`undelivered`) is not ended by a bundle answer, which proves nothing about that text: only `withUndelivered` ends it (the owed text was delivered, or the session turned out signed out).
async function releaseHolds($: any, keys: readonly string[] | null, now: number, version: string, patch: (cur: Behavior) => Behavior = cur => cur, withUndelivered = false): Promise<void> {
  let ended: [string, Hold][] = []
  await update($, behavior, cur => {
    const next = patch(cur)
    let holds = next.holds
    ended = []
    for (const key of keys ?? Object.keys(holds)) {
      if (!withUndelivered && holds[key]?.undelivered === true) continue
      const r = release(holds, key)
      holds = r.holds
      if (r.ended !== null) ended.push([key, r.ended])
    }
    return { ...next, holds }
  })
  for (const [key, hold] of ended) await reportHoldEnd($, key, hold, now, version)
}

// a hold that ended: reported with its end when its hold line had started or its open report was sent (one that ended inside the 2 minutes was only ever loading)
async function reportHoldEnd($: any, key: string, hold: Hold, now: number, version: string): Promise<void> {
  if (reportStepOf(hold, phaseOf(hold, now), true) !== 'ended') return
  const item = holdReport(hold, key === MAIN_KEY ? null : key, version, new Date(now).toISOString())
  await update($, behavior, cur => ({ ...cur, queue: enqueueHold(cur.queue, item, key, now) }))
  detach($, 'Reporting a hold', flushReports($))
}

// The process ends while a hold's open report is out (`plugin_outdated`, `key_revoked`): the alert 50 Arms opened for it closes only on the hold's end report, and nothing runs after this hook, so the end is reported
// here, bounded as the agent's release is. Only holds already reported open: a hold never reported (inside its 2 minutes, or an outage no open report was sent for) reports nothing, as it did before the session ended. A session
// with no key (signed out, revoked) cannot send it: 50 Arms closes the alert of a session that has been silent for good.
async function endOpenHolds($: any): Promise<void> {
  const v: PlanView = await read($, view)
  if (v.phase === 'signed-out' || v.phase === 'key-revoked') return
  const open = Object.entries((await read($, behavior)).holds).filter(([, hold]) => hold.reported === 'open').map(([key]) => key)
  if (open.length === 0) return
  await releaseHolds($, open, await $.clock.now(), await pluginVersion($), cur => cur, true)
  await withinDeadline($, AGENT_RELEASE_DEADLINE_MS, flushDueReports($), () => undefined)
}

// The queue's due reports sent, the ones this call enqueued included: a send already in flight began before them and does not carry them.
async function flushDueReports($: any): Promise<void> {
  await flushReports($)
  if (dueRequests((await read($, behavior)).queue, await $.clock.now()).length > 0) await flushReports($)
}

async function queueFloorIfStale($: any, bundle: Bundle, version: string): Promise<void> {
  if (!floorIsStale(bundle.floor_lines_plugin_version, version)) return
  const now = await $.clock.now()
  await update($, behavior, cur => (cur.floorLoud || hasFloorPending(cur.queue) ? cur : { ...cur, queue: enqueueFloor(cur.queue, floorBody(version), now) }))
  detach($, 'Reporting the floor lines', flushReports($))
}

// ---- sending the reports ----

let flushing: Promise<void> | null = null
let flushTimer: { cancel: () => void } | null = null

function flushReports($: any): Promise<void> {
  if (flushing === null) flushing = runFlush($).finally(() => void (flushing = null))
  return flushing
}

async function runFlush($: any): Promise<void> {
  const version = await pluginVersion($)
  const now = await $.clock.now()
  // each delivery names the conversation it was told to (`agent_id`), as the calls do: one request carries the reports of several conversations
  for (const request of dueRequests((await read($, behavior)).queue, now)) {
    const floor = request.path === 'floor'
    const sent = await api($, floor ? 'PUT' : 'POST', floor ? FLOOR_PATH : REPORTS_PATH, { body: request.body })
    if (sent.ok) {
      // the answer to a floor send names the version the team now holds
      const teamVersion = floor && typeof sent.body?.plugin_version === 'string' ? sent.body.plugin_version : null
      await update($, behavior, cur => ({ ...cur, queue: settleOk(cur.queue, request.ids), held: teamVersion !== null && cur.held !== null ? { ...cur.held, bundle: { ...cur.held.bundle, floor_lines_plugin_version: teamVersion } } : cur.held }))
      continue
    }
    await settleSendFailure($, request.ids, sent, version)
  }
  const next = (await read($, behavior)).queue.entries.reduce<number | null>((soonest, e) => (soonest === null || e.nextAt < soonest ? e.nextAt : soonest), null)
  flushTimer?.cancel()
  flushTimer = next === null ? null : $.clock.after(Math.max(next - (await $.clock.now()), 1_000), () => detach($, 'Reporting what the plugin delivered', flushReports($)))
}

// ---- the sizes of the texts only this machine can see ----

// git may walk a long history for a date; nothing waits for it
const TEXT_SIZES_GIT_TIMEOUT_MS = 30_000

// The one place a failure of this report goes, whatever it is: no toast, no word to the agent and no report of it (hooks/bundle/reports.ts says why)
const logTextSizesDropped = ($: any, why: string): void => $.ui.log(`50arms: the text sizes report was dropped: ${why.slice(0, CALL_ERROR_MAX)}`)

// Once in a session, from the first load that finds it signed in with its agent. A session in no connected repo, or in a checkout that names no default branch, reports nothing. No hook waits for it.
async function reportTextSizes($: any): Promise<void> {
  const session = String(await $.session.id())
  const claim = { won: false }
  await update($, textSizesOf, cur => {
    claim.won = cur !== session
    return session
  })
  if (!claim.won) return
  const root = String(await $.session.root())
  const from = await folderRepo($, root)
  if ('error' in from || !(await isConnectedRepo($, from.origin))) return
  const named = await gitText($, root, TIP_QUESTION)
  if (named === null) return
  const tip = tipOf(named)
  const item = textSizesItem(from.origin, tip.at, await pluginVersion($), await instructionFiles($, root, tip.commit))
  const now = await $.clock.now()
  await update($, behavior, cur => ({ ...cur, queue: enqueueTextSizes(cur.queue, item, now) }))
  await flushReports($)
}

async function isConnectedRepo($: any, origin: string): Promise<boolean> {
  const answer = await api($, 'GET', '/api/repos', { query: { q: origin, fields: { github_remote: true } } })
  if (!answer.ok) throw new Error(`the connected repos could not be read (${errText(answer)})`)
  return isConnected(origin, answer.body.repos)
}

// One file at a time, so a repo with many rules starts no crowd of git processes. A file git cannot read is left out.
async function instructionFiles($: any, root: string, commit: string): Promise<InstructionFile[]> {
  const listed = await gitText($, root, filesQuestion(commit))
  if (listed === null) throw new Error('git could not list the instruction files')
  const files: InstructionFile[] = []
  for (const { blob, name } of filesOf(listed)) {
    const text = await gitText($, root, textQuestion(blob))
    const changed = await gitText($, root, changeQuestion(commit, name))
    if (text !== null && changed !== null) files.push(instructionFile(name, text, changed))
  }
  return files
}

// git's whole answer, or null when it gave none
async function gitText($: any, cwd: string, argv: string[]): Promise<string | null> {
  try {
    const out = await $.process.run(argv, { cwd, timeoutMs: TEXT_SIZES_GIT_TIMEOUT_MS })
    return out.exitCode === 0 && !out.isStdoutTruncated ? String(out.stdout) : null
  } catch {
    return null
  }
}

async function settleSendFailure($: any, ids: number[], sent: Api, version: string): Promise<void> {
  const at = await $.clock.now()
  let loud: Loud[] = []
  let contexts: string[] = []
  let dropped = false
  await update($, behavior, cur => {
    const settled = settleFailure(cur.queue, ids, sent.status, errText(sent).slice(0, CALL_ERROR_MAX), at, version)
    const told = toTell(settled.queue, settled.loud)
    loud = settled.loud
    dropped = settled.dropped
    contexts = told.contexts
    return { ...cur, queue: told.queue, floorLoud: cur.floorLoud || settled.loud.some(l => l.what === 'floor send') }
  })
  if (dropped) logTextSizesDropped($, errText(sent))
  // a report that failed loudly: each agent context it concerned is told once, and the band shows it until a later report is sent
  for (const l of loud) for (const key of l.contexts) if (contexts.includes(key)) await tellContext($, key, failureLine(l.reason))
}

// a line for an agent context outside its own hook: the main conversation by the relay's delivery, a sub-agent by a message to it
async function tellContext($: any, key: string, text: string): Promise<void> {
  if (key === MAIN_KEY) return tellModelAwake($, text)
  try {
    await $.session.send({ to: { agentId: key }, text })
  } catch (err: any) {
    notToldToast($, errMessage(err), text)
  }
}

// ---- the retry window ----

let retryTimer: { cancel: () => void } | null = null

// While any context is within its 2 minutes, the plugin asks again every few seconds; after them only a prompt or a tool call of a held context asks, never a timer
function keepRetrying($: any): void {
  if (retryTimer !== null) return
  retryTimer = $.clock.after(RETRY_GAP_MS, () => detach($, 'Fetching the policy bundle again', retryTick($)))
}

async function retryTick($: any): Promise<void> {
  retryTimer = null
  const now = await $.clock.now()
  const state = await read($, behavior)
  const holds = Object.values(state.holds)
  await leaveReadyWhenHeld($, state.holds[mainContext], now)
  if (!holds.some(h => phaseOf(h, now) === 'loading')) return
  const outcome = await fetchBundle($)
  // a failure during the window is kept as the newest reason of every hold
  if (outcome.kind === 'failed') await update($, behavior, cur => ({ ...cur, holds: Object.fromEntries(Object.entries(cur.holds).map(([k, h]) => [k, holdOn({ [k]: h }, k, outcome.failure, now)[k] as Hold])) }))
  keepRetrying($)
}

// ---- the background check for a change ----

let pollTimer: { cancel: () => void } | null = null

// While nothing tells the session its held bundle changed, the plugin asks again every BUNDLE_POLL_MS in the background (`known_version`: an unchanged bundle answers in a line), so the bundle stays confirmed and a policy edit arrives without a hook waiting on the answer.
function keepPolling($: any): void {
  if (pollTimer !== null) return
  pollTimer = $.clock.after(BUNDLE_POLL_MS, () => detach($, 'Checking the policy bundle for a change', pollTick($)))
}

async function pollTick($: any): Promise<void> {
  pollTimer = null
  if ((await read($, behavior)).held === null) return
  if ((await readChangeSignal($)).kind === 'down') {
    // a failure here is not told: the bundle then stops being current 90 s after its last answer, and the next call of a context is held with the failure (`relay_broken`)
    if ((await fetchBundle($)).kind === 'signed-out') return
  }
  keepPolling($)
}

// Once the hold line starts, a held main conversation leaves the ready list as a session held by a person's Stop does; during the loading window it stays listed, so a deploy restart never empties the list
async function leaveReadyWhenHeld($: any, hold: Hold | undefined, now: number): Promise<void> {
  if (!leavesReadyList(hold, now) || (await read($, readyLoop)) === null) return
  detach($, 'Ready list', leaveReady($, `This session left the ready list: 50 Arms could not deliver its instructions (${(hold as Hold).detail}).`, true))
}

// ---- asking whether an agent context may go on ----

type Ensured = { kind: 'ready'; bundle: Bundle } | { kind: 'signed-out' } | { kind: 'held'; hold: Hold }

async function ensureBundle($: any, key: string, waitMs: number, budget: Budget): Promise<Ensured> {
  if ((await read($, behavior)).held === null) await loadCachedBundle($)
  const state = await read($, behavior)
  const now = await $.clock.now()
  const signal = await readChangeSignal($)
  if (signal.kind === 'down') keepPolling($)
  if (isCurrent(state.held, signal, now)) {
    const bundle = (state.held as { bundle: Bundle }).bundle
    if (state.holds[key] !== undefined) await endHold($, key, now)
    return { kind: 'ready', bundle }
  }
  const relayDown = state.held === null || signal.kind !== 'down' ? null : { why: signal.why }
  // the hook waits once: a later call is answered from what that wait found, and only a wait that really timed out is refused with a timeout (the hold its own context stands in, else the fetch not having answered)
  if (budget.waited === null) {
    // at most what is left of the hook's one deadline
    budget.waited = { outcome: await withinDeadline<FetchOutcome | null>($, Math.min(waitMs, Math.max(budget.deadlineAt - (await $.clock.now()), 0)), fetchBundle($), () => null) }
  }
  const outcome = budget.waited.outcome
  if (outcome === null) {
    const own = state.holds[key]
    return holdContext($, key, own === undefined ? timeoutFailure(relayDown) : { reason: own.reason, detail: own.detail, values: own.values })
  }
  if (outcome.kind === 'ok') return { kind: 'ready', bundle: outcome.bundle }
  if (outcome.kind === 'signed-out') return { kind: 'signed-out' }
  return holdContext($, key, outcome.failure)
}

// An agent context with no current bundle: held with the failure (a new hold, or the standing one refreshed), kept asking for, and its report opened once the hold line starts.
async function holdContext($: any, key: string, failure: Failure, undelivered = false, retell: Retell | null = null): Promise<{ kind: 'held'; hold: Hold }> {
  const at = await $.clock.now()
  let hold!: Hold
  await update($, behavior, cur => {
    const holds = holdOn(cur.holds, key, failure, at, undelivered, retell)
    hold = holds[key] as Hold
    return { ...cur, holds }
  })
  keepRetrying($)
  await openHoldReport($, key, hold, at)
  if (key === MAIN_KEY) await leaveReadyWhenHeld($, hold, at)
  return { kind: 'held', hold }
}

const endHold = async ($: any, key: string, now: number): Promise<void> => releaseHolds($, [key], now, await pluginVersion($))

// The open report of a hold whose 50 Arms answered (an outdated plugin, a revoked key): the hold stays, so its report is sent once the hold line starts
async function openHoldReport($: any, key: string, hold: Hold, now: number): Promise<void> {
  if (hold.reported !== 'none' || phaseOf(hold, now) !== 'held' || !(hold.reason === 'plugin_outdated' || hold.reason === 'key_revoked' || hold.reason === 'stale_mcp')) return
  const item = holdReport(hold, key === MAIN_KEY ? null : key, await pluginVersion($), null)
  await update($, behavior, cur => {
    const held = cur.holds[key]
    return held === undefined ? cur : { ...cur, holds: { ...cur.holds, [key]: { ...held, reported: 'open' as const } }, queue: enqueueHold(cur.queue, item, key, now) }
  })
  detach($, 'Reporting a hold', flushReports($))
}

// ---- telling an event ----

// `held`: the context has no current bundle; `text` is the line it is due, null when none is (holdNotice)
// `groups`: the number of the text each entry was cut from (the entries of one group are pieces of one text)
// `tryId`: the try that told the role (`session.bind` only)
type EventOutcome = { kind: 'texts'; entries: string[]; groups: number[]; tryId?: string } | { kind: 'signed-out' } | { kind: 'held'; text: string | null }

// `owes`: a start event, owed and told once a bundle arrives. `owed`: what the call does with the owed start events (`settleOwed`): only the notice beside a tool call (`only`) tells them.
// `mechanisms`: the mechanisms this hook can carry; a text of another is never decided, so it is neither counted told nor reported delivered.
// `role`: the role a model's connect reply carried whole (`session.bind` only): it is counted told and reported, never fetched, and no entry is rendered for it (the reply already carried it).
// `parts`: the card's policy parts the same reply carried whole, `[]` when the dashboard serves none; absent when the reply left them out, so this call claims neither them nor a fetch of them and the next hook tells them alone.
// `toldAgain`: the caller keeps what this event tells and tells it again when the context is held.
type MomentIn = { matchers?: Record<string, string>; extra?: Record<string, string>; owes?: boolean; toldAgain?: boolean; waitMs?: number; owed?: OwedTaking; mechanisms?: readonly string[]; role?: BundleComputed; parts?: readonly BundleComputed[] }

// the slots the plugin owns, filled for the ones an event's texts name
// Each source a slot needs is read only when a named slot needs it, and ends by `deadlineAt` (the hook's one deadline), a source cut off by it being a stated failure.
async function slotsOf($: any, names: string[], extra: Record<string, string>, deadlineAt: number): Promise<Record<string, string>> {
  const slots: Record<string, string> = { ...extra }
  const has = (n: string) => names.includes(n) && slots[n] === undefined
  if (has('owed_list')) slots.owed_list = owedListSlot(await owedSource($, deadlineAt))
  if (has('plan_id') || has('plan_name')) {
    const plan = await briefingPlan($)
    if (has('plan_id')) slots.plan_id = planIdSlot(plan)
    if (has('plan_name')) slots.plan_name = planNameSlot(plan)
  }
  if (has('card_list')) slots.card_list = cardListSlot(await cardsSource($, deadlineAt))
  if (has('agent_list')) slots.agent_list = agentListSlot(await agentsSource($))
  if (has('git_status')) slots.git_status = gitStatusSlot(await gitSource($))
  if (has('disk_free')) {
    // the `disk_free` slot (a `tool.after` text's): the free bytes of the last measurement; a machine that has not opted in to the disk notice has none, and the slot is then named as unfilled
    const freeBytes = (await read($, diskMeasured))?.freeBytes ?? null
    if (freeBytes !== null) slots.disk_free = String(freeBytes)
  }
  if (has('context_tokens')) {
    const tokens = (await contextReading($)).tokens
    if (tokens !== null) slots.context_tokens = String(tokens)
  }
  return slots
}

// The carrier of an entry over its mechanism's cap: the full text goes to ONE file and the bundle's pointer names it. The file is complete when this returns and the pointer is told only after, so a reader never meets half of it.
async function carrierFile($: any, event: string, entry: Entry): Promise<string> {
  const home = await homeDir($)
  if (home === null) throw new Error('no home directory')
  const name = `${String(await $.session.id())}-${event}-${entry.mechanism}-${await $.clock.now()}`.replace(/[^a-zA-Z0-9_.-]/g, '_')
  const path = `${home}/.config/danxbot/behavior-text/${name}.txt`
  await $.fs.write(path, entry.text)
  return path
}

// What a hook tells, one entry per mechanism (`entriesOf`): the text itself (the plugin context mechanism's split into entries within its cap, never a file) or, for another mechanism over its cap, the pointer to the file holding it. A text whose file cannot be written was not delivered: the context is held (the caller's catch), never told a warning in its place.
async function renderEntries($: any, bundle: Bundle, event: string, deliveries: readonly Delivery[]): Promise<{ entries: string[]; groups: number[] }> {
  const rendered: string[] = []
  const groups: number[] = []
  for (const entry of entriesOf(bundle, deliveries)) {
    groups.push(entry.group)
    if (entry.overCap === null) {
      rendered.push(entry.text)
      continue
    }
    try {
      rendered.push(deliveredText(entry, await carrierFile($, event, entry)))
    } catch (err: any) {
      throw new BundleShapeError(`bad_response: a text of the "${event}" event (${entry.overCap.fullChars} characters) is over what ${entry.mechanism} carries and could not be saved to a file (${errMessage(err).slice(0, CALL_ERROR_MAX)})`)
    }
  }
  return { entries: rendered, groups }
}

// The call-time reads the bundle names for an event the plugin tells (`BundleEvent.reads`: a sub-agent's open refs after its compaction), each built by 50 Arms at the moment the event is told, never part of the bundle, and like the bundle only a
// file. A sub-agent's event also names that sub-agent (`agent_id`). A read that answers nothing adds no text. The main conversation's moments make none: their role read carries their call-time sections (tellMoment).
// A fetch that fails or ends past the hook's deadline is a text that cannot be delivered: it throws, and the caller holds the context. The reads of an event are made before anything of it is counted told or reported, so the open refs are read in the context that just ended.
async function callTimeReads($: any, budget: Budget, reads: readonly BundleReadSpec[], agentId: string | null): Promise<BundleComputed[]> {
  const fetched: BundleComputed[] = []
  for (const read of reads) {
    const source = await boundedBy($, budget.deadlineAt, briefingSource<BundleComputed | null>(async () => {
      // the read is made for that sub-agent, so it names the sub-agent's conversation
      const r = await api($, 'GET', read.path, { query: callTimeReadQuery(await pluginVersion($), agentId), reply_to_file: true, ...(agentId === null ? {} : { conversation: agentId }) })
      if (!r.ok) throw new Error(errText(r))
      return readCallTimeBody(r.body, read)
    }))
    if (!source.ok) throw new BundleShapeError(`bad_response: the ${read.key.replace(/_/g, ' ')} could not be fetched (${source.reason.slice(0, CALL_ERROR_MAX)})`)
    if (source.value !== null) fetched.push(source.value)
  }
  return fetched
}

// What a claim of the role tells of a role read (a moment's, a `session.bind` fetch's or what a connect reply carried whole): the role and the card's policy parts it won, each with its place (the role 0, part n n+1) so a part told alone is counted as it is told with the role.
type OwnText = { computed: BundleComputed; place: number }
const ownTexts = (read: RoleRead, claim: RoleClaim): OwnText[] => [...(claim.role && read.role !== null ? [{ computed: read.role, place: 0 }] : []), ...(claim.parts ? read.parts.map((computed, i) => ({ computed, place: i + 1 })) : [])]

// The one way an event is told. The main conversation or a sub-agent (by its id) is held when no current bundle can be had: the answer is then the line it is due (holdNotice) (`owes`: a start event, owed and told once a bundle arrives).
async function tellEvent($: any, event: string, agentId: unknown, budget: Budget, moment: MomentIn = {}): Promise<EventOutcome> {
  const key = agentKeyOf(agentId)
  // this event as its hook saw it, owed so when it cannot be told now: an owed start is told later with the matcher fields and slots of its own moment
  const owedNow: OwedEvent = { event, matchers: moment.matchers ?? {}, extra: moment.extra ?? {} }
  // a role the reply carried is told whatever the bundle does: with none to report it against it is counted told, unreported, before the context's line is chosen, so that line never calls it owed
  const claimCarried = async (): Promise<void> => {
    if (moment.role !== undefined) await claimRole($, budget, { parts: moment.parts !== undefined, besideMoment: true })
  }
  const ensured = await ensureBundle($, key, moment.waitMs ?? BUNDLE_WAIT_MS, budget)
  if (ensured.kind !== 'ready') await claimCarried()
  if (ensured.kind === 'signed-out') return { kind: 'signed-out' }
  if (ensured.kind === 'held') {
    if (moment.owes === true) await update($, behavior, cur => ({ ...cur, owed: owe(cur.owed, key, owedNow) }))
    return { kind: 'held', text: await holdNotice($, key, ensured.hold, await $.clock.now(), moment.toldAgain === true) }
  }
  const bundle = ensured.bundle
  const card = await cardNow($)
  const taking = moment.owed ?? 'none'
  let owed: OwedEvent[] = []
  await update($, behavior, cur => {
    const settled = settleOwed(cur.owed, key, event, taking)
    owed = settled.events
    return { ...cur, owed: settled.owed }
  })
  const events = [...owed.map(o => ({ ...o, mechanisms: null as readonly string[] | null })), ...(taking === 'only' ? [] : [{ ...owedNow, mechanisms: moment.mechanisms ?? null }])]
  // The role is fetched when `session.bind` is told, and taken before the fetch (`claimRole`), so two hooks landing together (or a hook and a retell) fetch and tell it once.
  // A role or parts that are not delivered give their claim back with their try. A connect reply that left the parts out claims nothing of them, so the next hook tells the parts alone.
  const binds = event === BIND_EVENT && key === mainContext
  // A moment still to be told reads the role itself, so this call reads none beside it. A role a connect reply carried is told already, whatever waits
  const role = binds ? await claimRole($, budget, { parts: moment.role === undefined || moment.parts !== undefined, besideMoment: moment.role !== undefined }) : null
  const claim = role?.marked?.claim ?? null
  // the key is already told, or another hook's or a moment's to tell: this call delivers nothing, and still ends a hold that nothing keeps
  const roleLost = binds && claim === null
  // the main conversation's list is one hook's to change by the rule every step of telling it asks (state.ts `isHeard`); a sub-agent's context lives on through a compaction of the main one
  const counts = (cur: Behavior): boolean => key !== mainContext || isHeard(cur, budget)
  // what this call decided, so a call that delivers nothing (a text could not be delivered) puts back what it counted told: the owed event is then told in full when the context is released
  let toldBefore: Told | null = null
  let toldAfter: Told = {}
  const rewind = async (): Promise<void> => {
    if (toldBefore === null) return
    const [before, after] = [toldBefore, toldAfter]
    await update($, behavior, cur => (key !== mainContext || cur.conversation === budget.conversation ? { ...cur, told: { ...cur.told, [key]: rewindTold(cur.told[key] ?? {}, before, after) } } : cur))
  }
  const made: { d: Delivery; at: number }[] = []
  let rendered: { entries: string[]; groups: number[] }
  try {
    for (const m of roleLost ? events.filter(e => e.event !== event) : events) {
      // the main conversation owes no event of its own since 0.20.0 (its starts are moments), so one it owes that the bundle does not list is state a release below that left (a start, resume, compaction or clear event, or
      // UNREADABLE_START): it holds the context with the reason, and stays owed
      if (key === mainContext && owed.some(o => o.event === m.event) && !bundle.events.some(e => e.event === m.event)) {
        const fix = await fixNow($, OLD_STATE_FIX)
        throw new BundleShapeError(m.event === UNREADABLE_START ? `this session's state was written by a 50arms release below 0.20.0 and cannot be read: ${fix}` : `the main conversation owes "${m.event}", an event the bundle does not list (state a 50arms release below 0.20.0 left): ${fix}`)
      }
      const slots = await slotsOf($, namedSlots(bundle, m.event), m.extra, budget.deadlineAt)
      // the reads the bundle names for this event, which only 50 Arms can build at this moment
      const fetched = await callTimeReads($, budget, bundle.events.find(e => e.event === m.event)?.reads ?? [], key === MAIN_KEY ? null : key)
      const own = claim !== null && m.event === BIND_EVENT ? ownTexts(moment.role === undefined ? await fetchRole($, budget) : { role: moment.role, parts: [...(moment.parts ?? [])] }, claim) : []
      let decision!: Decision
      const isFirst = toldBefore === null
      await update($, behavior, cur => {
        if (isFirst) toldBefore = cur.told[key] ?? {}
        decision = decide(bundle, { event: m.event, matchers: m.matchers, slots, card, mechanisms: m.mechanisms }, cur.told[key] ?? {}, fetched, own)
        toldAfter = decision.told
        return counts(cur) ? { ...cur, told: { ...cur.told, [key]: decision.told } } : cur
      })
      const at = await $.clock.now()
      for (const d of decision.deliveries) made.push({ d, at })
    }
    rendered = moment.role === undefined ? await renderEntries($, bundle, event, made.map(x => x.d)) : { entries: [], groups: [] }
  } catch (err: any) {
    if (role !== null) await oweTry($, budget, role)
    if (!(err instanceof BundleShapeError)) throw err
    await rewind()
    await claimCarried()
    // a text that cannot be delivered (a bundle that cannot be evaluated, a sub-agent's open refs that could not be fetched, a file that could not be written) is no text: the context is held, as for a fetch that failed, and every sub-agent start event this call took or told is owed again
    // the events owed again are recorded before the hold is placed: a hold for an owed event survives bundle answers until that event is delivered (the bundle is current, so nothing else would end it, and a hold every answer dropped would never leave the loading line)
    const owedAgain = moment.owes === true ? [...owed, owedNow] : owed
    await update($, behavior, cur => ({ ...cur, owed: owedAgain.reduce((acc, o) => owe(acc, key, o), cur.owed) }))
    // an event no start owes (a tool or sub-agent stop text, a prompt's) is kept on the hold to be told again at the context's next tool call: no failed delivery is dropped
    const retell: Retell | null = taking === 'only' || moment.owes === true ? null : { event, matchers: moment.matchers ?? {}, extra: moment.extra ?? {}, mechanisms: moment.mechanisms === undefined ? null : [...moment.mechanisms] }
    const failure: Failure = err instanceof RoleFetchError ? err.failure : { reason: 'fetch_failed', detail: err.message.slice(0, CALL_ERROR_MAX), values: {} }
    const held = await holdContext($, key, failure, true, retell)
    return { kind: 'held', text: await holdNotice($, key, held.hold, await $.clock.now()) }
  }
  // reported only once the entries are delivered: a delivery whose file could not be written was never made, and the role's is reported with its try, by the hook's last write
  const reports = made.map(({ d, at }) => ({ item: deliveryItem(bundle.version, d, new Date(at).toISOString()), at }))
  if (role !== null) await update($, behavior, cur => roleRead(cur, role.id, { before: toldBefore ?? {}, after: toldAfter, reports: reports.map(r => r.item) }))
  else for (const { item, at } of reports) await update($, behavior, cur => ({ ...cur, queue: enqueueDelivery(cur.queue, item, key, at) }))
  // the owed event this call took is delivered: a hold kept for it ends, reported as any hold is
  // a text of this event and these matchers told now supersedes one that failed before
  if (taking !== 'only') await update($, behavior, cur => {
    const held = cur.holds[key]
    if (held?.retell === undefined) return cur
    const { retell: _was, ...rest } = held
    const left = dropRetell(held.retell, event, moment.matchers ?? {})
    return { ...cur, holds: { ...cur.holds, [key]: left.length === 0 ? rest : { ...rest, retell: left } } }
  })
  await releaseWhenDelivered($, key)
  if (made.length > 0 && role === null) detach($, 'Reporting what the plugin delivered', flushReports($))
  return { kind: 'texts', entries: rendered.entries, groups: rendered.groups, ...(role === null ? {} : { tryId: role.id }) }
}

// A hold placed for a text that could not be delivered ends once the context owes nothing more (state.ts `holdEndsDelivered`).
async function releaseWhenDelivered($: any, key: string): Promise<void> {
  if (holdEndsDelivered(await read($, behavior), key)) await releaseHolds($, [key], await $.clock.now(), await pluginVersion($), cur => cur, true)
}

// The try of a call that tells the role outside a moment (state.ts `takeRole`), or null when both the role and the parts are told already, or are another hook's or a moment's to tell.
async function claimRole($: any, budget: Budget, given: { parts: boolean; besideMoment: boolean }): Promise<MomentTry | null> {
  const roleKey = await roleKeyNewest($)
  return takeTry($, budget, (cur, by, id) => takeRole(cur, by, id, roleKey, given))
}

// What a moment told: its texts, as an event's are told (the entries cut from one text share a group), and the role and the card's policy parts its read answered, as entries of their own (none when they were told already, or the bundle tells no `session.bind`).
// `gone`: the try ended meanwhile (the hook's deadline, a replaced conversation, a reload, the person's Stop), so it told nothing and the occurrence is another hook's.
type MomentOutcome = { kind: 'texts'; entries: string[]; groups: number[]; role: string[] } | { kind: 'signed-out' } | { kind: 'held'; text: string | null } | { kind: 'gone' }

// A moment of the main conversation (its start, a resume, a compaction, a clear): ONE role read naming the moment and its occurrence answers the role and every text the session is told then, the moment's call-time sections among them (built by
// 50 Arms before it records the moment), and records them as delivered, so the plugin reports none of them and drops none by what the context was told. They are told as an event's texts are (`entriesOf`: joined per mechanism within its cap), with the
// plugin-only slots their `{{slot:…}}` markers name filled. With no current bundle, or a read that fails or passes the hook's deadline, the context is held and the occurrence owed: it is read again, with the same id, once a bundle and a read answer.
// `taken`: the hook's try at the occurrence `at` (`takeTry`). `waitMs`: the bundle wait.
// The try changes nothing until every read has answered. ONE write then tells the moment, if the try is still there (state.ts `momentTold`), and anything that ends it before the hook delivers takes back what it marked (`undelivered`). Whatever fails, a write
// the host refused too, owes the occurrence and holds the context until it is told.
async function tellMoment($: any, taken: MomentTry, at: MomentAt, budget: Budget, waitMs = BUNDLE_WAIT_MS): Promise<MomentOutcome> {
  try {
    // an occurrence with no id is a pending start a release below 0.20.0 left: it holds the context with the reason, and stays owed
    if (!hasMomentId(at)) throw new BundleShapeError(`the ${at.moment} start this session holds has no moment id (state a 50arms release below 0.20.0 left): ${await fixNow($, OLD_STATE_FIX)}`)
    const ensured = await ensureBundle($, MAIN_KEY, waitMs, budget)
    if (ensured.kind !== 'ready') {
      if (!(await oweTry($, budget, taken))) return { kind: 'gone' }
      // signed out since the session was found signed in, the moment stays owed for the sign-in
      return ensured.kind === 'held' ? { kind: 'held', text: await holdNotice($, MAIN_KEY, ensured.hold, await $.clock.now()) } : { kind: 'signed-out' }
    }
    const bundle = ensured.bundle
    const event = MOMENT_EVENTS[at.moment]
    if ((await tryNow($, budget, taken)) === null) return { kind: 'gone' }
    const key = await roleKeyNewest($)
    const answer = await readMoment($, at, budget)
    const slots = await slotsOf($, slotNames(answer.texts.map(t => t.text)), {}, budget.deadlineAt)
    const bindSlots = answer.role === null && answer.parts.length === 0 ? {} : await slotsOf($, namedSlots(bundle, BIND_EVENT), {}, budget.deadlineAt)
    const card = cardOfKey(key)
    const deliveredAt = new Date(await $.clock.now()).toISOString()
    let decision: Decision | null = null
    await update($, behavior, cur => {
      decision = null
      return momentTold(cur, budget, taken.id, key, (claim, list) => {
        const own = claim === null ? [] : ownTexts(answer, claim)
        const made: Decision = own.length === 0 ? { deliveries: [], told: list } : decide(bundle, { event: BIND_EVENT, matchers: {}, slots: bindSlots, card, mechanisms: null }, list, [], own)
        decision = made
        // only the role is reported: the read recorded the moment's texts
        return { told: made.told, reports: made.deliveries.map(d => deliveryItem(bundle.version, d, deliveredAt)) }
      })
    })
    const told = decision as Decision | null
    if (told === null) return { kind: 'gone' }
    const rendered = await renderEntries($, bundle, event, momentDeliveries(answer.texts, slots, event), false)
    const role = await renderEntries($, bundle, BIND_EVENT, told.deliveries, false)
    return { kind: 'texts', entries: rendered.entries, groups: rendered.groups, role: role.entries }
  } catch (err: any) {
    const failure: Failure = err instanceof RoleFetchError ? err.failure : err instanceof BundleShapeError ? { reason: 'fetch_failed', detail: err.message.slice(0, CALL_ERROR_MAX), values: {} } : unreadFailure(err)
    const held = await oweHeld($, budget, taken, failure, true)
    return held === null ? { kind: 'gone' } : { kind: 'held', text: held.text }
  }
}

// The main conversation's owed moments, told with its next prompt or beside its next tool result: each is taken off the list before it is read (`takeTry`: two hooks landing together read it once) and read
// again with its own id; a read that fails owes it again and stops there, so the moments not yet tried stay owed in their order. A session that is not signed in leaves them owed.
// `held`: a read failed and the context is held (with the line it is due, null when none is).
async function owedMomentEntries($: any, budget: Budget): Promise<{ items: Item[]; held: { text: string | null } | null }> {
  const items: Item[] = []
  if (!(await signedInWithAgent($))) return { items, held: null }
  const take = () => takeTry($, budget, takeOwedMoment)
  for (let taken = await take(); taken !== null; taken = await take()) {
    const outcome = await tellMoment($, taken, taken.at as MomentAt, budget)
    if (outcome.kind !== 'texts') return { items, held: outcome.kind === 'held' ? { text: outcome.text } : null }
    items.push(...momentItems({ ...outcome, tryId: taken.id }))
  }
  return { items, held: null }
}

// The words of a workflow moment the plugin recognises itself (`WORKFLOW_FLOORS`, hooks/bundle/floor.ts): the bundle's text of the moment's own event with the plugin's slots filled, or the floor line when no text arrives (no bundle, a
// held context, a policy the bundle does not carry). `outcome` tells the caller whether the context turned out held.
async function workflowWords($: any, part: WorkflowPart, agentId: unknown, budget: Budget): Promise<{ words: string; outcome: EventOutcome }> {
  const outcome = await tellEvent($, part.event, agentId, budget, { extra: part.slots, mechanisms: ['plugin.context'] })
  const told = textsOf(outcome)
  return { words: workflowText(part, told.length === 0 ? null : told.join('\n\n')), outcome }
}

// the texts an event told a hook that carries them as context
const textsOf = (outcome: EventOutcome): string[] => (outcome.kind === 'texts' ? outcome.entries : [])

// ... or, for a hook that is also where a held context is told it is held (`TOLD_ON`, hooks/bundle/floor.ts lists them all), the line it is due
const textsOrNotice = (outcome: EventOutcome): string[] => (outcome.kind === 'held' ? (outcome.text === null ? [] : [outcome.text]) : textsOf(outcome))

// dan, 2026-11-28: a held context is told it is held, never refused: "a dashboard bug must never take away an agent's ability to work". Each line (the unconfirmed or the loading line,
// then the hold line) is told once, beside the result of a call that runs; a later call is told nothing until another line is due. `toldAgain`: the caller holds a text it tells again, which no state names yet.
async function holdNotice($: any, key: string, hold: Hold, now: number, toldAgain = false): Promise<string | null> {
  const waits = toldAgain || (await waitsOutsideBehavior($, key, now))
  const roleKey = key === MAIN_KEY ? await roleKeyNewest($) : null
  let due: Notice | null = null
  await update($, behavior, cur => {
    const held = cur.holds[key]
    const notice = noticeOf(hold, now, waits || hold.undelivered === true || textsWait(cur, key) || (roleKey !== null && !isRoleTold(cur, roleKey)))
    due = isNoticeDue(held?.noticed, notice) ? notice : null
    if (due === null || held === undefined) return cur
    return { ...cur, holds: { ...cur.holds, [key]: { ...held, noticed: due } } }
  })
  return due === null ? null : noticeLine(hold, due, await isUpdating($))
}

// Whether a text waits for this context that the behavior state does not name: a finished sub-agent's reminder (the main conversation's), or the texts of a sub-agent's own compaction.
async function waitsOutsideBehavior($: any, key: string, now: number): Promise<boolean> {
  if (key !== MAIN_KEY) return liveCompacting(await read($, compacting), now).agents[key]?.done === true
  return (await read($, finishedAgents)).length > 0
}

// What a context reads beside the result of its next tool call, which always runs: the line it is due when it is held (holdNotice), and a context whose owed start texts
// just arrived reads them there. It tells the owed events, and the events whose delivery failed and that no start owes (the hold's `retell`), one at a time with the moment they failed on;
// the tool event's own texts are told with the call's result too.
async function noticeBeforeTool($: any, agentId: unknown, budget: Budget): Promise<Item[]> {
  if (!(await signedInWithAgent($))) return []
  const key = agentKeyOf(agentId)
  const ensured = await ensureBundle($, key, BUNDLE_WAIT_MS, budget)
  if (ensured.kind === 'held') {
    const line = await holdNotice($, key, ensured.hold, await $.clock.now())
    return line === null ? [] : [{ text: line, role: false, lead: true }]
  }
  if (ensured.kind !== 'ready') return []
  const told: Item[] = []
  // a text already told on this call is counted told and reported delivered, so a later failure answers with it and the hold line together, never the hold line alone.
  // Each text is an entry of its own, never joined with another, so a retold role is split as any text is
  const withTold = (text: string | null): Item[] => {
    const all: Item[] = text === null ? told : [...told, { text, role: false }]
    if (all.length === 0) return []
    // the line that says they arrived goes where the first of them goes: with its try, if that is put back
    return (told.length === 0 ? all : [{ text: OWED_ARRIVED, role: false, tryId: told[0]?.tryId }, ...all]).map(i => ({ ...i, lead: true }))
  }
  if ((await read($, behavior)).owed[key] !== undefined) {
    const outcome = await tellEvent($, 'tool.before', agentId, budget, { owed: 'only' })
    if (outcome.kind === 'held') return withTold(outcome.text)
    if (outcome.kind === 'texts') told.push(...outcome.entries.map(text => ({ text, role: false })))
  }
  // the main conversation's owed moments arrive here too (a sub-agent's call takes none of them)
  if (key === MAIN_KEY && (await read($, behavior)).owedMoments.length > 0) {
    const moments = await owedMomentEntries($, budget)
    told.push(...moments.items)
    if (moments.held !== null) return withTold(moments.held.text)
  }
  // each is taken off the hold before it is told, so a failure puts back only itself and the ones not yet tried stay
  for (let again = await takeRetell($, key); again !== null; again = await takeRetell($, key)) {
    const outcome = await tellEvent($, again.event, agentId, budget, { matchers: again.matchers, extra: again.extra, ...(again.mechanisms === null ? {} : { mechanisms: again.mechanisms }) })
    if (outcome.kind === 'held') return withTold(outcome.text)
    if (outcome.kind === 'texts') told.push(...outcome.entries.map(text => ({ text, role: again.event === BIND_EVENT, tryId: outcome.tryId })))
  }
  return withTold(null)
}

const asItems = (texts: readonly string[]): Item[] => texts.map(text => ({ text, role: false }))

// The model's own `session_connect` whose reply carries the session's role whole (`role` of the reply's envelope) has told it: the role is counted told under the key the session holds now (`roleKeyNow`, which `noteHeld`
// set when this connect's answer came back) and reported as a `session.bind` delivery, as the plugin's own telling is, so the plugin tells no role at this moment or on its next hook. Only the model's own call counts: onToolStamp returns
// before this for a call the plugin raised (its title re-connect, Sign in), whose result the model never sees. A reply with no role, or one cut short, changes nothing (the plugin tells the role by its own rule). True when the reply told the role.
async function noteConnect($: any, e: any, r: any, budget: Budget): Promise<{ told: boolean; notice: Item[] }> {
  if (e.tool !== toolName('session_connect') || e.disconnect === true) return { told: false, notice: [] }
  const answer = answerOf(r)
  const carried = answer.ok ? roleOfConnectReply({ role: answer.role, card_policies_error: answer.cardPoliciesError }) : null
  if (carried === null) return { told: false, notice: [] }
  // the parts the reply carried whole are told with the role; left out (or cut), the next hook tells them alone
  const parts = carried.parts.kind === 'whole' ? carried.parts.parts : undefined
  const outcome = await tellEvent($, BIND_EVENT, null, budget, { role: carried.role, ...(parts === undefined ? {} : { parts }) })
  // a held bundle's line leads the result, as the other hooks' notice does
  return { told: true, notice: textsOrNotice(outcome).map(text => ({ text, role: false, lead: true })) }
}

async function takeRetell($: any, key: string): Promise<Retell | null> {
  let taken: Retell | null = null
  await update($, behavior, cur => {
    const held = cur.holds[key]
    const first = held?.retell?.[0]
    // set on every run of the updater: one that ran before another hook's take landed must not keep what that hook took
    taken = first ?? null
    if (held === undefined || first === undefined) return cur
    const { retell: _all, ...rest } = held
    const left = (held.retell as Retell[]).slice(1)
    return { ...cur, holds: { ...cur.holds, [key]: left.length === 0 ? rest : { ...rest, retell: left } } }
  })
  return taken
}

// A sub-agent whose end the engine signalled is no context any more: its holds, kept or not, and its owed and retell texts end with it, and a hold that had passed the hold line is reported with its end.
// The signals are a foreground agent's own stop, a direct background agent's final notice (which also ends the idle agents under it: the engine sends it only when it has no live background child it knows of, and one sent while the agent waits for a run it resumed ends nothing), and the agent's eviction from `spawnedAgents`.
// An end only inferred (a nested agent whose parent stopped, a parent with no record) ends nothing: an agent still alive stays held and told, and a dead one leaves a small entry that its eviction ends.
async function endAgentContext($: any, agentId: string, withChildren: boolean): Promise<void> {
  const ending = [agentId, ...(withChildren ? endedWithParent(await read($, spawnedAgents), agentId, await read($, runningAgents)) : [])]
  await settleMoments($)
  const others = <T,>(byContext: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(byContext).filter(([key]) => !ending.includes(key)))
  // what was kept for it ends with it too: nothing is left to tell it to
  await releaseHolds($, ending, await $.clock.now(), await pluginVersion($), cur => ({ ...cur, owed: others(cur.owed), kept: others(cur.kept) }), true)
}

// the sources of the live data a start after a compaction or a clear fills in, one function each so a slot reads only what it names
const briefingPlan = async ($: any): Promise<{ ref: string; name: string } | null> => {
  const v = await read($, view)
  return v.connected === null ? null : { ref: v.connected.ref, name: v.connected.name }
}

const owedSource = ($: any, deadlineAt: number): Promise<Source<OwedComment[]>> =>
  boundedBy($, deadlineAt, briefingSource<OwedComment[]>(async () => {
    const r = await api($, 'GET', '/api/plan-sessions/me/owed-comments')
    if (!r.ok) throw new Error(errText(r))
    const list = r.body?.owedComments
    if (!Array.isArray(list)) throw new Error('bad_response: owed-comments answered no owedComments list')
    // a malformed element is a stated failure, never a briefing that throws while it is worded
    const bad = list.findIndex(c => typeof c?.cardId !== 'string' || typeof c.cardTitle !== 'string' || typeof c.commentId !== 'number' || typeof c.author?.name !== 'string' || typeof c.excerpt?.text !== 'string' || !(c.state === 'sent' || c.state === 'seen') || typeof c.waitedMs !== 'number')
    if (bad !== -1) throw new Error(`bad_response: owed-comments element ${bad} is not an owed comment`)
    return list
  }))

// The plan's FULL work list for the briefing: every card on the plan not yet Done or Cancelled (the issues list leaves closed cards out of its default answer and counts them in `closed_excluded`),
// highest priority first, the first CARDS_SHOWN rows with what holds each, and `total` the plan's true count. Never the In Progress bucket alone: a plan with open cards and none In Progress read as "none on your plan".
// A plan the session is not on has no list ("none open"); a failed read, a missing total or a malformed row is a stated failure, never a short list.
const cardsSource = ($: any, deadlineAt: number): Promise<Source<BriefingCards>> =>
  boundedBy($, deadlineAt, briefingSource<BriefingCards>(async () => {
    const connected = (await read($, view)).connected
    if (connected === null) return { cards: [], total: 0 }
    const r = await api($, 'GET', '/api/issues', { query: { filter: ON_PLAN(connected.id), sort: 'priority', order: 'desc', limit: CARDS_SHOWN, fields: { waiting_on_dep_ids: true, open_problem_count: true, assigned_agent_name: true, blocked: true } } })
    if (!r.ok) throw new Error(errText(r))
    const rows = r.body?.issues
    if (!Array.isArray(rows) || typeof r.body.total !== 'number') throw new Error(`bad_response: GET /api/issues (the open cards of PLAN-${connected.id}) answered no issues list with a numeric total: cannot tell whether the list is complete`)
    const bad = rows.findIndex(c => typeof c?.id !== 'string' || typeof c.title !== 'string' || typeof c.open_problem_count !== 'number' || c.waiting_on_dep_ids === null || typeof c.waiting_on_dep_ids !== 'object')
    if (bad !== -1) throw new Error(`bad_response: GET /api/issues row ${bad} is not an open card with its holds`)
    const cards: BriefingCard[] = rows.map(c => ({
      id: c.id,
      title: c.title,
      waitingOn: Object.keys(c.waiting_on_dep_ids),
      openProblems: c.open_problem_count,
      blocked: c.blocked !== null && c.blocked !== undefined,
      agent: typeof c.assigned_agent_name === 'string' ? c.assigned_agent_name : typeof c.assigned_agent === 'string' ? c.assigned_agent : null,
    }))
    return { cards, total: r.body.total }
  }))

// the engine's own list and a local `git status` (with its own time limit) are not dashboard reads: they keep their own limits and never share the hook's deadline
const agentsSource = ($: any): Promise<Source<BriefingAgent[]>> =>
  briefingSource<BriefingAgent[]>(async () => {
    const listed: { id: string; type: string; description: string; status: string }[] = await $.agent.list()
    return listed.filter(a => a.type !== 'teammate' && a.status === 'running').map(a => ({ id: a.id, type: a.type, description: a.description }))
  })

const gitSource = ($: any): Promise<Source<GitState>> =>
  briefingSource<GitState>(async () => {
    const out = await $.process.run(['git', 'status', '--porcelain=v1', '-b'], { cwd: await $.session.cwd(), timeoutMs: GIT_STATUS_TIMEOUT_MS })
    if (out.exitCode !== 0) throw new Error(`git status exited ${out.exitCode}`)
    const state = parseGitStatus(out.stdout)
    if (state === null) throw new Error('git status printed nothing readable')
    return state
  })

async function briefingSource<T>(readSource: () => Promise<T>): Promise<Source<T>> {
  try {
    return { ok: true, value: await readSource() }
  } catch (err: any) {
    return { ok: false, reason: errMessage(err) }
  }
}

// a dashboard read that has not answered by the hook's deadline is a stated failure, never a wait past it
async function boundedBy<T>($: any, deadlineAt: number, read: Promise<Source<T>>): Promise<Source<T>> {
  return withinDeadline<Source<T>>($, Math.max(deadlineAt - (await $.clock.now()), 0), read, () => ({ ok: false, reason: 'timeout: no answer by the hook deadline' }))
}

// the starts the worktree check already passed on, by the Agent call's id: a fault later in the hook (usage pacing, the records) is not the check's, and its catch never refuses such a start
const passedStarts = new Set<string>()

// A sub-agent start the worktree check passed on, or one it does not act on: usage pacing, the engine's start, then the records kept under the new agent's id
async function startAgent($: any, e: any, next: any): Promise<any> {
  // usage pacing denies a sub-agent spawn or lets it through as asked (never a tool call: saving work stays possible)
  const env = pacingEnv($, next.signal)
  // the plugin's delivery of a report wakes a sub-agent for the caller its run already has
  const byPlugin = e.resume !== undefined && e.parentAgentId === undefined && reportSends.has(e.resume.agentId)
  const caller = typeof e.parentAgentId === 'string' && e.parentAgentId !== '' ? e.parentAgentId : null
  const parent = byPlugin ? ((await update($, spawnedAgents, cur => cur))[e.resume!.agentId]?.parent ?? null) : caller
  const description = typeof e.description === 'string' ? e.description : ''
  const run = e.resume !== undefined && parent !== null ? resumedRun(e.resume.agentId, e.tool_use_id) : null
  const resumed = run === null ? null : { run, owed: { to: parent, description, deliver: true, resumedBy: byPlugin ? 'plugin' : 'caller' } as const }
  // the plugin's own start of a structured brief's type (its Agent call's hook made it) carries the brief as its prompt, which the pacing claim, a designer's floor and the brief records read; beneath them its first message is the brief's message
  const started = await spawnGuard(env)(e, x => startOwing($, resumed, () => cardTypes.onSpawn(x, next)))
  if (started.deny === undefined) {
    // a start of the plugin's own: its first report is owed to the main conversation (the engine gives it no task), kept until it is told. Written before anything else here, so a sub-agent that ends at once finds it.
    // Whether the start has already reported is asked inside the write, the same step the report's own write takes, so a report that lands first (and may already be told) is never followed by a fresh entry.
    if (typeof started.agentId === 'string' && started.agentId !== '') {
      const agentId = started.agentId
      await update($, ownStartReports, cur => {
        const own = cardTypes.ownStart(e)
        return own === null ? cur : ownStartRecorded(cur, agentId, own)
      })
    }
    // the spawn's answer is the one place the new agent's id is known: its brief and what its finish notice needs are kept under it
    if (typeof started.agentId === 'string' && started.agentId !== '') {
      const agentId = started.agentId
      await update($, agentBriefs, cur => briefSpawned(cur, agentId, e.prompt))
      let evicted: string[] = []
      await update($, spawnedAgents, cur => {
        const spawned = spawnRecord({ description, background: e.background === true, direct: parent === null, parent, callId: e.tool_use_id }, e.resume !== undefined, cur[agentId])
        const after = spawnedAfter(cur, agentId, spawned)
        evicted = after.evicted
        return after.agents
      })
      // an evicted agent's entry is gone, so nothing could end its context later: it ends here, reported if its hold had passed the hold line
      await update($, agentBriefs, cur => briefsDropped(cur, evicted))
      for (const gone of evicted) {
        await noteRunEnded($, gone)
        await endAgentContext($, gone, false)
      }
      // a resume may raise no SubagentStart (Claude Code 2.1.358 raises one after this, older ones did not), so the agent counts as running again, and its activity row opens again, from here
      if (e.resume !== undefined && run !== null && !isUnreported(await update($, ownStartReports, cur => cur), run)) {
        // the run has reported already: it is over, and nothing would end it again
        await updateSpawned($, agentId, cur => ({ ...cur, runEnded: true }))
        await noteRunEnded($, agentId)
      } else if (e.resume !== undefined) {
        await noteRunningAgent($, agentId, true)
        detach($, '50 Arms activity report', reportSubagentStart($, { agent_id: agentId, agent_type: e.subagentType }))
      }
    }
  }
  passedStarts.delete(e.tool_use_id)
  return started
}

// the plugin's `dashboard_url` option, as the engine passed it to register (the last resort of blockedOrigin)
let dashboardOption: string | undefined

export const register: Register = (on, options) => {
  dashboardOption = optionDashboardUrl(options)
  on('session.start', onSessionStart)
  on('session.attach', onSessionAttach)
  on('session.end', onSessionEnd)
  // the engine's own conversation swapped (/resume, /clear, /branch, /btw, /rewind, a plan): the session's new id gets a root file
  on('session.load', onSessionLoad)
  on('command.run', { command: COMMAND }, onCommand)
  on('command.run', { command: CONNECT_COMMAND }, onConnectCommand)
  // the plugin ships the permission its own calls to its own server need (ownServerCheck, hooks/relay/refusal.ts)
  on('tool.check', async ($, e, next) => {
    // the screen-designer floor is judged on the Agent call itself: only here are its model and effort visible (the start hook is never given the effort). A structured brief's call is judged
    // in its own `tool.call` hook (`CardTypes.onAgentCall`) before its type is registered; the engine's check of the plugin's own start that follows carries no effort, so it is not judged again here
    if (isAgentTool(String(e.tool)) && !cardTypes.isOwnStart((e as any).input?.subagent_type)) {
      const refused = await designerCallCheck(pacingEnv($, null), (e as any).input, async card => (await readInstruction($, DESIGNER_PROFILE, { card })).hints, (e as any).agentId)
      if (refused !== null) return refused
    }
    return ownServerCheck(e, next)
  })
  on('tool.call', { tool: `mcp__${DESKTOP_SESSION_SERVER}__set_session_title` }, onModelSetTitle)
  on('tool.call', { tool: toolName('request_permission') }, onRequestPermission)
  // a sub-agent's move of the session (a connect, or a hold or leave of a plan) is refused before it is sent: by `session_connect` and by `50arms_api`
  on('tool.call', { tool: toolName('50arms_api') }, onApiCall)
  on('turn.start', onTurnStart)
  on('turn.complete', onTurnComplete)
  // an automatic compaction is held while the session is under the handshake; the agent's ready starts /compact itself (startReadyCompaction)
  on('classic.PreCompact', onPreCompact)
  // Claude Code's own automatic proposals (and the same compaction computed ahead of time) are judged per agent (a person's /compact and the plugin's own start are not matched: the classic gate answers them); each sub-agent's
  // last response is noted at `turn.step`
  on('session.compact', onSessionCompactSeen)
  on('session.compact', { trigger: /^(auto|precompute)$/ }, onSessionCompact)
  // every loop's requests: the main conversation's effort is readable nowhere else before its calls go out. A streamed chunk crossing into the plugin costs about 0.3 ms, far less than the time between two
  on('turn.step', noteStep)
  on('session.measure', onMeasure)
  // The card session's worktree check on an Edit, Write or NotebookEdit of the main conversation: the move is made and that one call is refused, naming where the session now stands, unless its path is already below the worktree
  // (its check on a sub-agent start is the first step of the one agent.spawn hook below: the engine refuses a second agent.spawn registration without a matcher)
  on('tool.call', { tool: /^(Edit|Write|NotebookEdit)$/ }, async ($, e, next) => {
    if (e.agentId !== undefined || raisedByPlugin(next.origin, e)) return next(e)
    const path = e.tool === 'NotebookEdit' ? (e as any).notebook_path : (e as any).file_path
    return editInPlace(checkEnv($, next.signal), typeof path === 'string' ? path : null, async () => next(e))
  }).catch(async ($, e, next) => {
    if (next.called || e.agentId !== undefined || raisedByPlugin(next.origin, e)) return next(e)
    return afterCheckFault($, e, next)
  })
  // a check that failed before the call ran refuses a sub-agent's call: an unjudged one could land on the person's tab
  on('tool.call', { tool: PANE_TOOLS }, ($, e, next) => guardPaneCall(paneGuardEnv($), e as any, subagentOf(e as any, next.origin), next)).catch(($, e, next) =>
    next.called || subagentOf(e as any, next.origin) === null ? next(e) : { deny: guardFailedRefusal(String(next.error.message ?? next.error.kind)) },
  )
  on('tool.call', { tool: 'EnterWorktree' }, onOwnMove)
  on('tool.call', { tool: 'ExitWorktree' }, onOwnMove)
  // The card session's worktree check on a sub-agent start comes FIRST, before usage pacing claims a slot: the move, and the repo's command that can run for minutes, are over before the claim (a claim lapses in 50 Arms after a
  // minute), and a start the check refuses never holds a slot. The engine refuses a second agent.spawn registration without a matcher, so the order is the order of the steps of this one hook, not of two registrations. A fault of the
  // check itself is judged by git and the record alone (`faultVerdict`) and never touches a start the check already passed on, whatever usage pacing then does.
  on('agent.spawn', async ($, e, next) => {
    if (!isCheckedStart(e)) return startAgent($, e, next)
    return startInPlace(checkEnv($, next.signal), e.prompt, () => {
      passedStarts.add(e.tool_use_id)
      return startAgent($, e, next)
    })
  }).catch(async ($, e, next) => {
    // the id is taken out here after a fault, so a start that threw is found as well as one that ran out of time
    const passed = passedStarts.delete(e.tool_use_id)
    if (next.called) return next(e)
    if (!passed && isCheckedStart(e)) {
      const verdict = await startFault(checkEnv($, next.signal), e.prompt, `the worktree check failed (${next.error.message ?? next.error.kind})`)
      if (!verdict.go) return { deny: verdict.deny }
    }
    // the plugin's own start of a structured brief's type is refused, never started on the brief as its first message; any other start goes on
    return cardTypes.onSpawnFailed(e, next)
  })
  // the Agent call of a start whose brief names an agent profile and a target: the hook registers the start's own type, starts the sub-agent itself and answers the call (the engine fixes the types a call may
  // start before its hook runs, so a type made here cannot be started by the call). The hook has a `.catch`: a throw or an overrun refuses such a start with its cause, and any other call goes on
  on('tool.call', { tool: 'Agent' }, ($, e, next) => cardTypes.onAgentCall(cardTypeEnv($), e as any, next)).catch(($, e, next) =>
    next.called ? next(e) : cardTypes.onAgentCallFailed(cardTypeEnv($), e as any, next.error, next),
  )
  // the registered types stay out of the model's list; a resume of an agent of one is offered
  on('agent.offer', async ($, e, next) => {
    const offered = cardTypes.offered(e.agent, e.agentId !== undefined)
    return offered === null ? next(e) : { isOffered: offered }
  })
  // the engine gives the plugin's own start no task, so a background sub-agent's report that the engine does not hand back reaches the orchestrator only as this hook delivers it; a foreground start's call is answered with it
  on('agent.report', async ($, e, next) => {
    const report = { agentId: e.agentId, subagentType: e.subagentType, status: e.status, text: e.text }
    const recorded = cardTypes.onReport(report)
    const agent = (await read($, spawnedAgents))[report.agentId]
    const waits = reportWaits(agent, report.status)
    // a run the main conversation resumed is told to it alone, whoever else waits for the sub-agent
    const isInTurn = agent?.direct === true ? () => false : await callersInTurn($)
    let first = false
    await update($, ownStartReports, cur => {
      // a report that came before the spawn hook wrote the owed record writes it first
      const received = ownReportReceived(cur[report.agentId] === undefined && recorded !== null ? ownStartRecorded(cur, report.agentId, recorded) : cur, report, waits, isInTurn)
      first = received.first
      return received.next
    })
    // the end of a later run is the engine's to tell, with a task notice: the main session's own start is finished by it (finishNoticeLabel), and a run another sub-agent resumed, whose notice goes to that sub-agent, by its report
    if (!waits && (first || (agent !== undefined && endsByReport(agent)))) {
      // the finish is recorded before the report is told, so the `Finished:` line rides with it: beside the same tool result in a running turn, on the report's own prompt in an idle session
      try {
        await finishBackgroundAgent($, report.agentId, agent)
      } catch (err: any) {
        $.ui.toast(`A sub-agent started by the plugin could not be ended: ${errMessage(err).slice(0, TOAST_ERROR_MAX)}`)
      }
    }
    if (first) detach($, 'Telling a sub-agent report', deliverOwnReports($))
    return next(e)
  })
  // A sub-agent's hand-back call delivers its report through the engine, which raises the report's `agent.report` inside the call. While it runs, the report of a start of the plugin's own waits for the call: once it
  // answers, the report is the engine's (delivered, or withheld by its review, which the plugin never tells around), so the plugin tells it nowhere; a call that fails delivered nothing, and the plugin tells the report as
  // before. The report's finish is recorded at its `agent.report` either way.
  on('tool.call', { tool: HANDBACK_TOOL }, async ($, e, next) => {
    const agentId = (e as { agentId?: unknown }).agentId
    if (typeof agentId !== 'string' || agentId === '') return next(e)
    await update($, ownStartReports, cur => ownHandbackStarted(cur, agentId))
    let answered = false
    try {
      const answer = await next(e)
      answered = true
      return answer
    } finally {
      await update($, ownStartReports, cur => ownHandbackEnded(cur, agentId, answered))
      detach($, 'Telling a sub-agent report', deliverOwnReports($))
    }
  })
  // a SendMessage resume is no spawn: the cards its text names are the resumed agent's, and the message waits for the agent's next model request or its resume. `session.send` is the SendMessage tool's own event: `to` is an agent id or name, `text` the message.
  on('session.send', async ($, e, next) => {
    if (typeof e.to === 'string' && e.to !== '') {
      const to = e.to
      await noteResume($, to, e.text)
      await updateSpawned($, to, messageQueued)
    }
    return next(e)
  })
  on('classic.SubagentStart', onSubagentStart)
  on('classic.PermissionRequest', onPermissionRequest)
  on('tool.run', onPromptRun)
  on('classic.PostToolUse', onPromptCallEnd)
  on('classic.PostToolUseFailure', onPromptCallEnd)
  on('classic.PermissionDenied', onPromptCallEnd)
  on('classic.Interrupt', onPromptInterrupt)
  on('classic.SubagentStop', onSubagentStop)
  on('classic.SessionStart', onClassicSessionStart)
  // the shells' ends
  on('classic.Stop', onReportStop)
  on('prompt.submit', onPromptStamp)
  on('tool.call', onToolStamp)
  // registered after onToolStamp, so it runs inside it (the engine nests one plugin's registrations in order, first outermost): a connect's answer is noted for the role key (`noteHeld`) before onToolStamp reads that key beside the result
  on('tool.call', { tool: toolName('session_connect') }, onConnectCall)
  on('tool.call', { tool: 'AskUserQuestion' }, onQuestionDialog)
  on('tool.call', { tool: 'ReadNotifications' }, onReadNotifications)
  // the last tool.call registration, so it runs innermost: the conversation every call to the plugin's server names. A fault before the call ran still sends it: the plugin's own call naming its
  // conversation, the model's own unchanged (never a change auto mode did not review)
  on('tool.call', { tool: PLATFORM_TOOLS }, onConversationStamp).catch(($, e, next) => (next.called || namedBeside(next.origin, e) ? next(e) : next(ownCallStamped(e, RUNS_ON_UNKNOWN))))
  on('classic.UserPromptSubmit', onPromptTitle)
  on('ui.render', { component: 'AbovePrompt' }, drawBand)
  on('ui.render', { component: 'SessionMode' }, drawSessionMode)
  on('ui.render', { component: 'AssistantMessage' }, drawAssistantMessage)
}

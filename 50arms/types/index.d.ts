// The plan this session is bound to, read from the session in the `GET /api/plans` answer (session.plan_id
// and session.plan_name); that read asks for one plan row only, so the label never depends on a list.
export type ConnectedPlan = {
  id: number
  ref: string
  name: string
  // The dashboard's public origin (`dashboard_url` on the GET /api/plans answer, e.g. `https://host` or
  // `http://localhost:5555`), with no path: every link to the plan, a card or a problem starts with it.
  dashboardUrl: string
}

// the team agent the session signs in as (GET /api/plans `session.agent`): its name.
export type SessionAgent = { name: string }

// the stand-alone card the session holds instead of a plan (`session.card_id` / `card_title`).
export type HeldCard = { id: string; title: string }

// The dashboard's card counts by status for one plan (`status_breakdown`); all six keys are required.
export type StatusBreakdown = {
  'In Progress': number
  ToDo: number
  Backlog: number
  Review: number
  Done: number
  Cancelled: number
}

// A card in the plan's in-progress bucket (not waiting on the operator): the plugin lists its id; the title
// is read by the compaction briefing (compactionBriefing in register.tsx).
export type InProgressRow = {
  id: string
  title: string
}

// the server's `sessionListenerAttached {attached, state, nextStep, starting, reason}`, less `attached` and `reason`. Only the exact
// state `healthy` is a working listener; `nextStep` is the server's own wording (null when it has none); `starting` is true
// exactly when the state is `unattached` inside the dashboard's start-up grace, which the dashboard calls normal.
export type ListenerStatus = { state: string; nextStep: string | null; starting: boolean }

// `signed-out`: the server is there but the session holds no dashboard key (lapsed, or never approved):
// the band says so and offers Sign in, never the server's agent-facing text.
// `key-revoked`: a person revoked the session's key (`revokedBy`): the band says so and offers NO
// Sign in, because a revoked agent must stop.
// `blocked`: auto permission mode's classifier refused the plugin's own dashboard call: the band says so and names the
// fix. `connected` is then the plan the model's own successful session_connect named, when it did one; nothing else of the plan is known.
export type PlanView = {
  // `loading` is both the first load (nothing known yet) and a connect answered with its numbers still pending (`connected` and `refreshedAt` set).
  phase: 'loading' | 'ready' | 'unreachable' | 'load-failed' | 'signed-out' | 'key-revoked' | 'blocked'
  // `unreachable`: the plugin's own MCP server is not connected (yet): the band says Disconnected and offers Sign in. The start-up model (hooks/plan/startup.ts), not the view, says whether that is a step not up yet (the band waits for the MCP tools) or one down at its deadline (Disconnected with the fix).
  // `load-failed`: any other failed load (an answer too large for the host, an error answer, one that cannot be read, a missed deadline): the band says so with the reason and offers no Sign in, since the session's key was never in question.
  error: string | null
  // the dashboard origin the band's links are built on: the one the plan list answered, else (a failed or signed-out load) the
  // last one this machine saw answered; null only while none has ever been seen.
  dashboardUrl: string | null
  connected: ConnectedPlan | null
  // the session's team agent, and the stand-alone card it holds (a session holds a plan or a card, never both); null when it holds none.
  agent: SessionAgent | null
  card: HeldCard | null
  // the held card's acceptance-criteria progress (criteria passing over all criteria, a whole percent); null with no card or a card with no criteria.
  cardPercent: number | null
  // the session signed in but holds no team agent, and the MCP's agent gate refuses its dashboard reads until one is held:
  // `agent_needed` (it proposes one), `agent_limit_reached` (the member's or team's cap on sessions signed in as an agent is full: the person ends another or raises the cap), `agent_not_held` (the agent was released; `session_connect` claims one again); null otherwise. The view is then `ready`.
  agentBlock: 'agent_needed' | 'agent_limit_reached' | 'agent_not_held' | null
  // Card counts by status of the connected plan; null when not connected.
  statusBreakdown: StatusBreakdown | null
  // The in-progress bucket's rows (a card in progress with an open problem sits in needs-you, not here).
  inProgress: InProgressRow[]
  // the plan cards waiting on a person (the plan read's `bucket_counts["needs-you"]`, the number its Needs You tab shows); a count of cards, never of problems.
  // null when the plan read gave no count (the band then shows none); `needsYouError` says why.
  needsYou: number | null
  needsYouError: string | null
  // whether the agent is in an unexpired or untimed pause (a pause on an event has no end time), read at each load; false when it is not paused,
  // its pause has expired, or the pause read gave no usable answer. The title's pause mark reads it.
  paused: boolean
  // what the pause waits on (its `waits_on`, e.g. `pacing` while a sub-agent slot is held back by usage pacing); null when not paused or the pause names none.
  pausedWaitsOn: string | null
  // what card ids in an assistant reply are linked with, read at refresh (never at draw time). It is its OWN state: a
  // failed read of it leaves the plan view `ready`, shows one toast, and replies are then drawn as written.
  // The event listener as GET /api/plans answers it (`sessionListenerAttached`): the server's health state and
  // its next step; null when the answer carries none (a session on no plan, or no session row).
  listener: ListenerStatus | null
  refreshedAt: string | null
  // the plan this session was on when it was signed out, for Sign in to ask for again; null when not known.
  resumePlan: number | null
  // who revoked the key, on a `key-revoked` view; null on every other.
  revokedBy: string | null
}

// Refresh coalescing: one load in flight, a forced refresh asked meanwhile (`again`) runs once more.
export type RefreshGate = {
  inFlight: boolean
  again: boolean
  at: number | null
}

// the pacing line's wire shapes (hooks/plan/pacing-line.ts).
export type PacingLevel = 'on_pace' | 'over_pace' | 'critical'
// The account's verdict for this session (the usage-pacing cache): `budget` null = no cap, 0 = start nothing new, n = most sub-agents at once.
// `reservedAgents` is the slots held for sessions 50 Arms woke (an offer, for 60 s), taken by no running agent yet; a claim from another session counts them as taken.
export type PacingVerdict = { level: PacingLevel; budget: number | null; resetsAt: string | null; mainAgents: number; subAgents: number; reservedAgents: number }

// a `request_permission` request the band counts until it is decided. No expiry clock (the claim decides it).
export type PermissionRequest = { url: string; code: string; publicId: string; permissions: string[] }
// a request in the plugin's list, with the engine's session id of the conversation that opened it (a /clear starts another one): only that conversation is told the decision.
export type WatchedPermissionRequest = PermissionRequest & { conversation: string }

// the main loop's turn as the delivery of an urgent event or a sub-agent's report needs it: whether a turn is running now, and the uuids the engine answered the appends of the notes
// with, for the notes appended into it that no main-loop tool result has carried yet (hooks/relay/delivery.ts). `asks`: for each of those notes that is an ask of the dispatch queue, by its
// uuid, the card it asks about (absent: none is). `shownReports`: for each of them that names a shown report, by its uuid, the dashboard path to POST once the note was shown (absent: none does).
export type TurnState = { isRunning: boolean; pending: string[]; asks?: Record<string, string>; shownReports?: Record<string, string> }

// the event relay's state, as the events warning (a toast on the change into it) is built from it. `streaming`: waiting on the server for events (or just
// delivered some); `retrying`: the last wait or delivery failed and the relay tries again on its own (`detail` is the cause);
// `stopped`: the server said the relay cannot go on (`detail` is its fix); `off`: no relay runs (not connected, signed out).
// `held`: Claude Code drops every prompt the plugin submits while a Stop stands, until the person sends the session a message; the relay keeps
// the events queued and retries, and the person is asked once (a toast and the band) to send a message.
export type RelayState = { phase: 'off' | 'streaming' | 'retrying' | 'held' | 'stopped'; planId: number | null; detail: string | null }

// a session waiting in its team's list of ready agents and rejoining after each job (hooks/ready/loop.ts); it runs from the session's sign-in to its sign-out, a person's Stop or a held bundle (DEC-4888). `joining`: signed in, not yet seen
// on the list; `waiting`: on the list; `working`: on a job, or waiting for 50 Arms to ask for and release the clear after it; `resetting`: clearing. `rejoining`: the report that the clear ran is owed. `told`: the last
// failure shown, so a failure that repeats every minute is shown once. `agentName`: the agent the row last showed, to tell a model on work when a claim hands another. `agentBlockTold`: the agent refusal state (`agent_needed`, `agent_limit_reached`) whose instruction the model was last told, so a retry meeting the same refusal tells nothing. `tasksHoldTold`: the release whose clear background tasks held when the model was told so, so it is told once per release. `agentsHold`: the release whose clear sub-agents hold, since when a look saw it held, and whether the model was told. When a job has ended is the dashboard's to say (its `ready_loop`), never the plugin's.
// a job of the loop as the dashboard names it (`ready_loop.job`)
export type ReadyJob = { kind: 'plan'; id: number } | { kind: 'card'; id: string } | { kind: 'job'; queue_item_id: number } | { kind: 'behavior_policy'; id: string } | { kind: 'behavior_policy_group'; id: string } | { kind: 'docs_merge'; accept_id: number }
// the permission prompts open now (an agent context, the tool, the epoch ms it opened), what the last report said, the newest report time, the report 50 Arms is still owed and its failed sends (hooks/permission/prompts.ts).
export type PromptState = { open: { key: string; tool: string; at: number }[]; wanted: { since: number | null } | null; lastAt: number; pending: { openSince: number | null; reportedAt: number } | null; tries: number }

// what the session's person typed last, as 50 Arms is still owed it (null: it has it), which message that is, whether the person was told it has not arrived, its failed sends, and the copy kept in $.store for the session's next process (hooks/reports/person-message.ts).
export type PersonReport = { owed: 'ready' | 'other' | null; seq: number; told: boolean; tries: number; saved: 'ready' | 'other' | null }

// when the person last wrote (epoch ms; `never`: looked up, they never did; `lost`: no longer to be found; null: not looked up), whether the running turn answers a message of theirs, whether one waits to start the next turn, and the words of each one submitted over a running turn (hooks/reports/question-asked.ts).
export type PersonPresence = { wroteAt: number | 'never' | 'lost' | null; answers: boolean; next: boolean; queued: string[] }

// the session's newest turn activity: the word 50 Arms has not taken yet (`owed`, null once it has), when the newest word began (epoch ms, null before the first; the next one begins strictly later), how many tries failed, and whether the person was told of one. The shared core's `TurnReport` (hooks/worker-core.ts), written out here because Claude Code refuses a contract that imports.
export type TurnReport = { owed: 'idle' | 'in_turn' | 'compacting' | null; since: number | null; tries: number; told: boolean }

export type ReadyLoop = { phase: 'joining' | 'waiting' | 'working' | 'resetting'; rejoining: boolean; told: string | null; agentName: string | null; agentBlockTold: string | null; tasksHoldTold: string | null; agentsHold: { releaseId: string; since: number; told: boolean } | null }

// what a background task's start leaves, for the line that names it while it holds the ready loop's clear and for whether it still counts as running work when an idle nudge is judged: its call's redacted description (null: it gave none) and when it started (epoch ms)
export type ShellStart = { label: string | null; startedAt: number }

// the last time stamp handed to the model: when (epoch ms) and which local day (YYYYMMDD) it was; null before the first.
export type StampState = { at: number; day: string } | null

// the disk notice last handed to each agent (the main thread is 'main', a sub-agent its id): its text and when (epoch ms). An agent with nothing to be told has no entry.
export type DiskTold = Record<string, { text: string; at: number }>
// what a disk measurement found: the plugin's own fault lines, the open maintenance window (its ISO time and reason) and the free space against its floor (each amount as the notice shows it; `hardMinimum` only when free space is under it too). Every sentence told of the window and the low disk is the bundle's.
export type DiskFacts = { floor: string[]; window: { openedAt: string; reason: string } | null; low: { free: string; floor: string; hardMinimum: string | null } | null }
// the last disk measurement: its facts and when (epoch ms); null before the first or after a session start.
export type DiskMeasured = { facts: DiskFacts; freeBytes: number | null; at: number } | null
// where the machine's Windows home is, resolved once per session (a failure is kept too, so a stalled interop call is never retried per tool call).
export type DiskHome = { home: string } | { fault: string } | null

// the dashboard's app version as its answers last carried it (`app_version`, null before the first), and the `<dashboard version>\n<cwd>` pair whose checkout was last compared (null: none yet).
// A pair is compared once, so the rebase line is told once per version gap; a session start clears `checked` (the conversation lost what it was told).
export type AppVersionState = { dashboard: string | null; checked: string | null }

// a session start the model has not yet been told about: SessionStart records it (the engine has not bound the session yet, so it
// cannot call the MCP), and the next prompt.submit or main-loop tool.call result consumes it.
// who is compacting. `main` is the epoch ms of the main agent's compaction proposal (null: none); `agents` has one entry per sub-agent (bare id), `at` its proposal's time, or its
// compaction's finish once `done`, and `done` is true once its compaction finished and its own briefing waits for its next tool result.
export type CompactingState = { main: number | null; agents: Record<string, { at: number; done: boolean }> }

// The moments of a session at which the plugin reads its role together with what the session is told then: its start (or its sign-in after one), a resume, a compaction and a clear.
export type SessionMoment = 'start' | 'resume' | 'compaction' | 'clear'

// One occurrence of a moment: `momentId` names it on every read of it (its retries, and a start read again after its delivery was refused), so the dashboard records its texts once and answers a repeated read with the same texts.
export type MomentAt = { moment: SessionMoment; momentId: string }

// `loopReset`: the ready-agent loop's own /clear, whose fresh conversation is told the start text as a new session is.
// `compactionClear`: a /clear the plugin ran for a session that still held work (a compaction by clear, a natural-break clear): told the same, then the resume briefing. `reconnect`: what it held, to reconnect it to when the clear left it unconnected.
// `momentId`: the id of this start's occurrence of its moment, minted where the start is made and kept while it is taken and put back.
// `startsTurn`: it arrived while no turn ran, after a compaction or the plugin's own clear, so no hook comes to carry it: the plugin tells it in a prompt of its own, also when a reload of the module cut that off.
export type PendingStart = { sessionId: string; source: string; transcriptPath: string | null; predecessorId: string | null; momentId: string; loopReset?: true; compactionClear?: true; reconnect?: string[]; startsTurn?: true } | null

// What one call won of the role key the main conversation holds: the role and the card's policy parts, each on its own (a connect reply can tell the role and leave the parts out). `key`: what their marks (`roleTold`, `partsTold`) were set to.
export type RoleClaim = { key: string; role: boolean; parts: boolean }

// One hook's try at telling a moment, or the role outside one, kept from the write that takes it until the hook's last write. `start`: the waiting start it was taken from, null for one taken from the owed moments: an undelivered one goes back there. `at`: the
// occurrence (null for the role outside a moment). `marked`: what telling it changed in this value, so it can be taken back (the role's marks, the told list before and after, whether the list was still to be emptied), and the role's delivery
// reports, queued once the hook delivers; null until it was told. `holds`: the role key of the newest connect since it was taken, null when there was none: the hook's own reads of the state do not see what another hook wrote meanwhile.
export type MomentTry = { id: string; at: MomentAt | null; start: PendingStart; holds: string | null; marked: { claim: RoleClaim | null; emptied: boolean; before: Told; after: Told; reports: Item[] } | null }

// what the reports remember between events: what this session reported opening and still owes a close. `agents`: by activity id
// (`agent-<id>`), each running sub-agent whose start was posted, with the time (epoch ms) of its last post (the start or a liveness
// re-post); its finish removes it. `shells`: the background task ids of the shells whose start was posted and that no Stop has closed yet.
// `planId`: the plan the session was on when the
// latest of them opened, null when nothing is open: a move to another plan closes what was opened under this one first.
export type ReportState = { agents: Record<string, number>; shells: string[]; planId: number | null }

// a plan event the relay has taken from the server and not yet delivered to the session, kept in $.state so a reload of the hook module (which
// empties the module's own outbox) finds it again. The server drops every event at or below the cursor a poll presents, so this copy is the only one.
// It is listed only while it is NOT delivered: from being taken until `$.prompt.submit` (or the note append) is called for it, and again when the
// session refused it. `again`: it was delivered once at its call (its cursor is stored, maybe behind later ones), so issuing it again stores no cursor.
// `acks`: the events the record asks the session to acknowledge (empty for most records); required, so an entry without it is not in the stored shape and is a fault when it is read back (fromPending).
// `idleOnly`: the record is meant only for an idle session (written only when it is, like `again`).
// `askCard`: the card the record offers the session (only on an ask of the dispatch queue).
// `shownReport`: the dashboard path to POST once the record was shown to the session (only on a record that names one).
export type PendingEvent = { planId: number | null; cursor: string; text: string; urgent: boolean; idleOnly?: true; acks: AckRef[]; askCard?: string; shownReport?: string; again?: true }

// one event the dashboard needs the session to acknowledge; `attempt` is how many times it has been sent (1 = the first send).
export type AckRef = { eventId: number; attempt: number }

// the acknowledgement-requiring events this module has issued and no acknowledgement has confirmed yet, as [event id, attempt] pairs oldest first, capped (ACK_IN_FLIGHT_MAX).
export type AckInFlight = [number, number][]

// ---- the policy bundle's state (hooks/bundle/*, hooks/context/record.ts): a contract file holds every shape the plugin keeps in `$.state`, and the hooks modules re-export the ones they used to define ----

export type Frequency = 'every' | 'once_per_session' | 'once_per_card_per_session'

export type BundleRule = { ref: string; content_hash: string }

export type BundleSection = { label: string; kind: string; text: string; chars: number; rules: BundleRule[]; slots: string[] }

export type BundleAttachment = { attachment_id: number; mechanism: string; frequency: Frequency; matcher: Record<string, string> | null; section_ids: string[] }

export type BundleMechanism = { mechanism: string; cap: number | null; over_cap_pointer: string | null }

export type BundleComputed = { key: string; mechanism: string; frequency: Frequency; text: string; chars: number; rules: BundleRule[] }

export type BundleEvent = { event: string; matchers: string[]; hook_slots: string[]; mechanism_keys: string[]; attachments: BundleAttachment[]; computed: BundleComputed[]; reads: BundleReadSpec[] }

// a call-time read the bundle names for an event: the GET route that answers it, and the mechanism that delivers its `computed`
export type BundleReadSpec = { key: string; path: string; mechanism: string }

// each section and each mechanism is listed once: an event names its mechanisms by key and an attachment its sections by id
export type Bundle = { version: string; min_plugin_version: string; floor_lines_plugin_version: string | null; sections: Record<string, BundleSection>; mechanisms: BundleMechanism[]; events: BundleEvent[] }

export type Held = { bundle: Bundle; confirmedAt: number }

// What an agent context (the main conversation, or a sub-agent by its id) was already told: `told[key]` lists the cards a once-only text was told under (`''` for no card). A compaction or clear of the context empties it.
export type Told = Record<string, string[]>

export type FloorReason = 'signed_out' | 'unconfirmed' | 'loading' | 'dashboard_unreachable' | 'fetch_failed' | 'plugin_outdated' | 'key_revoked' | 'relay_broken' | 'classifier_refused' | 'stale_mcp'

// Why an agent context has no current bundle (a hold's reason): every floor reason but signed out, which holds nothing, and unconfirmed and loading, which are told in the first phase of every hold.
export type HoldReason = Exclude<FloorReason, 'signed_out' | 'unconfirmed' | 'loading'>

// A hold: since when (epoch ms, the first failure of this context's run of failures), why, and what its report needs.
// a plugin event whose delivery failed and that no start event owes: told again, with the same matchers and slots, at the context's next tool call
export type Retell = { event: string; matchers: Record<string, string>; extra: Record<string, string>; mechanisms: string[] | null }

// a start event that fired while its context had no bundle, with the matcher fields and slots its hook saw (a sub-agent's type and id): told as that start was seen once a bundle arrives
export type OwedEvent = { event: string; matchers: Record<string, string>; extra: Record<string, string> }

export type Hold = {
  reason: HoldReason
  detail: string
  values: Record<string, string>
  since: number
  startedAt: string
  // where the report of this hold stands: not sent, sent still running, or sent with its end
  reported: 'none' | 'open' | 'ended'
  // set when the hold was placed for a text that could not be delivered while the bundle was current (a failed fetch of the requested endpoints, a file that could not be written, a shape error found while deciding): a bundle answer does not end it, only the delivery of the text it owes does
  undelivered?: true
  // the events of this context that failed to be delivered and are not owed (a tool or sub-agent stop text): told again at its next tool call, and the hold ends only when none is left
  retell?: Retell[]
  // the line this context was last told (the unconfirmed line while it is owed nothing, the loading line while it is owed texts, then the hold line): each is told once, beside a tool result, never as a refusal
  noticed?: 'unconfirmed' | 'loading' | 'held'
}

export type Holds = Record<string, Hold>

export type ReportWhat = 'delivery report' | 'hold report' | 'report_failed report' | 'text_sizes report' | 'floor send'

export type Item = Record<string, unknown>

export type Entry = {
  id: number
  what: ReportWhat
  // `reports`: one item for the behavior-events route; `floor`: the whole floor body for the plugin-floor route
  route: 'reports' | 'floor'
  item: Item
  // the agent context the report concerns (told once if it fails loudly); null for one that concerns none
  context: string | null
  failures: number
  nextAt: number
}

export type Queue = {
  next: number
  entries: Entry[]
  // the failure the band shows (the newest loud failure), null while none has failed loudly since the last report sent
  failed: string | null
  // the contexts already told of that failure, so each is told once per failure
  told: string[]
}

// An entry a hook adds to the model's context. `role` marks an entry of the session's role or of the card's policy parts: those are the texts big enough to need a delivery of their own. `lead` marks what was counted told before the call it is told beside
// ran (a loading or hold line, an owed text that arrived), which leads a tool result. `tryId` names the try that told it (MomentTry).
export type ContextItem = { text: string; role: boolean; lead?: boolean; tryId?: string }

export type Behavior = {
  // the bundle held, with when an answer last confirmed it; null before the first fetch
  held: Held | null
  // by agent context (`main` or a sub-agent's id): what a once-only text was already told under
  told: Record<string, Told>
  // by agent context: the contexts that have no current bundle
  holds: Holds
  // by agent context: the start events that fired while it had no bundle, in the order they fired, each as its hook saw it; delivered once a bundle arrives
  owed: Record<string, OwedEvent[]>
  // the main conversation's moments whose texts could not be read yet, in the order they came, each with its occurrence's id: read again (with that id) and told once a read answers
  owedMoments: MomentAt[]
  // the session start waiting for the next prompt or main-loop tool result, which takes it (see PendingStart); null when none waits
  pendingStart: PendingStart
  // the moments hooks are telling now, each with what its hook changed for it (see MomentTry)
  telling: MomentTry[]
  // by agent context: the entries a hook could not fit within what one delivery carries, or left for the next hook: told, in order and whole, by that context's next hook (see hooks/bundle/fit.ts)
  kept: Record<string, ContextItem[]>
  // how often the main conversation was replaced (a compaction, a clear, a resume): a hook that began in an earlier one takes, marks and delivers nothing in this one (hooks/bundle/state.ts `isHeard`)
  conversation: number
  // the main conversation was replaced and no moment has been told since: telling the next one starts its told list again
  emptied: boolean
  // the reports kept to send, and the failure the band shows
  queue: Queue
  // the floor send failed loudly in this session: it is not started again
  floorLoud: boolean
  // the role the main conversation was last told (`session.bind`): `plan:<id>`, `card:<id>` or `none`; null before it was told one, after a read of it that failed and after each compaction or clear of the conversation
  roleTold: string | null
  // the same key for the card's policy parts: told with the role, or alone when a connect reply carried the role and left the parts out; null before they were told, after a read of them that failed and after each compaction or clear
  partsTold: string | null
}

// a sub-agent that finished and whose finish the main session has not been told yet: its id (the `sub_agent_id` slot of the bundle's `subagent.stop` texts) and the label the `Finished:` line names it by
export type FinishedAgent = { id: string; label: string }

// The in-place update of a desktop session onto a new version (hooks/update/session-update.ts): its steps, in order, as the dashboard's progress route names them.
export type UpdateStep = 'update' | 'waiting' | 'server' | 'compact' | 'done'

// What the session held when its server's step began: its team agent and its plan or card, as its own row (`GET /api/plan-sessions/me`) names them. The check after the end compares the row with it.
export type UpdateHold = { agentId: number | null; planId: number | null; cardId: string | null }

// Why an update failed, as 50 Arms hears it (`failed` of the progress route): a code of its closed set, three of them with the failed program's exit status. `unknown` is a fault that fits none.
export type UpdateFailureReport =
  | 'install_failed'
  | `install_failed:${number}`
  | 'plugin_not_loaded'
  | 'version_not_published'
  | 'server_start_failed'
  | `server_start_failed:${number}`
  | 'server_not_replaced'
  | `server_not_replaced:${number}`
  | 'server_not_current'
  | 'compaction_failed'
  | 'unknown'

// A failed step: the code 50 Arms gets, and in words what went wrong, which can quote a program's output and is told in the session only.
export type StepFailure = { report: UpdateFailureReport; reason: string }

// One update: the release that started it (`release` names it once, by the floors the session must reach), the last step reached and why it failed (`failed`, null while it has not),
// what the install got (`installed`), the platform MCP version the session must reach (`minimum`, from its row), whether a task of this module instance is working on the step now (`busy`: a
// reload empties the task, never this flag, so a module that loads and finds it set knows the step was cut off), the hold read before the server's step (`before`), and, once the
// compaction or clear was started, the engine's session id then (`idBefore`: a changed id proves a clear).
export type UpdateRun = {
  release: string
  step: UpdateStep
  failed: StepFailure | null
  // null until the install of step `update` ended
  installed: { platform_mcp: string | null; plugin: string | null } | null
  // how often the desktop app was asked again to load the plugin version installed, and when last (epoch ms); null before the first ask. Kept here, not in a module: each ask
  // reloads the module. An ask for another version starts the count over
  load: { version: string; asks: number; askedAt: number } | null
  // how often in a row the step failed (an install; a server step or a compaction whose failure the silent server left unjudged), and when the session makes the next try by itself (epoch ms;
  // null when none is to come); null before the first failure. Kept here, not in a module: the install of another session reloads the module
  retry: { tries: number; at: number | null } | null
  // the last compaction or clear a ready started while the update waited or its server step had failed: what was installed then, and when (epoch ms); null before
  tried: { installed: UpdateRun['installed']; at: number } | null
  // since when (epoch ms) the report of where the run stands is owed, written with the state itself: that it waits, which makes the dashboard order the compaction, or that its step failed
  // with no try left. Null once the dashboard took it; until then it is sent again, also after a reload
  unreported: number | null
  minimum: string | null
  busy: boolean
  before: UpdateHold | null
  idBefore: string | null
  // what the ready chose: Claude Code's own /compact, or a /clear (the agent's `clear: true`, or the ready list's); a reload that cuts the server step off starts it.
  // 'hooked': a compaction Claude Code or the person started, held by the `session.compact` hook: the plugin starts none for it, also after a reload
  how: 'compact' | 'clear' | 'hooked' | null
  // whether the compaction or clear of step `compact` was started: a reload that finds it not started starts it
  acted: boolean
  // what that compaction came back with (null until it has): kept here, not in a module, so a reload while it runs still judges the step by it
  compacted: { ok: boolean; reason: string | null } | null
}

// A release the plugin acts on for a compaction or the clear the agent chose: its id, when it expires (epoch ms) and what it runs. The shared core's `ReadyRelease`, written out here for the same reason as `TurnReport`.
export type ReadyRelease = { releaseId: string; untilMs: number; mode: 'compact' | 'clear' }

// The release the plugin claimed to start a compaction or clear with, what it starts, and whether that was started: a reload in between finds it owed and starts it.
export type ClaimedRelease = { releaseId: string; how: 'compact' | 'clear'; started: boolean }

// The event relay stopped because the session's platform MCP server is below the dashboard's event stream floor: the server's own detail and fix, and whether the agent was told something for it.
export type OutdatedStop = { detail: string; fix: string; told: boolean }

// A connected machine as 50 Arms names it to the plugin: its page's address, and the sign-ins of its client (null once it has none).
export type ComputerMachine = { id: string; name: string; url: string; client: { signed_in: boolean | null } | null }

export type ComputerProblem = 'no-docker' | 'docker-stopped' | 'docker-refused' | 'ended' | 'denied' | 'failed' | 'error'

// The request of `/50arms connect` to connect this computer, from the first Docker look to its end; `closed`: the person closed the band, so nothing of it is drawn.
// `attempt` names one request, so a late answer of an earlier one changes nothing. `secret` is the request's own secret: it lives here and nowhere else.
export type ComputerConnect = { attempt: string; closed: boolean } & (
  // looking for Docker and asking 50 Arms
  | { step: 'asking' }
  | { step: 'confirm'; secret: string; url: string; code: string; pollMs: number; expiresAt: number; docker: string }
  // the person confirmed; `started`: the client's container was made
  | { step: 'starting'; secret: string; pollMs: number; docker: string; started: boolean }
  // `already`: the computer was connected before, so there is no request to claim and `ask` is sent again for the sign-in; `until`: when the sign-in is no longer looked for; `goneAt`: when the part leaves the band (set once somebody has signed in)
  | { step: 'connected'; secret: string; pollMs: number; already: boolean; ask: Record<string, unknown> | null; machine: ComputerMachine | null; until: number; goneAt: number | null }
  | { step: 'problem'; problem: ComputerProblem; why: string | null }
)

declare module 'claude-code' {
  interface PluginState {
    '50arms': {
      view: PlanView
      gate: RefreshGate
      // The band is hidden for the session (the footer button or /50arms-plan brings it back). Its own atom: refresh
      // replaces `view` whole, so a flag inside it would be reset by every refresh.
      dismissed: boolean
      // keys of the writes under way (config busyKey): one per connect, disconnect or sign-in
      busy: string[]
      // The session's title as the app last reported it, passed to `session_connect`.
      title: string | null
      // the open (or ended) request of `/50arms connect`, drawn by the band; null with none
      computerConnect: ComputerConnect | null
      // the sign-in request waiting for the person (its approval link and confirm code), drawn by the band; null when none.
      signInRequest: { url: string; code: string } | null
      // when the window of a completed sign-in ends (epoch ms): until then a session whose tool list lacks the dashboard tools is not read as signed out; null when no window is open.
      signInDueUntil: number | null
      // the machine's registration while the person has not accepted it (the band draws its link and claim code); `noted`: the model was told to send the person to it
      machineRegistration: { url: string; code: string; noted: boolean } | null
      // the plan the model's own successful session_connect named, for the blocked view
      modelPlan: { id: number; name: string } | null
      // the model's undecided permission requests, oldest first.
      permissionRequests: WatchedPermissionRequest[]
      // the MAIN session's transcript path, as the classic events last carried it (`transcript_path`): the plan event wait carries it.
      transcript: string | null
      // the failure text of the last usage report to 50 Arms, null while reports are accepted (a repeat is toasted once).
      usageError: string | null
      // when the last API response arrived (epoch ms): the age of the usage figure. null until one has.
      measuredAt: number | null
      // the event relay's state (see RelayState): the events warning is built from it when it is not streaming; the band draws none of it.
      relay: RelayState
      // the events warning last toasted (null: none), so its reason is told once per transition
      eventsWarned: string | null
      // the main loop's turn as the delivery of an urgent event needs it (see TurnState).
      turn: TurnState
      // the session's place in the ready-agent loop (see ReadyLoop); null when it is not in it
      readyLoop: ReadyLoop | null
      // the background shells the session started and the engine still lists as running: the ready loop's clear waits for them
      readyShells: string[]
      // how each of those shells started, by its task id, for the text that names the ones holding the clear
      shellStarts: Record<string, ShellStart>
      // the last time stamp handed to the model (see StampState): the next one counts its +delta and its date from it.
      lastStamp: StampState
      // the sub-agents that finished and whose finish the main session has not been told yet: it rides the main loop's next tool result or prompt, one text however many finished.
      finishedAgentRecords: FinishedAgent[]
      // what the plugin owes the main conversation for a start of its own, by the started sub-agent's id, and the sub-agent that resumed another with a message, by that run (`resumedRun`): the caller (null: the main conversation), the description, whether its report is told (a background start whose report the engine did not hand back), the notice once the report arrived, `handback` while the sub-agent's hand-back call runs, and `resumedBy` for a resumed run (the caller's message, or the plugin's own delivery of a report), `inTurn` while its report is held in the caller's turn; an entry goes only when the notice is told or the engine delivered it (see hooks/builder/card-type.ts).
      ownStartReports: Record<string, { to: string | null; description: string; deliver: boolean; notice: string | null; handback?: true; resumedBy?: 'caller' | 'plugin'; inTurn?: true }>
      // the disk notice last told to each agent (see DiskTold), so a tool call repeats it only on a change or after a few minutes.
      diskTold: DiskTold
      // the last disk measurement (see DiskMeasured), reused by tool calls for a minute.
      diskFacts: DiskMeasured
      // the machine's Windows home, resolved once per session (see DiskHome).
      diskHome: DiskHome
      // the dashboard's app version and the last checkout comparison (see AppVersionState).
      appVersion: AppVersionState
      // the mantra this conversation is still owed: its start found the session without a usable key (see giveOwedMantra).
      mantraOwed: boolean
      // the id of the session a /clear just ended (session.end), until the start of the session that replaced it takes it.
      endedSession: string | null
      // the id the session's MCP server runs under at its start (set once): the id the engine answers until a /clear changes it, so no lookup is needed while they agree.
      bootEngineId: string | null
      // the MCP server's own session id by the engine's id, once the dashboard's row named it, or when and why asking failed (retried after a wait).
      mcpIds: Record<string, { id: string } | { failedAt: number; fault: string | null }>
      // the desktop app hosts this session (the keepalive's gate): raised at a session start that lists the desktop or whose CLAUDE_CODE_ENTRYPOINT is claude-desktop, and at any desktop
      // attach, never cleared, and kept by a reload of the hooks module, whose own variables start over.
      desktopHosted: boolean
      // when the keepalive's current idle period began (epoch ms); null while no plan is followed. A reload of the hooks module resumes from it.
      idleSince: number | null
      // the person was told, once, that the desktop's Browser pane is not reachable from the plugin (the plan tab is not kept open).
      browserMissingTold: boolean
      // the session start-up record (hooks/plan/startup.ts `StartupState`): when it began, the steps waited on, the ones down at their deadline, and whether every step has been up once.
      startup: { startedAt: number | null; waiting: Array<"mcp" | "session" | "dashboard" | "sign-in">; failed: Array<"mcp" | "session" | "dashboard">; over: boolean }
      // the percent CLAUDE_AUTOCOMPACT_PCT_OVERRIDE holds because the plugin armed it for the sub-agents (null: it armed none); the variable lives in the process, so a reload keeps both.
      armedPercent: number | null
      // this host runs `session.compact` (raised by its first event). One of two inputs to `hostRunsSessionCompact` (the other: the engine release, `engineCompact`): when it holds, the classic PreCompact gate leaves automatic proposals to `session.compact`, and the sub-agents' percent is armed.
      sessionCompactSeen: boolean
      // what the engine's release says about `session.compact`, read once per process: 'unread' until first asked, then 'runs' (a release from 2.1.299), 'older', or 'unreadable' (the call threw or named no release).
      engineCompact: 'unread' | 'runs' | 'older' | 'unreadable'
      // the release the plugin claimed to start a compaction with (one compare-and-set, so a ready starts once)
      claimedRelease: ClaimedRelease | null
      // a compaction clear is running, so the clear start it raises resumes the cleared conversation (carried across the clear; a reload keeps it).
      compactionClear: string[] | null
      // this process has already seen a session start; a /clear carries it, so only a new process's first start reads as one.
      startSeen: boolean
      // who is compacting, one entry per agent (see CompactingState).
      compacting: CompactingState
      // the plugin ran its own /compact and its `session.compact` event has not arrived yet
      ownCompactQueued: boolean
      // the reports' memory (see ReportState).
      reports: ReportState
      // the newest turn activity and whether 50 Arms still owes taking it (see TurnReport); a module reload keeps it.
      turnReport: TurnReport
      // the relay's undelivered events, in the order the server sent them (see PendingEvent).
      relayOutbox: PendingEvent[]
      // the shown reports 50 Arms has not taken yet, by their dashboard paths, oldest first (hooks/reports/shown.ts); a module reload keeps them.
      shownReportsOwed: string[]
      // the newest record meant only for an idle session, taken from the stream and held until the session has stayed idle for a whole wait of the relay (null: none); a newer one replaces it.
      // `holds` is what the session held as it came (the role key: `card:<id>`, `plan:<id>` or `none`); it is submitted only while the session's row still holds the same.
      // `countsFrom` (epoch ms): a call the session makes from then on is sure to be counted by the dashboard after it decided this record, so it outdates the record, which is dropped.
      // `shownReport`: the dashboard path to POST once this record was shown to the session (absent: it names none); a dropped record makes no report.
      heldNudge: { planId: number | null; text: string; holds: string; countsFrom: number; shownReport?: string } | null
      // the newest ask of the dispatch queue to this ready agent, taken from the stream and held until the session is idle (null: none); it is submitted only while 50 Arms still names `card` as the session's standing ask.
      heldAsk: { planId: number | null; cursor: string; text: string; card: string } | null
      // when (epoch ms) the session or a sub-agent of it last called 50 Arms, the plugin's own calls left out (null: no call yet).
      lastModelCallAt: number | null
      // the events issued to the session whose acknowledgement call has not succeeded yet (see AckInFlight): the relay drops a re-send of one the session already holds while its turn runs.
      ackInFlight: AckInFlight
      // the worktree failures of a connected fix job already told to the model, one entry per job and error (the newest few): an identical failure of the same job at its next connect adds no line to its answer.
      jobFailuresTold: { item_id: number | null; error: string }[]
      // the card the dashboard last answered the session holds, a fix job's own worktree, the card's worktree by its path, another folder the worktree check settled on, what its last decision did and whether the card's work is over (see CardWorktree in hooks/builder/worktree.ts); null when it holds none.
      cardWorktree: { card: string; job: string | null; tree: string | null; stays: string | null; last: 'refused' | 'shut' | 'moved' | null; ended: boolean } | null
      // the session's cards beside the held one, each with a record like it: claimed with a pickup, or a fix job accepted (see `besideWith` in hooks/builder/worktree.ts).
      cardsBeside: { card: string; job: string | null; tree: string | null; stays: string | null; last: 'refused' | 'shut' | 'moved' | null; ended: boolean }[]
      // the cards the session let go of and whose place it has not been taken out of yet: a card let go in the middle of a turn is left when that turn ends (see `leaveOwed` in hooks/register.tsx).
      leavesOwed: { card: string; job: string | null; tree: string | null; stays: string | null; last: 'refused' | 'shut' | 'moved' | null; ended: boolean }[]
      // the ids of this session's sub-agents running now (a start or a resume adds, the end of the run removes: a background one's is not each turn's end, see `outlivesTurn` in hooks/context/record.ts); the title shows the hammer mark while it is non-empty.
      runningAgents: string[]
      // the list of its live sub-agents a new process still owes 50 Arms: when the process started (epoch ms), how many tries failed and whether the person was told of one (see hooks/reports/activity.ts); null once 50 Arms took it.
      liveAgentsReport: { processStartedAt: number; tries: number; told: boolean } | null
      // the id of the session whose text sizes were measured for 50 Arms (see hooks/reports/text-sizes.ts); null before the first.
      textSizesOf: string | null
      // the permission prompts open now and the report of them 50 Arms is still owed (see hooks/permission/prompts.ts); a module reload keeps an unsent report.
      permissionPrompts: PromptState
      // the report of what the person typed last that 50 Arms is still owed (see hooks/reports/person-message.ts); a module reload keeps it.
      personReport: PersonReport
      // the texts 50 Arms answered such reports with that no message has carried to the model yet, oldest first (see hooks/reports/person-message.ts).
      personContexts: string[]
      // when the person last wrote and whether the running turn answers them, for the report of a question the agent asks (see hooks/reports/question-asked.ts).
      personPresence: PersonPresence
      // the card-shaped refs each sub-agent was briefed on (`UTF-8` is one too), by agent id, and those of its latest SendMessage (see hooks/reports/briefs.ts).
      agentBriefs: { byAgent: Record<string, string[]>; resumed?: Record<string, string[]> }
      // what the plugin kept of each sub-agent at its spawn (description, background, spawned by the main loop, its parent agent) and of its current run (a SendMessage it has not taken, whether the run's end was handled, whether its last stop left work of its own running, the call that began it, and for a resumed run the calls of the runs before it and whether it has ended a turn), by agent id, the newest 200 (see hooks/context/record.ts).
      spawnedAgents: Record<string, { description: string; background: boolean; direct: boolean; parent: string | null; messageWaiting: boolean; runEnded: boolean; ownWorkLeft: boolean; callId: string; resumed?: { earlierCalls: string[]; hasStopped: boolean } }>
      // the policy bundle's state: the bundle held, what each agent context was told, the holds, the owed start events and the report queue (see hooks/bundle/state.ts).
      behavior: Behavior
      // what the session holds, for the role, as the last accepted connect that changed it named it, with the token of that connect; null once a ready load that began after it lands.
      connectHeld: { key: string; token: string } | null
      // this session's update onto a new version, once a release below the floor started one (hooks/update/session-update.ts); null before. Kept across a module reload, so a reload in the middle of a step finds it and fails or goes on from it.
      sessionUpdate: UpdateRun | null
      // set when the relay stopped for a platform MCP server below the event stream's floor (hooks/update/session-update.ts, UPDATE_READY_EVENT); null before. `told`: the update-ready notice (or, after a failed install, the stop's own words) was claimed since the stop or the last main-loop turn began.
      outdatedStop: OutdatedStop | null
      // the release the dashboard issued in the answer to the agent's own ready call, the only carrier of it for a session with no compaction handshake or whose relay stopped; null when none waits.
      heldRelease: ReadyRelease | null
      // the Browser pane tabs sub-agents opened: the pane's generation as its last answer named it, and the sub-agent that opened each tab, by tab id (see hooks/relay/browser-guard.ts).
      browserTabs: { generation: string | null; owners: Record<string, string> }
    }
  }
}

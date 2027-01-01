---
id: topic.plan-event-relay
type: Topic
title: "The plan event relay: how it starts, the outbox and the order events are delivered in, acknowledgement dedupe, the stall watch, idle-only nudges, failures that retry or stop, and plan load deadlines"
summary: "How the plugin's relay takes events from the platform MCP's plan_events_wait and hands them to the session without ever awaiting a delivery: the outbox and its atom, cursors, put-back on refusal, ack dedupe, the stall watch and head watch, the idle-only nudge, retry versus stop failures, and the plan load deadlines."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/relay", "50arms/hooks/plan", "50arms/types", "50arms/tests"]
why_it_matters: "The relay is how 50 Arms reaches a session mid-turn: events, urgent notes, acknowledgements and nudges. A relay that awaits a delivery stalls for a whole foreground sub-agent turn, one that loses or repeats a taken event confuses the session, and one that degrades silently beside an older server hides the update the person needs."
rules:
  - "The relay loop never awaits a delivery. It only takes events from plan_events_wait, queues them in the outbox, and polls on at once from the newest cursor it took."
  - "An event is delivered the moment $.prompt.submit (or the note append) is called for it, not when its promise settles."
  - "Events are issued strictly in the order the server sent them: only the head of the outbox goes, and a refused event is put back at its place."
  - "Every queued event is written to the relayOutbox atom before the poll that acknowledges it, and removed once called for, after its cursor is stored."
  - "Every host call issueOutbox and settleOutbox await is bounded by hostCall. No wait on the outbox head is unbounded."
  - "A server older than the plugin is refused loudly with the update step, never served on a degraded path and never retried."
  - "A queued relayOutbox entry not in the shape toPending writes is refused (StalePendingError), never read with a default."
  - "As a main turn ends the relay gives up its long wait for short ones with pauses: Claude Code starts no turn from its queue while a plugin's MCP call is open."
  - "A record meant only for an idle session (idleOnly) is held in the heldNudge atom and judged by lookAtHeldNudge, never submitted by issueOutbox."
  - "The dispatch queue's ask to a ready agent (askCard, not urgent) is held in the heldAsk atom and submitted only by submitHeldAsk, while the session is idle and 50 Arms still names its card in queue_ask."
watch_out_for:
  - "Delivered means handed over, not acknowledged: an event can be lost if Claude Code exits while its prompt is still queued behind a running turn."
  - "Whether the promise of a plugin $.prompt.submit settles for a prompt the engine merged into a queued turn is not measured."
  - "The only repeat after a reload is a reload between the call and the cursor store and atom write that follow it."
provenance:
  cards: [DX-4233, DX-4982, DX-5398, DX-5602, DX-5846, CP-177, CP-180, CP-284, CP-301, CP-362, CP-363, CP-370, CP-377, CP-425, CP-290, CP-402, CP-451]
  plans: [PLAN-151]
---

A 50 Arms session connected to a **plan** (a named body of work with cards on it) is
sent **events** by the dashboard: nudges, urgent notes, comments, jobs. The plugin's
**relay** is the loop that carries them. It calls the platform MCP server's
`plan_events_wait` tool, which waits until the dashboard has records for the session or a
timeout passes, and it hands each record to the session as a prompt or a note. A
**cursor** is the position of the newest record the plugin took; the server drops every
record at or below the cursor a `plan_events_wait` call presents. The **outbox** is the
queue between taking a record and handing it to the session. The code is in
`50arms/hooks/register.tsx` (every `$` call) with the pure parts in `50arms/hooks/relay/*`
(for example `outbox.ts`, `delivery.ts`). How the band shows relay states, and the plan-tab
keepalive and the permission check beside it, are on `topic.team-agent-and-band` and
`topic.plan-tab-and-permissions`.

## How the relay starts (DX-4233)

The relay (the loop on the server's `plan_events_wait`) starts from a plan id, never only
from a successful full plan load. `startRelay` is the one start. It is fed by:

- the view,
- a `session_connect` answer's `body.session.planId`,
- `watchRelay`, a light read of `GET /api/plan-sessions/me` that `session.start` repeats
  while the read fails (`RELAY_START_RETRY_MS`) and that a turn's end and a sub-agent's
  start or stop run when no loop does.

At most one `watchRelay` read is out at a time, and a failure of the watch is toasted once.
The band says `events: relay not running` when the plan is connected and no loop runs.

## The relay never awaits a delivery (DX-5398)

The poll loop (`relayLoop` / `handleAnswer`) only takes events from `plan_events_wait` and
queues them (`queueEvents`) in the module `outbox` (`hooks/relay/outbox.ts`), then polls on
at once from the newest cursor it took. Heartbeats and the sub-agents' stats ride those
polls, so they must never wait.

A pump (`issueOutbox`, single-flight) issues the queued events strictly in the order the
server sent them (only the head of the outbox goes), each as soon as the one before it has
been *issued*.

**Why the loop never awaits.** A plugin's `$.prompt.submit` does not settle when the prompt
is queued behind a running turn but when the prompt ENTERS the session (claude.exe 2.1.299:
the call returns a promise the prompt core settles at the idle). A loop that awaited it was
held for the rest of a main turn blocked in a foreground sub-agent (live evidence, DX-5398
note 16114).

### An event is delivered when the call is made, not when the promise settles (DX-5602)

An event is delivered the moment `$.prompt.submit` (or the note append) is CALLED for it.
`issueOutbox` then stores its cursor as the resume cursor (in order), removes it from
`outbox` and the atom, and `settleOutbox` only watches the call's outcome in that module
instance.

Why: the promise never settles for a prompt whose module reloaded (whether it settles for
a prompt the engine merged into a queued turn is not measured), but the engine keeps a
queued prompt across a hook-module reload (measured, DX-5602 note 18703). Waiting for the
promise kept every event in the atom and re-sent the whole backlog at each reload (a plugin
install, turning on dev mods).

The call itself is made by the courier, the one loop that submits the plugin's prompts
(`topic.behavior-bundle`, "Telling a text outside its own hook"). The relay is often started
from inside a running hook (the one around the model's `session_connect`), and Claude Code
refuses a prompt submitted from there until that hook has ended (EV-1169). The outbox waits
for the courier to start, which is once the `session.start` hook has ended (CP-362).

### A refusal puts the event back at its place

A refusal `settleOutbox` sees (`drop`, a throw) puts the event back at its place in the
original order (`putBack` by its `seq`; the atom keeps the outbox's order, so a reload
restores it), with `again`. `again` means that issuing it again stores no cursor, and
`pollCursor` never polls from it: a run's first poll carries the newest not-yet-delivered
cursor, else the stored one, and cursors are never compared. The event is issued again
after the backoff, the events behind it waiting for it.

- A refusal hits every event alike, so an event is not issued ahead of an earlier one that
  is still undelivered. But calls are issued without waiting for them to settle, so a
  put-back that lands while a later event's call is already in flight cannot undo that call.
- The band says `retrying`. A rejected call, such as the note's bookkeeping throwing, counts
  as a refusal.
- The backoff steps once per refusal, so a burst of refused events backs off faster, and a
  delivery that works resets it. A late success clears `retrying` only when no put-back
  event waits.
- The session is told of a refusal once (`deliveryTold`), until a delivery works. Issuing the
  event again does not clear that: it is only called for, and each retry would tell the same
  sentence again (CP-362).
- Delivery is strictly in the original order, so an urgent note waits behind a refused
  prompt's backoff (up to the backoff step per refusal).
- A failing cursor store halts the relay as the loop's own unexpected errors do
  (`haltRelay`).
- The outbox survives a replaced run of the same plan: the new run polls from `pollCursor`,
  so nothing in flight is asked for again or delivered twice. Another plan's events are
  dropped, and the retrying failure of a dropped event with them.

### The poll's cursor acknowledges, so the outbox is persisted

The server drops every record at or below the cursor a `plan_events_wait` call presents
(50 Arms `plan-events-relay.ts`), and the loop presents the newest cursor it *took*. A
taken event that is not delivered yet therefore exists nowhere but in the plugin.

- A reload of the hook module empties the module variable `outbox`, so every queued event
  is also written to the `relayOutbox` atom (`$.state`, declared in `types/index.d.ts`)
  before the poll that acknowledges it (`queueEvents` -> `persistOutbox`) and removed once
  called for, after its cursor is stored.
- A run's start (`restoreOutbox`) rebuilds `outbox` from the atom when it is empty and
  issues what waits.
- A reload loses no event that was taken and not yet called for and re-sends none that was.
  The only repeat is a reload between the call and the cursor store and atom write that
  follow it.
- **Delivered means handed over, not acknowledged:** an event can be lost if Claude Code
  exits while its prompt is still queued behind a running turn.
- A new process has no atom, and the server resumes from the stored (delivered) cursor.

## The wait at the end of a turn (CP-290)

Claude Code starts no turn from its queue while a plugin's call to an MCP server
(`$.mcp.call`) is open as a turn ends. That holds for everything in the queue: a person's
message, a background task's notice and a plugin's prompt, `wait: false` or not. The relay
always has such a call open, its wait of `WAIT_MS` (20 s), so a message that waited as a turn
ended entered up to 20 s late. `$.clock.sleep` holds nothing.

- `onTurnComplete` calls `shortenWaits` first, for a main turn only. The loop gives up its
  open wait and asks for one of `TURN_END_WAIT_MS` (1 s, the shortest the server takes) with
  the same cursor. The server answers the older wait empty at once when a newer one comes, so
  only the short one is left to end.
- After a short wait the loop makes no call for `QUEUE_PAUSE_MS`. The queue is served there. A
  next wait made at once holds the queue again for its whole length (measured).
- The plugin's other calls at a turn's end (the activity report, the plan refresh) hold the
  queue too, so `TURN_END_WAITS` short waits, each with its pause, pass before the next long
  one. A turn that starts ends them.
- No event is lost: the given-up wait's cursor acknowledged nothing new, so whatever it would
  have answered comes with the next one.
- A short wait is not the whole wait of idleness a held nudge needs.
- Tests: `plan-relay-wait.test.tsx` (the loop), `plugin-prompts-engine.test.mjs` (the real
  engine).

Any other plugin call to an MCP server that stays open as a turn ends delays the queue in the
same way: keep such calls short.

## Acknowledgement dedupe (DX-5846)

An event that asks to be acknowledged carries `acks` (`{eventId, attempt}[]`, REQUIRED on
every record and every queued entry, empty for most). The dashboard sends it again,
`attempt` counting up, until the session calls
`50arms_api POST /api/plan-sessions/me/events/<N>/ack`.

A session that processed the first copy and never acknowledged gains nothing from the same
prompt while its turn runs, so `issueOutbox` drops it:

- The `ackInFlight` atom (`[eventId, attempt][]`, oldest first, capped at
  `ACK_IN_FLIGHT_MAX` = 200) holds the ack events issued and not yet acknowledged.
- `shouldDropResend` (`hooks/relay/outbox.ts`) drops a record only when the main turn is running
  (`turn` atom) and the shared worker core's `isIssuedRetry` holds: it has acks, every ack has
  `attempt` above 1, and every id is in `ackInFlight`. The core decides what a retry is; the
  plugin keeps the rest: the persisted `ackInFlight` (it survives a reload; the core's own
  in-flight set is per turn and does not), its cap, and the native acknowledgement receipts.
- A dropped record counts as delivered (cursor saved, removed from the outbox and the atom,
  `markDelivered`). A first send is never dropped, and a re-send after the turn ended goes
  through.
- An issue marks its ids in flight. A refused delivery unmarks them (the event never
  reached the session).
- `onAckCall`, a pass-through `tool.call` handler on `50arms_api` (the one allowed besides
  `session_connect` / `request_permission`, `pacing-guard.test.tsx`), clears an id when the
  call is that POST and the result envelope says `ok:true`. A refused ack is a normal
  result with `ok:false`, so `isError` alone is not enough.
- Tests: `plan-relay-acks.test.tsx`.

## The stall watch and the head watch

**Stall watch.** `checkRelayStall` runs every `RELAY_STALL_CHECK_MS`. A run whose loop made
no step for `RELAY_STALL_MS` (it awaits a call that never settles, so nothing it could say
reaches anyone) gets a toast for the person and a note for the session (detached), and the
relay is started again. The clock is the wall clock, so a tick that itself runs more than
twice its interval late (`isLateTick`: the machine slept) is not judged and the count
starts again from it.

### No unbounded wait on the head (CP-180, CP-177 EV-269)

Every host call `issueOutbox` and `settleOutbox` await (a state read or write, the clock,
the model note, the ready-list leave) is bounded by `hostCall` (`RELAY_CALL_MS`,
`HostCallTimeout`).

- An issue that times out before the engine call puts the head back held for the backoff
  (`holdTimedOutHead`) and frees the pump. One that times out after the call removes the
  event (it was issued) and toasts.
- A refusal puts the event back held, with `why`, before anything is awaited. Every step
  after it (`settleStep`: the clock read, the ack clear, the atom write, the band, the note,
  the ready-list leave) is bounded, and a failure of one is toasted and goes no further, so
  the backoff alone lifts the hold. A refused write or a call that never settled once left
  the head held for good.
- The stall watch's tick also looks at the head (`checkOutboxHead`): a hold older than
  `OUTBOX_HELD_MAX_MS` is lifted, and a head undelivered for `OUTBOX_DELAY_MS` is told once
  (a toast, and an `events delayed: the oldest queued event has waited N s ... waiting on:
  <why>; last tried M s ago` note to the model, none while a Stop holds the session) with
  the refusal or the timed-out call as the reason.
- `Queued.why`, `triedAt` and `heldAt` are memory-only.

### Testing the relay's outbox

Tests: `plan-relay-outbox.test.tsx`, and `plan-relay-hook-refusal.test.tsx` for an event
that comes while the connect's hook runs.

- The kit's server drops records at or below a presented cursor as the real one does
  (`relay.server.dropped`).
- The kit has no second module instance, so a reload is modelled as a fresh module with
  `seedState('relayOutbox', ...)`.
- `holdPrompts()` models the engine's prompt: a submit that settles only on `release()`;
  the delivered cursor and atom do not wait for it.
- `relay.server.holdMs = 'timeout_ms'` makes a wait end as the server's does. A wait that
  never answers is a stalled loop, so a suite that moves the clock minutes sets it.

## A record meant only for an idle session is held, then judged (CP-284, DEC-5783)

Every `plan_events_wait` record carries `idleOnly` (the idle nudge and the queued-job
nudge: "nothing of yours is running"; the MCP decides it by kind, release 0.1.783).

- `issueOutbox` never submits one: it goes to the `heldNudge` atom (the newest replaces an
  older one), its cursor is stored, and the events behind it go on.
- `lookAtHeldNudge` judges it as a wait ends with no event (the core's `idleOnlyStep`,
  `hooks/worker-core.ts`): it waits until one WHOLE wait has passed with the session idle
  and no turn started, then drops it when `isWorkRunning` holds (the dashboard decides a new
  one after the session's next call), else submits it. Running work is anything in
  `runningAgents` (a sub-agent that waits for its own work stays there), or a background
  command in `shellStarts` younger than `COMMAND_COUNTS_MS`.
- **A background command counts for 30 minutes from its start (CP-451, DEC-818).** The
  dashboard counts it for the same time. A command left up on purpose, such as a preview
  server, never ends: counted for as long as it runs, it dropped every later nudge while the
  dashboard stored each as delivered.
- **A nudge the session's own work outdated is dropped (CP-377).** A nudge held through a
  turn in which the session, or a sub-agent of it, calls 50 Arms says something that is no
  longer true ("no call for 106 minutes"), and the dashboard decides a new one by itself
  once the session has stopped again. So the innermost hook of every call to the platform
  server (`onConversationStamp`, through `dropOutdatedNudge`) takes it out of `heldNudge`.
- **Only a call the dashboard is sure to have counted drops it.** The dashboard sends the
  queued-job nudge again only after a call it counted since the last one, it counts a
  session's calls at most once a minute, and it does not count every route. A nudge dropped
  for an uncounted call would never come again. So the call must be accepted, be on the
  list in `hooks/relay/counted-call.ts`, and start no earlier than `countsFrom`:
  `COUNTED_AGAIN_MS` after the last call made before the nudge came (`lastModelCallAt`).
  Any other call leaves the nudge held, to be judged as above.
- The nudge stays in `heldNudge` while `submitHeldNudge` reads what the session holds, and
  is taken out only as its prompt is submitted. A turn that starts during that read keeps
  it held, so it never queues behind a turn that can outdate it.
- **A held nudge reports being shown (CP-457).** The atom keeps the record's `shownReport`, and
  the report is made once the nudge's prompt entered the session ("The report that a record was
  shown") and the plugin has tried to report the start of the turn that prompt began
  (`reportShownAfterTurnStart`). 50 Arms takes a turn that began after it decided the nudge for
  the nudge's answer (DEC-7708 on DX-11696), so told of the nudge first it could take an earlier
  turn for it. The turn is found by its text, whichever of the two the session raises first. A
  start report that fails, or a start never raised (`NUDGE_TURN_DEADLINE_MS`), does not hold the
  report back for good. A dropped nudge reports nothing, one the session refused reports only when a later try
  is taken, and a newer nudge that replaces a held one reports only its own path.
- **Why a whole wait, and why never earlier:** a submitted prompt is out of the plugin's
  reach (the engine does not run the plugin's own `prompt.submit` hook on it, EV-1145), and
  a prompt already queued at a turn's end enters only after the relay's first short wait
  ("The wait at the end of a turn"), starting a turn ahead of the nudge.
- A record with no `idleOnly` comes from a server older than the plugin: the relay stops
  with the update step and delivers nothing (CP-301). A value that is no boolean is a
  malformed answer.
- Tests: `plan-relay-idle-only.test.tsx`; a record with no `idleOnly`: `plan-relay-failure.test.tsx`.

## The dispatch queue's ask is held until the session is idle (CP-370)

The dispatch queue offers a **ready agent** (a signed-in session holding no card or plan) a
card for about a minute, then asks another agent. That record carries `askCard`, the card's
id, and is not urgent. Submitted during a turn, its prompt would wait in Claude Code's queue
until the turn ends, out of the plugin's reach, and start a turn for an ask that is over.

- `issueOutbox` never submits one: it goes to the `heldAsk` atom (the newest replaces an
  older one), its cursor is stored, and the events behind it go on.
- `lookAtHeldAsk` judges it as a wait ends with no event. It needs one wait that ended with the
  session idle before it, so that a prompt queued ahead has started its turn. A short wait
  counts, unlike for a nudge, and `holdAsk` shortens the waits of an idle session: an ask cannot
  sit out a wait of `WAIT_MS`.
- `submitHeldAsk` reads `GET /api/plan-sessions/me` and submits only while `queue_ask.card_id`
  is the ask's card and the session holds nothing. Any other answer drops the ask. A read that
  fails keeps it for the next wait, with a toast. A turn that starts during the read keeps it
  held.
- An urgent record with `askCard` is the other ask, to hold a card beside running work: it
  enters the running turn as every urgent record does.
- Tests: `plan-relay-queue-ask.test.tsx`.

## The relay's failures: retries, and stops that name the update (DX-4233, CP-301)

The relay's failures are retries, not halts. "Server not connected yet", "no session is
bound" and an unknown tool retry on the backoff.

A server older than the plugin is refused loudly, never served on a degraded path (CP-301):

- A record with no `urgent`, `idleOnly` or `acks`, or a wait the server refuses an argument
  of (`unrecognized_keys`), stops the relay with `outdatedServerDetail` and
  `OUTDATED_SERVER_FIX` (restart the session to load the current platform MCP). It is never
  retried. While the session's update in place is under way the agent is told that update is
  ready instead (`topic.update-in-place`).
- A queued `relayOutbox` entry not in the shape `toPending` writes (`fromPending` throws
  `StalePendingError`, and `restoreOutbox`'s caller stops the run with `STALE_PENDING_*`) is
  refused the same way, never read with a default. The update's new server ends that stop: the
  queue is dropped with the old one.

A "not connected" answer whose `$.tool.list` shows the plugin server's other tools without
`plan_events_wait` (what a session whose key was lost is served) is judged only after
`TOOL_GONE_AFTER_FAILURES` failed waits in a row over `TOOL_GONE_AFTER_MS` (the 4th
failure; the list is dynamic: it changes at sign-in, a grant and a key loss), by a fresh
plan read. A session found signed out or on another plan ends the run as the signed-out
answer does; one still signed in on the run's plan retries.

If the engine's auto permission mode refuses the relay's own call, the relay's wait is told
once as `events delayed` and retried on the backoff, never halted: see
`topic.plan-tab-and-permissions`.

## When a note counts as read

An urgent event in a running turn is a note (`$.session.append`). The engine answers the append
with the uuid the note's row is stored under, and the turn state keeps that uuid as pending. A
note is read when a model request of the turn carried it: a main-loop tool result carries every
note appended before it (and clears them from pending), and the turn's next request carries a
note appended after the last tool result. When the turn ends, the plugin asks the engine's store
(`$.session.messages({ after: <uuid> })`) for each note still pending: rows after the note mean a
request carried it and the answer was stored; none mean it still waits. One short prompt then
points at the notes nothing carried, never repeating their text. A turn the person aborted sends
no prompt and makes no read. A read that fails counts its note unread (the session is woken) and
is toasted once.

### An unread ask of the dispatch queue (CP-363)

The dispatch queue asks a working session to hold a Job card, and the ask is over within a
minute: its time passed, another agent took the card, or it was withdrawn. A turn started for
an ask that is over is wasted, since its accept is refused. So the record of an ask carries
`askCard`, the card's id. The outbox entry keeps it, and the turn state keeps it by the note's
uuid (`asks`).

- When every unread note is such an ask, `pointAtNotes` reads `queue_ask` of
  `GET /api/plan-sessions/me`, the ask that still stands. It wakes the session only when that
  names one of their cards, and not when another turn began during the read (that turn carries
  the notes).
- Any other unread note wakes the session at once, with no read, whatever lies beside it.
- A read that fails counts the ask as standing: the session is woken and the failure toasted.

## The report that a record was shown (CP-402)

A record can carry `shownReport`: a dashboard path to `POST`, with no body, once the main agent
was shown the record. The slot-ready message of a sub-agent slot does: 50 Arms keeps renewing the
hold on that slot while it does not know the message was shown, so the slot serves no other
session meanwhile.

- **A note** is shown when a main-loop tool result carries it, when a later model request of the
  turn carried it (the turn's end asks the engine's store), or when the prompt that points at
  unread notes entered. A sub-agent's tool result shows the main agent nothing, and a turn the
  person aborted shows nothing either.
- **A prompt** is shown when its submit settles with no refusal. A refused one is issued again and
  reported then. A re-send the relay drops as already issued is never reported, nor is a held nudge
  that is dropped.
- The turn state keeps each pending note's path beside its uuid (`shownReports`), and the outbox
  atom keeps the path of a record not delivered yet, as the `heldNudge` atom does for a held nudge.
- A report is owed in the `shownReportsOwed` atom until 50 Arms answers it, whatever the
  `outcome`. A failure is tried again after `reportWaitMs`, a reload and a plan load send what is
  owed, and a refusal no retry changes drops it with a toast. The send is detached, so no tool call
  or delivery waits for it.
- Code: `hooks/reports/shown.ts`, and `reportShown` / `sendShownReports` in `register.tsx`. Tests:
  `plan-relay-delivery.test.tsx`; a held nudge's: `plan-relay-idle-only.test.tsx`.

## The shared worker core (CP-407)

`hooks/worker-core.ts` is one pinned copy of the shared worker core's single source file (no
imports, no install), the code Claude and Codex both make these decisions with. The plugin
keeps its own copy of none of the rules it takes from it:

- **Message delivery** (this page): `useActiveTurn` (note or prompt, `issueLine`),
  `idleOnlyStep` (`lookAtHeldNudge`) and `isIssuedRetry` (`shouldDropResend`).
- **Which release a compaction may act on** (CP-425, `topic.compaction-handshake`):
  `waitingRelease`, `candidateReleaseIds` and `releaseOfReadyAnswer`.
- **The turn activity report** (CP-425, `topic.dashboard-reports`): the word owed, its start
  and its body.
- **The usage report** (CP-425): `usageBody`, the account's 5-hour and weekly limits. The
  plugin names the account (`usageAccount`): always one of Anthropic's, with its uuid when the
  desktop app gives it.

The rules' own cases are tested with the core; the plugin's suites test what a session does
with them. It stays Claude's own: the courier, notes and `pending`, `ackInFlight` and its cap,
the receipts, the spent-release record in `$.store` with its claim, and every sub-agent gate.

- The copy is never edited here. `scripts/worker-core-pin.json` (outside `50arms/`, which may
  not name the internal repo) records the core's commit and the copy's SHA-256;
  `make worker-core-pin` fails when the copy differs, and `node scripts/check-worker-core-pin.mjs
  <checkout>` also fails when that checkout's source differs. A new core is copied byte for byte
  and restamped. Every delivery batch runs `make worker-core-pin` as a checks step of board 9's
  `Merge only` profile (CP-408), so an in-place edit of the copy turns the batch red.
- The copy ships to other teams, so the audience check reads its comments too: one that names
  a card or a source file is reworded in the core itself, never here.
- A broken import fails `claude plugin validate 50arms`. To go back to an earlier core, revert
  the commit that took the newer one: the copy, its stamp and the plugin code that uses it
  change in one commit.

## Plan load deadlines (DX-4233)

Every plan load answers within `LOAD_DEADLINE_MS` or is shown as an error. Its refresh
keeps the lock for up to `LOAD_ORPHAN_WAIT_MS` more (applying a late answer), so at most one
load runs. A lock held past `LOCK_STALE_MS` (their sum plus `LOCK_TAIL_MS`) is taken over.

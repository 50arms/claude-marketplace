---
id: topic.ready-loop
type: Topic
title: "The ready-agent loop: how a signed-in session waits on the team's list, clears after a job, takes a queued job, and works only the repo it stands in"
summary: "How a session connected to 50 Arms waits on the team's list of ready agents, how the server owns the loop and the clear is a handshake, what the look, Stop and claim steps do, how a queued job is taken by the model's own connect, and why a ready session works only cards of its own repo."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/ready", "50arms/hooks/relay", "50arms/hooks/builder", "50arms/hooks/plan", "50arms/tests"]
why_it_matters: "The loop is how an idle session gets work and how a finished one gives its context back. A plugin that writes the ready mark itself, clears while work runs, takes a job without the model's connect, or moves a session between repos strands jobs, loses work or clears twice."
rules:
  - "The plugin writes no ready mark and calls neither PUT nor DELETE /api/plan-sessions/me/ready. The dashboard marks a session from the folder's repo at sign-in."
  - "The plugin keeps no rule of its own for when a job has ended, and no job of its own. ended is the dashboard's one job-ended verdict."
  - "The clear is /clear alone, once per releaseId, spent in $.store only after $.session.id() changed. A failed /clear is retried; a spent one never runs again."
  - "The clear does not start while a turn, a sub-agent or a background shell runs."
  - "leaveReady ends only the plugin's loop and sends nothing. Leaving the list is never the loop's call."
  - "A queued job is taken by the model's own session_connect. The plugin takes and leaves nothing."
  - "The plugin moves no session between repos and gives no queue card back for a move. The card is worked where the session stands."
  - "Every plan_events_wait names the folder the session stands in (session_root), read at each call; a server that refuses it is older than the plugin and the relay stops with the update step, never waiting without the folder."
  - "The clear guard (clearInProgress) has one owner per clear: whoever takes it frees it in its own finally. clearForCompaction runs under its caller's hold and never takes or frees it."
watch_out_for:
  - "Whether make add-worktree succeeds when the engine runs it from a Windows desktop session is UNVERIFIED live."
  - "What Esc does during a plugin-run /clear is UNVERIFIED live."
  - "The test runner cannot carry a host's rejection text through $.command.run, so stoppedByPerson is tested as a pure function and its wiring is not."
  - "Release order: the dashboard that serves a change to the job take must run first. A dashboard that still offers a take and expects the plugin to take it would strand the job, and a session on an older plugin cannot serve a dashboard without the take routes."
provenance:
  cards: [CP-43, CP-54, CP-202, CP-206, CP-220, CP-296, CP-301, CP-314, CP-336, CP-344, CP-366, CP-381, CP-410, CP-413, CP-426, DX-4400, DX-5279, DX-6692, DX-7812, DX-8681, DX-9227, DX-10482, DX-10568, PBLM-7536]
  plans: [PLAN-116, PLAN-151]
---

A session connected to 50 Arms can be one of the team's **ready agents**: it is
on the team's list of ready sessions for the repo of its folder, and 50 Arms
hands it work (a queued card or plan). The **ready-agent loop** is the part of
the 50arms plugin that keeps the session's place on that list and clears the
session after a job. The pure part is `hooks/ready/loop.ts`; every `$` call is
in `register.tsx`. This page explains who owns the loop, how the clear
handshake works, what each step of the loop does, how a queued job is taken,
and why a ready session works only cards of the repo it stands in.

Terms used below:

- A **mark** is the dashboard's record that a session is on the ready list.
- A **release** is the permission to clear, named by a `releaseId`.
- A **look** is one run of the loop's single step, `syncReady`.
- A **clear** is Claude Code's `/clear`, which ends the conversation and starts a
  fresh one so the next job starts with an empty context.

## The ready-agent loop (CP-43, PLAN-116 "The agent queue")

A session connected to 50 Arms is on the team's list of ready agents for the repo
of its folder unless it holds a card or a plan (DX-9227, DEC-4888: one mode;
CP-220). Its sign-in puts it there: the dashboard marks it from the folder's repo
the platform MCP reports, and the plugin writes no mark, takes no word (the
`ready` word and `ready off` are gone, with the judge prompt a restart sent) and
calls neither `PUT` nor `DELETE /api/plan-sessions/me/ready`. The server hands the
session work; this loop (`hooks/ready/loop.ts` is the pure part, every `$` call is
in `register.tsx`) keeps its place and clears it after a job. It runs while the
session is signed in with its team agent: `ensureReadyLoop` starts it at every
load that finds one, a session start and a person's message, and nothing else
does.

A signed-out session gets there by the sign-in invitation (`SIGN_IN_INVITATION`,
CP-314, DEC-5965): when the person says "ready", "ready 50 arms" or mentions 50
Arms with no clear ask, the model calls `session_connect` with no target, which
signs it in and puts it on the list. The plugin's `ready-all` skill is gone
(DEC-5966), and the plugin ships no skill. A sign-in that finds no team agent
free (`agent_needed`) wakes the model with the answer's own texts
(`noAgentInstruction`, `hooks/plan/sign-in.ts`) so it proposes an agent a person
confirms, never a toast (dan, 2026-12-14); only `agent_limit_reached` is the
person's (`AGENT_LIMIT_TOAST`).

### The server owns the loop (DX-6692)

The dashboard keeps the session's ready loop on its row and answers it on
`GET /api/plan-sessions/me` as `ready_loop: {repo, job: {kind, id} | null, ended}
| null` (`serverLoopOf`; anything unreadable is told, never read as no loop).

- The band's load never shows such a fault: it carries it as the view's
  `readyLoopFault`, a session in the loop hears it from its own look, and a new
  process with no mark, which cannot tell whether it was in a loop, takes none up
  and says so once (`readyLoopUnread`).
- `ended` is the dashboard's one job-ended verdict (DEC-351). The plugin keeps no
  rule of its own for when a job has ended, and no job of its own.

### The clear is a handshake (DEC-359)

Once the job has ended, 50 Arms asks the model to wrap up and agree. The ask
reaches the model as the MCP's urgent session record, in 50 Arms' own words (it
names the job and the route `POST /api/plan-sessions/me/clear-ready`), so the
plugin adds nothing to it.

- Once the model has agreed, and while the job is still ended, the MCP writes the
  release into the session's clear file, `~/.config/danxbot/clear/<session id>.json`
  (`{v: 1, sessionId, control: {releaseId} | null, askedAt}`; `sessionFilePath` in
  `hooks/relay/session-file.ts` is the one layout of the MCP's per-session files,
  the compaction control and the `session_connect` record included).
- The file is named by the session's dashboard id, the row's `session_id`, never
  `$.session.id()`, which a `/clear` changes while the MCP keeps its id.
- `releaseOfClearFile` refuses a file written for another session, or one the MCP
  would not write (told once, nothing clears), and ignores `askedAt`.
- A release the row no longer judges ended (the file lagging a job that reopened)
  clears nothing.

### The clear

The clear is `$.command.run` of `clear` alone (DEC-392: a `/compact` first would
only pay for a summary the `/clear` throws away), once per `releaseId`.

- The release is spent in `$.store` (`clearSpentKey`, pruned with the compaction's
  spent releases) only after the `/clear` proved itself by `$.session.id()`
  changing, so a failed `/clear` is retried and a spent one never runs again, in
  this process or the next.
- The report that it ran is one `POST /api/plan-sessions/me/cleared {release_id}`
  (DEC-4961; the release is the row's `release_id`): the dashboard leaves the ended
  job the session still holds, as its own leave keeping the agent, and puts the
  session at the back of the list in one transaction, and answers the mark the
  session holds.
- A report after a lost reply answers that mark again, so `rejoined` is read as the
  mark (`clearedAnswerOf`, its `repo`), never as "this call changed it";
  `rejoined: false` and the 409s that name a release no longer standing
  (`clear_not_in_loop`, `clear_not_asked`, `clear_job_not_ended`) owe nothing, and
  any other failure is told once and made again by the next look, with no second
  `/clear`. A report is never made by a session that left the loop while its
  `/clear` ran.
- The clear does not start while a turn, a sub-agent or a background shell runs
  (`readyShells`, from `backgroundTaskId`, ended when a Stop's `background_tasks` no
  longer lists them). When background shells alone hold it, the model is told once
  per release (`tellTasksHoldClear`, `ReadyLoop.tasksHoldTold`) which run and since
  when (`shellStarts`) and is asked to stop the ones it no longer needs; the plugin
  stops none, and the clear follows the turn that ends with none running. The shells
  are told at once, also beside a running sub-agent.
- A sub-agent mostly ends by itself, so one is told only once sub-agents have held the
  agreed clear for two minutes (`AGENTS_HOLD_TOLD_MS`), by its description and id, once
  per release (`tellAgentsHoldClear`, `ReadyLoop.agentsHold`; CP-426).
- A `/clear` a Stop rejected (`remote-cancel`, or Claude Code's hold,
  `stoppedByPerson`) takes the session out of the loop.
- The fresh conversation is told `session_start`'s text (`loopReset`) on its next
  prompt or tool result.
- Measured on claude.exe 2.1.309 in the stream-json host the desktop app uses (CP-43
  note 39907): `$.session.messages()` loses the conversation, `$.session.id()`
  changes, and the MCP server keeps its process and the id it booted with, so the
  dashboard sees one session.

### The look

`syncReady` is the one step, single-flight, run when the loop starts, at every
main-loop turn end and every `READY_TICK_MS`; nothing moves while a turn or a
sub-agent runs. With no turn but a sub-agent running, the look only reads the row and
tells what holds an agreed clear (`lookAtHeldClear`). Otherwise it reads the row (claiming an agent first when the hold gate
answers or the row holds none), then the clear file, and then:

- a release to run: it clears and reports it;
- a release already run whose report is still owed: it reports it again, with no
  second `/clear`;
- a session whose dashboard loop has a job (on it, or past it with no release yet):
  it waits, since the model wraps up in turns of its own;
- anything else: the session waits on the list the dashboard put it on, and the
  loop only says so (`becameWaiting`: one toast, and the session's title, below)
  the first time the row shows its mark. A session with no mark is not told it
  waits: the dashboard's answer to its sign-in says why it is not listed, and the
  plugin makes no mark of its own.

A look acts on nothing it read once a main-loop turn began after it started
(`readyTurns`, checked by `lookGoesOn` after every call), since the model
connects, leaves or says ready only in a turn; the look after that turn judges the
session. A look held past `LOCK_STALE_MS` outside a clear waits on a call that has
not settled, so the next trigger takes over, as the refresh lock does. The look
taken over acts on no answer it gets after that, except a mark of its own that
landed after the loop ended, which is taken back. One clear runs at a time, timed
afresh when it ends.

### A sub-agent held only by a message (CP-426, DEC-7218)

An end of a sub-agent counts for nothing while a message waits for it, since Claude
Code resumes it with that message. Should the message never reach it, the sub-agent
would count as running for good and the session would never clear. So each look, before
anything else, asks Claude Code's own list (`$.agent.list()`) about the running
sub-agents that only a waiting message holds (`heldOnlyByMessage`).

- One the list calls ended, or does not name, at every look over at least half a tick
  (`FOUND_ENDED_FOR_MS`) is ended like any other: its row closes and its finish is named.
  Half a tick means two looks of the ticker, never two that turn ends made seconds
  apart, because Claude Code may be about to resume it.
- One found alive in between starts over, and so does every one at a reload of the module.
- One whose own background command still runs is left alone, since that command wakes it.
- A finish the clear overtakes is dropped with the conversation it was for (`resetCleared`),
  so the next job is not told of the last one's sub-agent.
- A list that cannot be read ends nothing and is told once.

### Leaving the list is never the loop's call (DX-9227 AC4)

`leaveReady` ends only the plugin's loop (its ticker and state) and sends nothing.
A session leaves the list by disconnecting, signing out, a person's Stop (the
relay's hold report: a paused session is off the list while it lasts), going
silent, or the dashboard's own rules.

- The loop ends at a person's Stop or Claude Code's hold, at the band's Revoke, at a
  revoked key and at a lapsed one (the band draws the approval link and Sign in;
  the loop starts again with the load that follows the sign-in), and at a held
  bundle.
- The band's Disconnect does not end it: leaving a plan or card is an end of the
  hold, which the dashboard answers with the clear handshake like any other.

### A person's `ready` is no word of the plugin's (CP-220, replaces CP-202 and CP-54)

The plugin joins and leaves nothing on the word `ready`, and nothing a person types moves
the session on or off the list (PLAN-116 RULE-28). The plugin only tells 50 Arms that the
person typed `ready` or anything else, and anything else takes back an agreement to clear
whose clear has not run yet (CP-410, `topic.dashboard-reports`, "What the person typed").

Beyond that report, the prompt `ready` or `ready off` is an ordinary prompt to the plugin (only a
signed-out session's model is told to sign in on it, by the invitation above,
CP-314), and `READY_JOINING`, `READY_OFF` and `READY_REJOIN_PROMPT` are gone. No
restart judgement prompt exists: a resumed session that is signed in is in the loop
by the dashboard's state alone, and a session whose person is not working with 50
Arms leaves by disconnecting.

### Waiting

Each minute the session reads its row, because a mark can be lost while it runs (a
team-mate's claim clears a lapsed session's agent, and the mark goes with it) and a
released clear shows there.

- The plugin never writes the mark: a session that lost its agent claims one again
  by the background `POST /api/plan-sessions/me/agent`, which the dashboard marks
  like a sign-in.
- A session key with no agent is refused by the server's hold gate with a 403
  (`agent_not_held`, `agent_needed`, `agent_limit_reached`) on the read, before any
  route answers.
- Every call is `api()`'s background call, so waiting never counts as agent work and
  the key lapses after 24 hours with no exception (DX-5279); a lapsed key ends the
  loop and refreshes the view, so the band draws the approval link and Sign in.

### Losing the agent

A look the hold gate answers says nothing of the row, which keeps its work. So the
loop claims, reads the row again and decides only from that. A claim that hands
another agent to a session on a job that goes on tells the model the new name,
once, from the last name a row showed (`agentName`), detached from the look. A job
about to clear is told nothing.

### Stop

A main-loop `turn.complete` with `isAborted`, or a delivery refused with Claude
Code's Stop words (`heldForInput`), takes the loop out, says so in a toast, and
sets `readyStopped`: no load starts it again, because Claude Code drops every
plugin prompt until the person sends a message. The person's next message
(`onPromptStamp`) clears `readyStopped` and starts the loop. A person chatting with
a waiting session is no job. A bundle held past its loading window ends the loop
the same way (`leaveReadyWhenHeld`).

### Claiming the agent

The claim is the background `POST /api/plan-sessions/me/agent`, on every look that
finds none. Once a `session_connect` found no agent, the MCP's own gate answers
every other call with that until a later `session_connect` finds one, and no timer
calls `session_connect` for it, so the loop tells the person once
(`READY_NO_AGENT_AGAIN`) and the model the server's instruction once per refusal
state (`tellAgentRefusal`); only a connect of the model's or the person's own
claims again.

### It reports by toast (DEC-366)

The loop's toasts are: waiting on the list, back on it after a job, a failure, a
Stop. The band gains no line for the loop. A revoke or a sign-out has the band and
the Sign in link, so no toast.

### The session's title says it waits (CP-220, dan 2026-12-04)

The case was a cleared agent still titled "Wren: DX-8852 Refresh the model-version
cata...". Whenever the loop first sees the session on the list (it signed in
holding nothing, or finished a clear and the dashboard marked it again),
`becameWaiting` sets the desktop app's title to `READY_TITLE_ICON agent: Waiting
for job...` (`readyTitle`, set through `setAppTitle` under the title lock with the
state mark `sessionTitle` adds), so no session waiting for work keeps an old card
or plan title.

- The icon is a character of the title's text (the title marks only lead it).
- A terminal session has no title tool and keeps its title.
- DX-7812 covers naming a session in every other state.

### A session another session started moves to the top level when its job is over (CP-331, DEC-6013)

The desktop app keeps a session linked to the session that started it and wakes that
starter at the end of each of its turns. The link is right while the started session is
on the job it was started for, and wrong afterwards, when it works cards from the queue.

- `becameWaiting` runs `moveToTopLevel` at a rejoin after a job's clear: when the
  clear's report answered the mark, or when a later look finds the session on the list
  with the loop still `rejoining`. The first join, at the sign-in, moves nothing.
- It calls the app's `detach_session` with `self` only when the app's own record names a
  `parentSessionId` and is not `detached` yet.
- The app refuses to move a session a person placed under its starter, and one that
  shares its starter's checkout (EV-3582). The refusal is one toast; it is kept in
  `topLevelMoveRefused`, carried across a /clear, so the move is not tried again, and the
  session takes queued work as before.

### A restarted process

A restarted process starts the loop at its first load that finds the session signed
in with its agent, and two looks of the session's start (after its first load and
after the MCP is up) try it (`ensureReadyLoop`). The row says where the loop
stands: a mark, or a job with its verdict, and a release already run waits in the
store (`clearSpentKey`), so nothing runs twice.

### A queued job is taken by the model's own connect; the plugin takes and leaves nothing (CP-206, DX-8681)

50 Arms asks a ready session to connect to a queued card or plan with one plain
connect message (it names the target, the item's purpose, `build` or `message`, and
its context), and the model answers with `session_connect` naming that target and
no assignment id. The connect itself binds the session and holds the job on the
server, so a reload of this module releases nothing.

- The relay record carries no `offer`: `hooks/relay/answer.ts` and
  `hooks/relay/outbox.ts` neither read nor write one, and an outbox entry an older
  module saved with an `offer` key fails loud as a stale entry
  (`StalePendingError`, no fallback reader).
- For a fix Job card the connect's answer carries `fixJob` (`worktree: {branch,
  commit}`, `worktree_command`, the job's `item_id`), and `onSessionConnect` runs
  `withJobWorktree` (`register.tsx`) on the model's own connect before the model is
  told the answer. It runs the repo's `worktree_command` (an argument list,
  `{branch}` and `{commit}` filled, run by `$.process.run` with no shell from the
  repo's main checkout, the first worktree `git worktree list --porcelain` names
  from the session's folder (`mainCheckout`, `mainCheckoutOf` in
  `hooks/builder/worktree.ts`), so a session standing in a card's worktree gets the
  job's worktree beside it, never inside it; a bare repo or a git that cannot
  answer is the failure, at most the engine's ten minutes), whose last line of
  standard output must be the worktree's absolute path.
- The answer then gains one context line, the path (`worktreeReadyLine`) or why it
  could not be made (`worktreeFailedLine`: a malformed `fixJob`, the command's
  exit, its timeout or an engine rejection, no path). Output longer than 1,200
  characters is quoted by its first and last 600, with a mark for what was left out
  (`quotedOutput`): a command says first why it failed and last the way out. A card
  session's refused step quotes it the same way.
- A failure is told once per job and error (`jobFailuresTold` in `$.state`, newest
  20, carried across a /clear; a made worktree starts the job over). The plugin
  gives a connect's job back to the queue (CP-215) with a code of the failure and
  never its text (CP-413): `command_failed:<exit status>`, `command_not_run` (it could
  not start, or timed out), `unusable_worktree` (no path as its last line),
  `unsupported_command` (a malformed `fixJob`) or `checkout_unverified` (no main
  checkout git can name). A refused give-back is told and never retried.
- A `message` dispatch (the answer's `queueItem.purpose`) gets no worktree and no
  line: the purpose and context pass to the model as the dashboard wrote them.

**A session holding a plan or a card accepts a queued Job card beside it (CP-344,
DX-10568).** The model's own `POST /api/dispatch-queue/jobs/<card>/accept`
(`jobAcceptOf`, read by `onAckCall`) answers `fixJob` in the same shape for a fix
job and none for any other kind, which needs nothing prepared.

- The plugin first proves the main checkout is the job's repo (`folderRepoError`:
  its origin against the repo row's GitHub remote). A folder proven to be another
  repo's gives the job back itself through the give-back of the route it accepted
  by (`/api/dispatch-queue/jobs/<card>/give-back`), and any other failure leaves
  the job with the session, whose line names that give-back.
- The older `fix-jobs/<card>/accept` route is read the same way only until the
  dashboard that moves the beside accept to the general route is deployed; its
  removal is a card waiting on that deploy.

Other facts of the job take:

- Pure part: `hooks/ready/connect-job.ts`.
- `$.process.run` takes no `windowsHide`: the engine starts the child, as it does
  the disk probe's PowerShell.
- `make` resolves on this Windows machine's PATH (checked 2026-11-19); whether
  `make add-worktree` succeeds when the engine runs it from a Windows desktop
  session is UNVERIFIED live.
- Tests: `50arms/tests/plan-connect-job.test.tsx`.
- Release: the dashboard that serves it must run first (a dashboard that still
  offers a take and expects the plugin to take it would strand the job), and a
  session on an older plugin cannot serve a dashboard without the take routes.

### Answers over the MCP's limit

A `50arms_api` answer over 100,000 characters comes back as `reply_file` with no
`body` (DX-4400). `textOutcome` names the file (`replyFile`); `api()` reads the
body from it on every dashboard read the plugin makes (`wholeAnswer`), and
`onAckCall` only for the model's own pickup (`isPickup`), the one answer of the
model's whose body it needs (`connectedByPickup`). A file that cannot be read is a
failure that names it.

### Tests

- `50arms/tests/ready-loop.test.tsx`. The kit models the dashboard's ready mark
  (`world.readyMark`, set by a test for the sign-in), its `ready_loop`,
  `POST /api/plan-sessions/me/cleared` (`world.clearedReports`,
  `world.clearedRefusal`) and the clear file.
- The test runner cannot carry a host's rejection text through `$.command.run` (a
  throwing fake rejects with "no implementation for command.run"), so
  `stoppedByPerson` is tested as a pure function and its wiring is not: the words
  were measured on the host (a Stop during a plugin-run `/compact` held open,
  2.1.309). The delivery path is covered.
- What Esc does during a plugin-run `/clear` is UNVERIFIED live.

## A ready session works only cards of the repo it stands in (CP-336, PBLM-7536)

The desktop app never applies a folder move a plugin asks for: it tries a tool's
move only at a turn's end, 4 times within about 6 s, while Claude Code answers its
folder change busy for 6 to 19 s after every turn (EV-1456, EV-1463). So the
dashboard's queue offers a ready session only the cards of the repo it stands in,
and shows a card whose repo has no ready session as waiting for an agent there
(DX-10482); a person starts a desktop agent in the folder of the repo it should
work. The plugin moves no session between repos, gives no queue card back for a
move and writes no list of movable repos: the model's connect to a queue card is
answered as the dashboard wrote it, and the card is worked where the session
stands. Test: `50arms/tests/ready-queue-card.test.tsx`.

- **Every `plan_events_wait` names the folder the session stands in,
  `session_root` (`waitArgs`; `$.session.root()` read at each call, so a worktree
  move shows by the next one; CP-296).** The platform MCP reads that folder's
  GitHub repo and reports it, the session list shows it, and the queue offers the
  session only that repo's cards. A server that refuses the argument
  (`unrecognized_keys`) is older than the plugin: the relay stops with the update
  step (`outdatedServerDetail`, `OUTDATED_SERVER_FIX`), and never waits without the folder (CP-301).
- **The clear guard has one owner per clear (`clearInProgress`).** Whoever takes it
  frees it in its own `finally`, after everything it runs under it:
  `startReadyCompaction` and `clearCommandOnce` over their clear.
  `clearForCompaction` runs under its caller's hold and never takes or frees it, so
  it is never freed and taken back.

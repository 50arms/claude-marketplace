---
id: topic.dashboard-reports
type: Topic
title: "The reports to the dashboard: activity, what the person typed and the agent pause, all function hooks of the one module"
summary: "How the plugin keeps the dashboard told what a plan-connected session is doing: which reports open and close rows, when owed closes go out before a leave, when a sub-agent's run ends, and the agent pause with its background-call rule."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/reports", "50arms/hooks/relay", "50arms/tests"]
why_it_matters: "The dashboard shows a session's running work and nudges an idle one from these reports. A close that is dropped leaves a row running forever, a hook call that is not marked as background ends the agent's pause, and a stale MCP that refuses the background key must fail with one named sentence, not be retried without the key."
rules:
  - "Every report goes through the session's own server ($.mcp.call of the plugin's 50arms_api tool), and every 50arms_api call a hook makes goes through api() in register.tsx, which passes background: true."
  - "Never pass background on the agent's own calls, and never make a 50arms_api call from a hook except through api(). d.unmarked in the test kit must stay empty."
  - "A report the dashboard does not take is a toast, never swallowed. The one exception is a text_sizes report, dropped with a debug log line (CP-440)."
  - "A failure is reported as a code of a closed set, never as a command, its output, Claude Code's refusal or any other text from the machine. Its words are told to the session's own agent (hooks/reports/failure-codes.ts)."
  - "An owed close is posted before every leave or move to another plan, in one call bounded by LEAVE_CLOSE_DEADLINE_MS (3 s), so a dead dashboard never holds the leave."
  - "A call refused for the unknown background key is made once and never retried without the key (DX-5062)."
  - "What the person types is reported by its origin alone: only `composer` and `bridge` are the person. Never report the words, and never let a session_connect carry the report."
  - "Never block the end of a main turn to ask for work on cards: 50 Arms sends every such reminder (PBLM-5957)."
  - "Close a sub-agent's row and its place in runningAgents together, through noteRunEnded, when its run ends, not when its turn does."
watch_out_for:
  - "The plugin pins no MCP version. A 50 Arms MCP from before the DX-5033 release refuses the unknown background key; that is one staleMcpLine sentence, never a retry."
  - "A session held for a stale MCP cannot recover by anything it runs: the desktop app's connector reconnect re-dials only a failed server, and a stale one still answers, so the plugin asks for no reconnect and exempts no recovery tool."
provenance:
  cards: [CP-138, CP-210, CP-366, CP-410, CP-413, CP-415, CP-370, CP-422, CP-424, CP-426, DX-4235, DX-4951, DX-4997, DX-5033, DX-5062, DX-5093, DX-5694, DX-10106, CP-425]
  plans: [PLAN-116, PLAN-151]
---

`50arms/hooks/register.tsx` also keeps the dashboard told what a plan-connected
session is doing, so the dashboard can show the session's running work and nudge
an idle one. Each report is a hook of the module and none a script. The pure
parts are `50arms/hooks/reports/*`; every `$` call stays in `register.tsx`.

This page explains the reports: what each one sends and when, what each needs of
the plan state the module holds, when a sub-agent's run ends, and the agent pause. A **report** is one call to the dashboard through the session's
own server (`$.mcp.call` of the plugin's `50arms_api` tool). A report the
dashboard does not take is a toast, never swallowed. What the module has opened is
remembered in `$.state` `reports`.

The one exception is the `text_sizes` report (`topic.behavior-bundle`, "The text
sizes"). Whatever its failure, it is dropped with a debug log line and nothing else.
The rule protects reports whose loss leaves 50 Arms wrong about a session until
someone acts, such as the end of a sub-agent. A lost size report costs only an older
figure, is sent again at the next session start, and leaves the person nothing to do
(CP-440).

## The reports are function hooks (DX-4235)

What each report needs of the plan state the module holds:

- Opening something (a sub-agent's row, a shell's row, a liveness re-post) needs the
  session known to be on a plan.
- Closing what was opened (a sub-agent's finish, a shell's end) is owed because its
  start was posted, so it goes out even while a plan refresh has failed and the view
  holds no plan for a moment. It is dropped only once the dashboard says the
  session is on no plan (or a person revoked its key): the dashboard takes no
  report from such a session.
- So before every leave or move to another plan the module takes part in (the
  band's Disconnect, the model's `session_connect` leave or move to another plan,
  caught in `tool.call` before the call runs), every owed close is posted first,
  in one call bounded by `LEAVE_CLOSE_DEADLINE_MS` (3 s) so a dead dashboard never
  holds the leave; a failure is one toast naming what may stay running.
- A leave that then does not happen (refused, or the call failed) takes back what
  it can: closes the dashboard did not take are owed again, and closes it took stay
  forgotten, with one toast saying they read as finished while the work runs (the
  dashboard keeps a row's first finish, so a reopening post would change nothing).
  The module has no sign-out of its own.
- The count is kept true the same way: sent while the session is on a plan, and
  while the plan state is unknown if a count is on record.

## The end of a main turn asks for nothing (CP-210)

The plugin never blocks the end of a main session's turn to name cards. It reads no
plan, board or card there: `onReportStop` posts the ends of finished shells and lets the
turn end. dan decided it on PBLM-5957: every reminder about open work comes from 50 Arms,
once it sees that an agent stopped while it holds work it can do. The checks that stood
here could not see a card a sub-agent worked, so they told a session in turn to release a
card and to dispatch it again.

A sub-agent's stop is never refused either (CP-444). One that ends its turn while background
work of its own still runs simply waits: the end of that work wakes it. The plugin only
records that it waits ("When a sub-agent's run ends" below).

## The reports themselves

- **Activity** (`POST /api/plan-sessions/me/activity`):
  - a sub-agent's start at `classic.SubagentStart`;
  - its resume at `agent.spawn` with a `resume` (Claude Code 2.1.358 raises
    `classic.SubagentStart` after it, older versions did not);
  - its end, once per run, when the run ends (next section);
  - a background shell's start at `tool.call` when the call's result names a
    `backgroundTaskId`, labelled by the call's own `description` redacted
    (`hooks/reports/label.ts`, a port of 50 Arms' telemetry `redactLabel`/`labelOf`,
    pinned by that package's own cases in `tests/reports-label.test.tsx`; never the
    command) and cut to 120 characters as it is reported (`reportedLabel`, CP-413);
  - that shell's end at the first `classic.Stop` or `classic.SubagentStop` whose
    `background_tasks` no longer lists it as running;
  - a running sub-agent's own tool calls re-post it as alive, at most once per 60 s;
  - a new process's list of live sub-agents, described next.
- **Turn activity** (`PUT /api/plan-sessions/me/turn-activity`,
  the shared core's rules in `hooks/worker-core.ts`): whether the session is idle, in a turn or compacting,
  and since when; described below.
- **Relay hold** (`PUT /api/plan-sessions/me/relay-hold`, `hooks/reports/relay-hold.ts`): a
  session a person stopped holds the relay's messages until that person writes. The report
  names when that began, how many events wait and the code `stopped_without_input`, never
  Claude Code's refusal, which can quote a message (CP-413).
- **Agent pause** (DX-4997 / DX-4951 / DX-5033; `hooks/reports/pause.ts`): a session
  with nothing to do tells the dashboard (`PUT /api/plan-sessions/me/pause`) and the
  dashboard holds its machine messages.

### The live sub-agents of a new process (CP-258, CP-412)

When Claude Code dies, its background sub-agents die with it, and nothing reports their
end: 50 Arms would show them running for ever. So a new process, at its `startup` or
`resume` start, posts one activity report `{liveAgents, processStartedAt}`:

- `liveAgents` names the sub-agents this process runs (an empty list when none).
- `processStartedAt` is when the process started, in epoch ms by this machine's clock.
  50 Arms ends each open sub-agent of the session that the list leaves out and that
  showed no sign of life since then (DX-11920), so a report that lands late ends no
  sub-agent of the new process.

The same report tells 50 Arms that a new process took over, so it sends again the events
the process before it never confirmed. It therefore goes out at once: it waits for no
plan load, no team agent and no turn (DEC-6857), because a session resumed more than
about a minute after its process died has lost its team agent, and an idle one may have
no turn for hours.

- **Until it is taken.** `$.state.liveAgentsReport` keeps the owed report across a reload
  and a `/clear`; `sendLiveAgents` in `register.tsx` runs one try at a time, each at most
  3 s and each with the sub-agents alive at that moment. A failed try is repeated after
  2 s, doubling to 60 s, and the person is told once per process.
- **While the session starts** (Claude Code has not tied its process to the session, or
  the plugin's server is not connected) it tries every second and tells nobody: the band
  already says the session is starting.
- **Signed out, or refused for want of a team agent**, it stops, and the next load that
  succeeds sends it.
- A `/clear`, a compaction, a `/resume` typed inside the process and a plugin reload owe no
  new list: the process, and so its sub-agents, live on.
- Tests: `50arms/tests/reports-activity.test.tsx`.

### The turn activity (DX-5694, CP-422)

50 Arms decides from this report whether an agent has something to do. A lost turn start
makes a working agent read as idle, and on a connected machine 50 Arms ends the program of
an agent that stays idle; a lost turn end keeps an idle agent's place taken. So the newest
**word** (the activity and when it began) is owed until 50 Arms takes it.

- **Only the newest word counts.** `$.state.turnReport` holds one word; the next change
  replaces it, taken or not. A newer word goes out at once, never behind an older one still
  on its way.
- **A copy sent again keeps the time its word began.** 50 Arms stores a word only when it
  began later than the stored one, so a late copy never lands over a newer word. Each word
  begins at least 1 ms after the one before it (`nextSince`).
- **Until it is taken.** A failed try is repeated after 2 s, doubling to 60 s
  (`reportWaitMs`, shared with the list of live sub-agents), and the person is told once per
  word. A try with no answer in 20 s has failed. A platform server older than the plugin is
  asked once per word.
- **Before the first plan load** nothing is sent; the load that lands sends the word, with
  the time it began. When that load fails, the word is tried all the same.
- **Signed out, or refused for want of a team agent**, it waits for the next load that
  succeeds.
- A session on no plan and no card may have no row to report on: 50 Arms answers 404, and
  the word is dropped quietly.
- A plan or card connect sends the current activity again as a new word, since the row it
  connects may hold a stale one. So does a sign-in alone (CP-370): it gives the session its row and its
  place on the ready list, and a word sent before the row was there was dropped.
- Tests: `50arms/tests/turn-activity.test.tsx`.

### When a sub-agent's run ends (CP-138, CP-210, EV-2645)

50 Arms counts a sub-agent as working while its row is open (DEC-4357), and the plugin
counts it in `runningAgents` for the same time. The turn's end is not always the run's
end: a background sub-agent may end a turn while a command or a sub-agent of its own still
runs, whose end wakes it. `outlivesTurn` (`hooks/context/record.ts`) decides, and `noteRunEnded` in
`register.tsx` closes both.

| Sub-agent | Its run ends |
| --- | --- |
| foreground, another agent's background one the engine started, or one this session never saw spawn | at each turn's end |
| background, started by the engine for the main session, or resumed by the main session | at its final task notice |
| resumed by another sub-agent | at its report, unless its stop left work of its own running |
| background, started by the plugin itself (a structured brief) | at its first report; when its stop left work of its own running, at the end of a later turn: at its final task notice, or at that turn's report when another sub-agent started it |
| any, whose turn failed or was interrupted | at that turn's end |

- The engine gives the first run of a start of the plugin's own no task, so no notice
  comes for its first stop, and its report comes there even while its own work runs
  (EV-2649). So the stop records what it left (`ownWorkLeft`), and a report that follows such a stop is no end (`reportWaits`): the row stays
  open and the session is told of a wait, not a finish (CP-415; see "What the plugin owes such a start"
  on `topic.card-worktree-and-subagents`).
- `hooks/reports/own-work.ts` decides it from the sub-agent's own transcript: a background
  command or a sub-agent it started is open until its completion notice is there and the
  model was asked for a message after it, or until a `TaskStop` of its id. Reading its output
  or naming its id closes nothing. A sub-agent the plugin itself started sends its caller no
  such notice, so its end is read from the plugin's record (`runEnded`).
- Claude Code keeps no task for a start of the plugin's own, so its notice for a sub-agent
  that waits for one reads as final. While the plugin still owes that sub-agent the report
  (`owesReportTo`), such a notice ends nothing: the session is told of a wait, and the
  report resumes the sub-agent (`waitsForOwnStart`, CP-444).
- A sub-agent that resumes its ended child with a message waits for it in the same way
  (CP-448). Claude Code tells the end of a resumed run to the sub-agent that resumed it only
  with a later model request of the turn it is in; otherwise the main session alone is told
  and nothing wakes it (EV-3667). So the `agent.spawn` hook owes the caller the report of the
  run before the run starts, and the plugin sends it if the caller had stopped to wait when
  the run ended. When the run ends during the caller's turn, the report is held (`inTurn`):
  the caller's next model request settles it, and a stop without one sends it. A message that starts no run owes nothing.
- Such a report is owed by run (`resumedRun`), not by sub-agent: a sub-agent resumed again,
  or by a second caller, has one entry for each, and its end settles every one still open.
- A resumed run that ends through the engine's hand-back tool is told to a waiting caller
  without its text, since the engine may have withheld that report.
- Not covered: a caller that Claude Code itself started in the background for another
  sub-agent is not woken (`outlivesTurn` is false for it). Claude Code 2.1.358 ran each such
  start in the foreground.
- A resumed run belongs to whoever resumed it, so it never keeps the child's first caller
  waiting (`firstRunOver`). When the plugin's own delivery of a report resumed the
  sub-agent, its caller stays the one it had.
- A busy session takes a task notice late, sometimes after the sub-agent was resumed. A
  run's first notice names the call that began the run and a later one names none, so a
  notice of an earlier run is recognised and ends nothing (`isEarlierRunsNotice`, EV-3667).
- The answer is only as good as that read. One `$.fs.read` answers at most 4 MiB and refuses
  a larger file whole, and the transcript of a long-running sub-agent is larger, so it is read
  in ranges (`readWholeFile`). Before that the check was skipped on each of the six real cases
  (CP-415). A transcript that cannot be read counts as nothing left, with one toast.
- Nearly every stopped sub-agent is woken by its command: 62 of 65 commands did (EV-3625). For
  the rest, the session was told at that stop that the sub-agent waits, with what it wrote.
- No end counts while a message waits for the sub-agent, since the engine resumes it with
  that message (`topic.plugin-own-texts`). A message that never reaches it would keep the
  run open for good, so a look of the ready loop ends such a run from the engine's own list
  of sub-agents (CP-426; "A sub-agent held only by a message" on `topic.ready-loop`).
- An agent pushed out of the spawn record (the newest 200 are kept) ends there.

Tests: `50arms/tests/sub-agent-running.test.tsx`, `50arms/tests/own-work.test.tsx`.

### What the person typed (CP-366, CP-410)

Only the plugin sees what a person types, so it tells 50 Arms with
`POST /api/plan-sessions/me/person-message`: `ready` when that one word is the whole
message, `other` for anything else. The words themselves are never sent. The pure part is
`hooks/reports/person-message.ts`; the calls are in `register.tsx` (`reportTyped`).

The report changes one thing at 50 Arms (DEC-6711). After a job the agent agrees to clear its
conversation, and the clear runs once nothing is running in the session. An `other` that
arrives before that clear has run takes the agreement back, so the clear cannot wipe what
the person just wrote; `ready` changes nothing. The report never decides which work the
session is offered: a connected session on no card or plan is always on the ready list,
and only its agent passes on a card, while it judges its person's conversation active
(PLAN-116 RULE-28).

- **Who typed it** is the origin the engine names on the prompt, never its text
  (EV-1880). `composer` is a message typed at the terminal or in the desktop app (its
  phone client too), and `bridge` is Claude Code's own phone or web client. The desktop
  app's own notes, its scheduled runs and another session's messages arrive as `sdk` or
  `unclassified`; a plugin, a background task and a schedule have kinds of their own.
- The desktop app can put `<system-reminder>` notes in front of the typed words in the
  same message, so they are cut out before the text is compared with `ready`.
- **Before the turn.** The send runs beside the prompt's other reads, and the prompt
  waits for it at most `PERSON_REPORT_WAIT_MS` (3 s).
- **Until it is taken.** The newest message is owed until 50 Arms takes it or a later
  one replaces it. A failure is told once per message and sent again after 5 s, doubling
  to 60 s. `$.state` keeps the owed report across a reload and a clear, and `$.store`
  keeps it for the next process of the same desktop session (written only when a send left
  it owed).
- **The answer can hold a text for the model** (`context`, CP-424), already worded: what
  changed on the screen an agent guides, for one. The plugin adds it as it stands to the
  message it answers. 50 Arms gives each text once, so one that comes after the wait, or
  whose message did not enter the session, waits in `$.state.personContexts` for the next
  prompt. A refusal, or an answer with no `context`, adds nothing.
- **A message spoken on a voice call** is a `composer` message like a typed one, idle or in
  the middle of a turn, and the text reaches the model in both (Claude Code 2.1.358).
- **Before a sign-in** there is no key to report with. The newest message waits and goes
  out with the load that follows the sign-in; no `session_connect` names it.
- Tests: `50arms/tests/person-message.test.tsx`.

### The agent pause and the background call

The server ends the pause on any request carrying the session header to a card or
plan route (the agent's own call), so EVERY `50arms_api` call the plugin's hooks
make goes through `api()` in `register.tsx`, which passes `background: true`.

- The MCP client (the `@50arms/platform-mcp` release of DX-5033 or later) turns it
  into the `x-danx-plugin-background: 1` header, and the dashboard keeps the
  session live for such a request without taking it as the agent acting.
- Never pass it on the agent's own calls, and never make a `50arms_api` call from a
  hook except through `api()` (`d.unmarked` in the test kit must stay empty).
- The plan-tab keepalive ignores the pause (DX-5093: it costs no model turn).

### A stale MCP refuses the background key

The plugin pins no MCP version (see the page on the platform MCP's version). A 50
Arms MCP from before the DX-5033 release refuses the unknown `background` key.

- That call is made once, never retried without the key (DX-5062), and fails with
  one sentence, `staleMcpLine` (`hooks/relay/refusal.ts`), that names the fix
  (revert the plugin release, or restart the session; the update in place while one is
  under way, `topic.update-in-place`) and is short enough to stay whole in every toast
  this failure reaches.
- `api()` marks it `sentence` so `errText` adds no `mcp:` before it, as for a
  classifier refusal.
- It also marks it `staleMcp`: a bundle fetch refused so holds its context as
  `stale_mcp`, whose hold line (told once, every tool still running) names the same
  fix.
- Nothing the held session runs can clear it: the desktop app's connector reconnect
  re-dials only a failed server, and a stale one still answers, so the plugin asks
  for no reconnect and exempts no recovery tool.

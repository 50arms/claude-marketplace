---
id: topic.dashboard-reports
type: Topic
title: "The reports to the dashboard: activity, the ready-cards check, the held-idle check and the agent pause, all function hooks of the one module"
summary: "How the plugin keeps the dashboard told what a plan-connected session is doing: which reports open and close rows, when owed closes go out before a leave, the Stop checks that block an idle stop, and the agent pause with its background-call rule."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/reports", "50arms/hooks/relay", "50arms/tests"]
why_it_matters: "The dashboard shows a session's running work and nudges an idle one from these reports. A close that is dropped leaves a row running forever, a hook call that is not marked as background ends the agent's pause, and a stale MCP that refuses the background key must fail with one named sentence, not be retried without the key."
rules:
  - "Every report goes through the session's own server ($.mcp.call of the plugin's 50arms_api tool), and every 50arms_api call a hook makes goes through api() in register.tsx, which passes background: true."
  - "Never pass background on the agent's own calls, and never make a 50arms_api call from a hook except through api(). d.unmarked in the test kit must stay empty."
  - "A report the dashboard does not take is a toast, never swallowed."
  - "An owed close is posted before every leave or move to another plan, in one call bounded by LEAVE_CLOSE_DEADLINE_MS (3 s), so a dead dashboard never holds the leave."
  - "A call refused for the unknown background key is made once and never retried without the key (DX-5062)."
  - "What the person types is reported by its origin alone: only `composer` and `bridge` are the person. Never report the words, and never let a session_connect carry the report."
  - "A hand-set mark never counts as working a card: only what the session itself does counts."
watch_out_for:
  - "The plugin pins no MCP version. A 50 Arms MCP from before the DX-5033 release refuses the unknown background key; that is one staleMcpLine sentence, never a retry."
  - "A session held for a stale MCP cannot recover by anything it runs: the desktop app's connector reconnect re-dials only a failed server, and a stale one still answers, so the plugin asks for no reconnect and exempts no recovery tool."
provenance:
  cards: [CP-103, CP-366, CP-410, DX-4235, DX-4534, DX-4951, DX-4997, DX-5033, DX-5062, DX-5093, DX-7127, DX-10106]
  plans: [PLAN-116, PLAN-151]
---

`50arms/hooks/register.tsx` also keeps the dashboard told what a plan-connected
session is doing, so the dashboard can show the session's running work and nudge
an idle one. Each report is a hook of the module and none a script. The pure
parts are `50arms/hooks/reports/*`; every `$` call stays in `register.tsx`.

This page explains the reports: what each one sends and when, what each needs of
the plan state the module holds, the checks that run when the session stops, and
the agent pause. A **report** is one call to the dashboard through the session's
own server (`$.mcp.call` of the plugin's `50arms_api` tool). A report the
dashboard does not take is a toast, never swallowed. What the module has opened is
remembered in `$.state` `reports`.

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
- The ready-cards check runs unless the session is known to be on no plan; its own
  read asks the dashboard which plan the session is on. It also names (CP-103,
  DX-7127) the plan's ToDo cards whose plan review can run now while their build
  waits on a `depends_on` / `conflict_on` card: the card read's `review_runnable`
  flag with `next_pre_gate` as the gate, no session holding the card and no live
  dispatch on it, a ready card listed only as ready, and a card with only
  `plan-design` pending never (the dashboard never flags it; it waits on a person).
  One block carries the ready reason, then the review reason.
- **Held-idle check** (`hooks/reports/held-idle.ts`): in the same Stop check, a card
  the session holds that nothing is working blocks the stop once. Only what the
  session itself does counts as working a card, never a mark an agent sets by hand:
  its tools and sub-agents already show the work, and a hand mark goes stale when
  the agent forgets to clear it.

## The reports themselves

- **Activity** (`POST /api/plan-sessions/me/activity`):
  - a sub-agent's start at `classic.SubagentStart`;
  - its end at `turn.complete` with an `agentId` (a clean end or a failed one);
  - a background shell's start at `tool.call` when the call's result names a
    `backgroundTaskId`, labelled by the call's own `description` redacted
    (`hooks/reports/label.ts`, a port of 50 Arms' telemetry `redactLabel`/`labelOf`,
    pinned by that package's own cases in `tests/reports-label.test.tsx`; never the
    command);
  - that shell's end at the first `classic.Stop` or `classic.SubagentStop` whose
    `background_tasks` no longer lists it as running;
  - a running sub-agent's own tool calls re-post it as alive, at most once per 60 s;
  - a new process's list of live sub-agents, described next.
- **Ready-cards check** (DX-4534): at a `classic.Stop` of the plan-connected main
  session that is not already a stop-hook continuation (`stop_hook_active`), it
  reads `GET /api/plans/mine`, then `GET /api/issues` for each board of the plan.
  When ready, unclaimed cards wait, it returns `{block: <reason>}`: up to 5 of them
  by name and one line saying what to do. A read that fails lets the stop happen; a
  signed-out session says nothing; any other failure is one toast.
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

### What the person typed (CP-366, CP-410)

Only the plugin sees what a person types, so it tells 50 Arms with
`POST /api/plan-sessions/me/person-message`: `ready` when that one word is the whole
message, `other` for anything else. The words themselves are never sent. The pure part is
`hooks/reports/person-message.ts`; the calls are in `register.tsx` (`reportTyped`).

The report has one effect (DEC-6711). After a job the agent agrees to clear its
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
- The ready-cards check first reads `GET /api/plan-sessions/me/pause`. An unexpired
  agent pause: the Stop reminder allows the stop (and makes no card read).
- The plan-tab keepalive ignores the pause (DX-5093: it costs no model turn).
- A 404 whose body carries the stable `message_id`
  `issuesDb.sessionNeverRegistered` (never its English text) is a session with no
  pause (free, quiet); any other failed read, another 404 included, is a skipped
  check (Stop) or a retried attempt (keepalive), never a guess.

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

---
id: topic.update-in-place
type: Topic
title: "A desktop session updates in place onto a new version: the update steps, the server step, the root file and the platform server's start entry that never changes"
summary: "How an open desktop session installs a new plugin and platform MCP server and swaps its own server without being replaced: the trigger, the step names and reports, loading the installed plugin, the ready, the server step's four parts, the compaction step, a session the event stream refuses, reloads, the root file and the fixed start entry."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/update", "50arms/scripts", "50arms/scripts/lib", "50arms/.claude-plugin", "50arms/tests"]
why_it_matters: "An open session keeps the platform MCP server it started with, so after a release raises the floor the dashboard refuses that server's calls to a raised endpoint. The update path swaps the server under a running session, and the start entry is what makes that possible without restarting every session. Starting a second session, changing the start entry, or ending the wrong process loses work or leaves sessions signed out."
rules:
  - "Update a session where it stands: start, detach, pin or archive no session for an update, and wait for no running work."
  - "The platform server's start entry (command, args and env of mcpServers.platform) names no version or folder and never changes, except in a release made with the operator present. Anything new goes into the launcher."
  - "The start script is one line with no ${, no line break, no double quote and no command metacharacter."
  - "End the session's own server and no other: proveOwnServer is the one proof, checked right before the end, and the end is SIGKILL on every system."
  - "After a failed or skipped update the compaction or clear reports nothing, and whatever goes wrong the compaction or clear still runs."
  - "Never take a second way after a failed check (PLAN-169 RULE-3)."
  - "While an update is under way no message says to restart the session, start a new one or revert the plugin release: a fix that a newer plugin or a new server brings is named through fixFor."
watch_out_for:
  - "UNVERIFIED live: an update at a clear, the recovery from a plugin load the app missed, and a failed start after the check passed (Claude Code may keep a failed start of a stdio server, EV-759). The update at a compaction ran whole in live sessions (EV-1031, EV-1591)."
  - "A resumed command-line session, a resumed session whose previous engine crashed, two engines running one session id, and a session whose hooks module does not load each hit a known limit, listed below."
  - "The proof walk is best effort and never ends a server that is not a descendant of the session's engine."
provenance:
  cards: [CP-241, CP-307, CP-343, CP-367, CP-378, CP-384, CP-385, CP-387, CP-389, CP-413, CP-427]
  plans: [PLAN-169]
---

A Claude Code session that signs in to 50 Arms runs a **platform MCP server**: a
process the plugin starts, which carries the session's calls to the 50 Arms
dashboard. An open session keeps the server it started with. After a release
raises the **floor** (the lowest platform MCP version the dashboard accepts), the
dashboard lists the session as behind ("Upgrade required") and refuses that
server's calls to a raised endpoint with a 426 `mcp_outdated`. This page explains
how the plugin updates such a session where it stands (CP-241, PLAN-169): it
installs the newest plugin and platform MCP server, ends the session's own old
server, lets Claude Code start the new one, and compacts or clears the
conversation, all without replacing the session by a copy of itself.

No session is started, detached, pinned or archived for an update, and nothing
waits for running work: sub-agents and background commands go on through it.
`hooks/update/session-update.ts` is the pure part (the rules, the report bodies,
the checks, the tries, and the names of the root file and the pointer file). Every `$` call
is in `50arms/hooks/register.tsx` (`noteOutdated` through `onSessionLoad`). The run
is the `sessionUpdate` atom (`$.state`, carried across a /clear like every atom).
The scripts are in `50arms/scripts/`.

## The trigger

Every dashboard answer the session gets is checked by `outdatedSignalOf`: the
plugin's own `api()` call, and the model's `50arms_api` or `session_connect`.

- An ok `GET /api/plan-sessions/me` whose `clientVersions` is `outdated: true` names
  the release (`releaseOfClientVersions`), keyed by the floors the session must
  reach.
- A 426 `mcp_outdated` names only one endpoint's floor, so it names no release and
  instead asks for that row read (`askRowRead`).
- An update starts once per release, on a desktop-hosted session only
  (`desktopHosted`; a headless dispatch never updates), in every permission mode. A
  higher floor while the session waits is a new release and starts again.
- It never starts while any step of the run under way works (`busy`): there is one
  owner per step, and the next row read after the step ends starts it.
- Every write of a step lands only on the run of its own release (`updateOwned`), so
  a step whose run was replaced writes and reports nothing.
- The hooks never call the heartbeat.
- **A row that says the session runs the versions it must ends the update**
  (`endCurrentUpdate`, CP-389): one that holds a failure, and one that still waits for a
  compaction, since the server may have been started again on the new version some other
  way. Every such row read also drops an owed reason ("Why the update still waits"), with or without a run. The run is dropped, so a later row that lists the session behind starts an update
  again, at the same floors too. The relay reads that row at a server's first answer, and at
  its first after a silence, for an update that waits or gave up.

## Every stop has a next try or an error (CP-389)

No place where an update can stop may leave the next try to an event that may never
come (a ready, a turn, another read of the row). Each has a try the session makes by
itself, or an error.

| The update stops because | What moves it on |
|---|---|
| the event stream refuses the server before any row read named a release | the row is read at once, and again on the relay's backoff until it answers (`stoppedForUpdate`) |
| an install failed, or got a server older than the required version | 7 tries ("The install"), then an error |
| the app did not load the plugin | 5 asks ("Loading the installed plugin"), then an error |
| the dashboard did not take a report the session depends on, whatever the reason: `waiting`, which makes it order the compaction, or the failure of a step with no try left | the report is owed from the write that moves the run there (`unreported`), and is sent again after growing waits, at most 15 minutes, until it is taken (`untilReported`), also after a reload; a `waiting` refused because the `update` report was lost is sent after that one again |
| the notice of a refused session was not told (no bundle, a prompt not taken, a reload on the way), or its 4 hour pause runs | the notice counts as told only once Claude Code's prompt call was made, is owed again when that call is refused, and the idle check runs while one is owed (`owesNotice`) |
| the server step or the compaction failed, and the row lists the session behind | back to `waiting` through the install; 50 Arms orders the compaction |
| the server step or the compaction failed, and the row could not be read | 6 tries of the session's own ("A server that never answers"), then an error |
| the plugin reloads | "Reload" below |

**What an error says, and to whom (CP-413).** 50 Arms gets a code and never the words of
a failure, which can quote a program's output (`hooks/reports/failure-codes.ts`). The
session keeps both on the run (`failed: {report, reason}`), and tells its agent the words
(`tellUpdateError`). When the row could not be read either, the dashboard can show
nothing, so a toast tells the person too. An error at `server` with a compaction or clear
still to come is kept for after it instead ("Why the update still waits"), since that
compaction would summarise it away.

| Code (`failed`) | The step failed because |
|---|---|
| `install_failed` | the install script failed or could not run |
| `plugin_not_loaded` | the app did not load the installed plugin |
| `version_not_published` | npm did not have the required version yet: the install, or the start check, found an older server (CP-427) |
| `server_start_failed` | the new server did not pass its start check |
| `server_not_replaced` | the session's own server could not be named, proven or ended |
| `server_not_current` | the new server did not pass the checks after the end |
| `compaction_failed` | the compaction or clear failed, was skipped or gave no result |
| `unknown` | a fault that fits none: an unexpected throw, or a reload that cut the server step off |

`install_failed`, `server_start_failed` and `server_not_replaced` carry the failed
script's exit status after a colon (`install_failed:1`). The sets are the platform MCP
package's (`reported-failures.ts` in 50 Arms); 50 Arms keeps any other value as `unknown`.

## Why the update still waits (CP-427)

A failed server step or compaction of a session that is still behind is not an error, but
it must not be silent either. `failStep` reports the failed step with its code first, and
only then starts the update over through the install. 50 Arms keeps that reason beside the
waiting update.

The agent is told the words, with what npm lacked when that is the reason, and what tries
the update again: the session by itself, or, for an update left at `waiting`, only its next
compaction. A compaction replaces the conversation with a summary, so a
text given before it ends would be lost. The words are therefore kept in `$.store` under
the desktop session's host id (`owedReasonKey`, `OwedReason`), the newest only, for
`UPDATE_ORDER_PAUSE_MS`. They outlive a reload, a replaced run and a clear that ends the
process.

- **Written** (`oweReason`) when a failed server step or compaction is judged, before the
  report; when a compaction tries nothing because the session's row gives no verdict or a
  fault comes before the server step; and for an error at `server` with a compaction still
  to come. A failure judged again by a try of the session's own is not written again.
- **Told** once, in the context of the next prompt that enters (`onPromptStamp`) or of the
  main conversation's next tool result (`onToolStamp`), whichever comes first, and then
  deleted. Both are needed: Claude Code does not run the plugin's prompt hook on a prompt
  the plugin submits itself (EV-1145), and that is what wakes an idle agent after a
  compaction. A hook claims the reason before it reads it (`claimOwedReason`), so tool
  results that land together tell it once. A prompt dropped beneath does not use it up, and
  while a compaction or clear is under way or owed (`owedReasonNow`) it is left for the
  next. A session known to owe none reads no store at a tool call (`noReasonAt`).
- **Dropped untold** once the update is applied: it ends `done`, a row says the session is
  current (also in a new process with no update run), a clear's new process reports `done`, or a clear starts after a passed server
  step. Also when the update ends in an error, which is told on its own.

A session with no desktop session id has no place to keep the words; it is told at once.

## The steps and their reports

The steps are the progress route's names, reported with `POST
/api/session-restart-progress` `{step, failed?, installed?}`, in order `update`,
`waiting`, `server`, `compact`, `done`. The route takes the step after the last
reported, or that step failed, or a failed step again.

- `update` installs the newest plugin and platform MCP in the background
  (`scripts/update-for-restart.mjs`, following the session folder's own release tag,
  `distTagChoice`), and then waits until the session runs the installed plugin
  ("Loading the installed plugin" below). A failed install is tried again ("The
  install" below).
- An install that got a platform MCP below the version the row requires, or names none,
  is a failed install (`installedServerFailure`, CP-427): a newly released version can
  reach npm after 50 Arms orders the update. It is never reported `waiting`, which would
  order a compaction that cannot apply it, and no other one for 4 hours. Only the server
  is compared, never the plugin's version.
- `waiting` is reported only then. It carries what the install got (`installed: {platform_mcp, plugin}`), which
  makes 50 Arms tell the agent. The plugin sends the agent no text of its own, and
  nobody is asked anything. A session that waits for its next compaction shows
  `waiting`, however long that takes, never failed.

## The install (CP-384)

On a marketplace install the plugin is updated in every row of Claude Code's record of
installed plugins (one for the person, one per project folder that has its own install),
and the platform MCP is installed. The order is: the row this session loads, the platform
MCP, then every other row. Only the first two can fail the install. Another project's row
whose command fails is named in the script's `detail`, and that project's own sessions
install it for themselves (CP-389). No other row is begun after `OTHER_ROWS_WINDOW_MS`
(2 minutes), because the whole script is ended after ten. A command cannot start in a
folder that does not exist, and a removed git worktree leaves its row behind, so a row
whose folder is gone is left out and named too; the record itself is not changed.

**The row a session loads (CP-385, EV-1960).** Several rows can apply to one session: the
person's, the project's, a git worktree's own. Claude Code loads exactly one: the first,
in the record's order, that is the person's or belongs to the same git repository as the
session's project folder, whatever the folder of the repository (outside a repository only
the very folder counts). `plugin update` picks the row it updates the same way within its
scope. So a later row of a repository, such as a worktree's own, is neither updated nor
loaded, and the command answers "already at the latest version" for it. `loadedRow`
(`scripts/lib/plugin-update.mjs`) is the one place that holds this rule. Measured on
Claude Code 2.1.347; it is not documented and can change.

- What the install reports as installed (`installed.plugin`) is the version of that one
  row, never a list of every row.
- A row the command answered for and left on another version is named in `detail`. It is
  left as it is: no session loads it.
- When the folder of the row this session loads is gone, the command runs from the
  session's project folder, which reaches the same row.
- The install and the reload check are made for the project folder (`$.session.root()`),
  never for the folder the shell stands in, which does not decide what is loaded.

50 Arms orders a compaction only once the install succeeded, so nothing from outside
moves a failed one on. The session tries it again by itself:

- **The tries:** `INSTALL_TRIES_MAX` (7) in all, the waits 2, 4, 8, 16, 32 and 64
  minutes, about two hours together (`installWaitMs`), judged by the wall clock, also
  while the session is idle. A ready during a wait installs at once, and its failure
  counts as one of the tries.
- **A reload keeps them:** the run holds the count and the time of the next try
  (`retry`, `retryDue`), because another session's install reloads the module;
  `resumeUpdate` waits on from there. A failed install with no try left makes one more at
  a reload, since the reload says that an install on this computer just worked.
- **Until the last try** nothing is reported failed and the update counts as under way
  (`updateUnderWay`), so no message says to restart.
- **The error:** the last try failed, or the script marked the reason `final: true` (the
  record lists no install of the plugin). `update` is then reported failed with its
  code, and the agent is told the reason. The next ready still makes one more try.
- A version npm never gets is such an error (`version_not_published`) after the last try;
  only the next compaction or a reload of the plugin tries again.

## Loading the installed plugin (CP-367)

A marketplace install rewrites Claude Code's record of installed plugins
(`installed_plugins.json`). The desktop app watches that file and sends every open
local session one reload about 7 s after its content changed, held back while the
session's turn runs (EV-796). The new server starts from the plugin folder the
session runs, so a compaction before the reload cannot do the update. `waiting`
makes 50 Arms order a compaction, so a session reported `waiting` too early compacts
for nothing.

`finishInstall` therefore asks `check-reload.mjs` first: the plugin version the
session runs (its own manifest) must be the version of the row Claude Code loads for
the session ("The row a session loads" above). A plugin folder always passes.

- **The reload comes:** it ends the module that waited. The module it starts finds the
  run at `update` with its install ended (`installed` set), and `resumeUpdate` goes on
  at `finishInstall` with no second install.
- **The reload was missed:** the app sends it once per change of the record, and
  installing a version already there changes nothing, so it would never come.
  `untilLoadMissed` counts it as missed once the session was idle for
  `LOAD_IDLE_MS`, or ended `LOAD_TURN_ENDS` turns, after `LOAD_SETTLE_MS`. Then
  `ask-reload.mjs` gives the plugin's own entries a new `lastUpdated`, which changes
  the record, and the app reloads every open session on the computer. The wait
  after each ask is twice the one before it, about 6, 12, 23, 46 and 93 minutes, 3
  hours in all (`loadWaitEnds`). The run keeps the version asked for, the number of
  asks and the time of the last (`load`), because each ask reloads the module; a
  version installed meanwhile starts over. A higher release takes the run over during
  this wait (`startsUpdate`), which no other busy step allows. A hook has no
  other way: `/reload-plugins` is refused in the app's sessions, and a changed plugin
  option reloads the old folder.
- **A check or an ask fails** (CP-383): the record is one file every session on the
  computer shares, so a script can meet it locked or cut off, or time out. Such a
  failure ends nothing. `pluginLoaded` makes the check up to `LOAD_CHECKS_MAX` (3)
  times, `LOAD_TICK_MS` apart; after that it counts as not loaded, and the tries go
  on. An ask that failed is one of the 5. Only a reason no later try changes ends
  the wait at once: the script marks it `final: true` (the record lists no install
  of the plugin, or none that covers the session's folder).
- **It still does not load** after `LOAD_ASKS_MAX` (5) asks: `update` is reported failed,
  naming both versions, and the toast shows it. The session is never ordered to
  compact. The next ready installs again, which asks again only for a newer version,
  and a reload that comes late goes on to
  `waiting` (`resumeGivenUpLoad`).

The plugin version the dashboard shows for a session is the one its *server* was
started with, so it stays old until the server is replaced. It does not say which
plugin version the session's hooks run.

## At any compaction of the main agent (CP-460)

Every compaction of the main agent that goes ahead applies the waiting update first and
waits for it: one Claude Code starts by itself (also one passed because holding it would
end the session) and the person's `/compact` (`compactMain`). A refused proposal, a
`precompute` and a sub-agent's compaction apply none. The compaction runs also when the
update failed. With no update to apply, or one another task works on, it starts at once.

- The update step is the one of a ready (`updateFirst`), with `how: 'hooked'`: the plugin
  starts no compaction for it, also after a reload.
- A hook has 10 s of its own time, so the step runs detached and the hook waits in 2 s
  steps (`waitForHook`): a helper process still running holds the next turn back.
- `judgeHooked` judges step `compact` once the compaction came back or the engine gave the
  hook up.
- The plugin's own `/compact` tries nothing more: `runOwnCompact` marks it, and the next
  `manual` event uses the mark up. The command ends once its compaction is over, or at
  once with no event when there is nothing to compact, and then clears the mark (EV-4016).
- After a compaction Claude Code starts in a turn, the first request still has the old
  tool texts, and a session with tool search off keeps them until its next compaction.

## At a ready

The one function `updateBeforeAct` (through `actWithUpdate`) replaces the server
first, then the compaction or clear runs. It is used at the three places the plugin
acts on a ready: `startReadyCompaction` for a `/compact` and for a clear the agent
chose, and `runReset` for the ready list's clear.

It reads the session's own row first, and `readyAction` decides:

- a failed `update` starts the install again at once (the compaction or clear runs alone and
  reports nothing);
- `waiting` runs the whole server step when the row lists the session as behind;
- a failed `server` runs the whole server step again unless the row says that the session
  runs the versions it must. A row that could not be read counts as no verdict and the step
  runs: the server that failed may be why the read got no answer (CP-387);
- a failed `compact` runs only the compaction (reported `compact` again);
- an install still running, or not loaded yet, means the compaction or clear runs
  alone.

When this compaction tries nothing and the update stays `waiting` because the row gave no
verdict, or a fault came before the server step, the agent is still told why ("Why the
update still waits").

After a failed or skipped update the compaction or clear reports nothing (no
`compact`, no `done`): the route would accept them after a failed `server` and the
retry's `server` would be refused 409. Whatever goes wrong, the compaction or clear
runs (`actWithUpdate` always calls it).

`startReadyCompaction` takes `clearInProgress` before the release is spent on both
branches (`withGuardUntilTaken` gives it back if the act throws before taking over),
so the ready loop's clear and a second released compaction never act beside an
update. The act gives it back once its `/compact` has been started or its clear has
ended, never after the judgement, because a compaction queued behind a person's turn
would hold the ready list's clear for minutes. A clear whose moment passed (a turn
began) becomes a compaction; the act's `hasRun` says the session has an update run,
so time may have passed and the idle check is made again.

## Step `server`

Each script is bounded and prints its own JSON outcome line. The step has four
parts, in order.

1. `check-server-start.mjs`: the start entry itself (manifest command, args and env)
   is started once as a check, so the start script, the launcher and the server are
   all checked. It must print this session's plugin folder, answer `initialize` and
   `tools/list`, announce a version at or above the row's floor, and stop cleanly
   when its input closes (waited for until gone). Otherwise the whole tree is ended
   (`taskkill /T /F` or the process group's SIGKILL, because the launcher runs the
   server as its own child) and the step fails. A version below the floor is named in the
   script's outcome (`version`), and the step fails as `version_not_published`.
2. The root file is written once more (see "The root file" below).
3. `end-own-server.mjs` ends the session's own server and no other. The pointer file
   `~/.config/danxbot/session-hosts/<CLAUDE_CODE_HOST_SESSION_ID>.json` names the
   server's pid, and `proveOwnServer` (`scripts/lib/own-server.mjs`, the ONE function
   of the proof, checked right before the end) walks that process's parents up,
   however many steps (a shell prefix, a Windows node run through cmd.exe or a
   version manager's shim may sit between), until one is this session's engine
   (`CLAUDE_PID` of `$.process.hookEnv()`). A process with no or an unreadable
   parent, a loop, or a chain that does not reach the engine ends nothing and fails
   the step. The end is `SIGKILL` on every system, never SIGTERM or SIGINT: a clean
   stop deletes the pointer file and a cleared session would come back signed out.
   The launcher and any wrapper end by themselves.
4. `checkNewServer`, tried until `AFTER_END_WAIT_MS`: the plugin's own call gets an
   answer (Claude Code starts the server again by itself for a call made after the
   old one is gone), the row names the same agent and hold, and `$.tool.list()` has
   `restart_notice` whose description starts exactly `@50arms/platform-mcp <version>.
   ` with the row's version. Only that marker counts as proof that the server
   switched.

**A server that never answers (CP-387).** It is UNVERIFIED whether Claude Code ends a
call that gets no answer, so the plugin puts a limit of its own on every read the step
waits for: `STEP_READ_TIMEOUT_MS` (20 s) on each read of the session's own row
(`readOwnRow`: before the step, in the checks, and when a failure is judged) and on the
tool list. A read that comes too late is no verdict. The step then ends as failed with
the reason kept on the run and nothing reported failed, and the compaction or clear runs.

The next ready is a call through that same silent server, so the session tries again by
itself (`retryStepAt`, CP-389): `SERVER_TRIES_MAX` (6) tries in all, the waits 1, 2, 4, 8
and 16 minutes (`serverWaitMs`), longer together than the 15 minutes for which Claude Code
leaves a server that failed to start alone. Each try reads the row first:

- it says the session runs the versions it must: the update ends;
- it lists the session behind, so the server answers: the failure is judged after all, and
  the session goes back to `waiting`;
- no answer: the whole server step runs again (`retryServer`), with no compaction after it,
  and once it passes the update is `done`. The version to reach is kept on the run
  (`minimum`).

After the last try the error is shown in the session. A row read that answers after that
and still lists the session behind starts the update over (`startsUpdate`). A step
`compact` whose failure could not be judged waits for the same tries, and only its
judgement is made again. A ready that does get through still runs the step at once.

## Step `compact`

`compact` is reported before the compaction or clear starts, and the judgement
follows it. A clear is judged by the session's id changing. A compaction is judged
by the result `session.compact` settled for the main agent (`noteStepCompaction`); a skip or an error is a failed step, never a done one. Then
`done` is reported.

A clear can end the session's process and take `$.state` with it, so a clear's step
keeps a mark in `$.store` under the desktop session's host id (`updateMarkKey`), and
the new process's first start reports `done` from it (`finishMarkedUpdate`).

## A session the event stream refuses (CP-307)

The dashboard's event stream serves no platform MCP server below its own floor. That
floor is never above the one that starts the update, so every session the stream refuses
has an update due. Such a session's server stops listening: the relay's wait answers `{stopped: {reason: 'mcp_outdated', detail,
fix}}`, read into the `stopped` answer's `reason` and never matched on the fix text.
It then hears neither the request to compact for the update nor the compaction's
release. The old server's own fix text sends the agent to restart the session or
reconnect in /mcp, which PLAN-169 RULE-3 forbids, and cannot be changed in a running
session. So the plugin carries both over channels a cut-off server still has.

### The notice

`stoppedForUpdate` (in `handleAnswer`) records the stop in the `outdatedStop` atom
and, while the update is installing or waiting, holds that text back. When no update is
under way the stop can be the first the session hears of a new version, so it reads the
session's own row at once, which starts the update (CP-389). A row that cannot be read
tells the agent only that its events are delayed, and the relay asks again on its backoff.

- `noteUpdateReady` tells the agent the bundle's `session.update_ready`
  (`plugin.prompt`; slots `ready_path` and `notice_label`, `UPDATE_READY_SLOTS`) once
  when the update waits (right at the stop, or when `installUpdate` reaches `waiting`
  later), inside the running turn when there is one (`entersTurn`, CP-383) and
  waking an idle session, and again once at each main-loop turn begun by anything but the plugin's
  own prompt (`updateNoticeAtTurn`, from `onPromptStamp`), until a ready is accepted
  (`heldRelease`).
- The text says it comes again on every turn. A ready the dashboard refused before it
  had asked (EV-1483: `409 compaction_not_enabled`) must not use it up.
- **A compaction that left the update waiting** ends the notice for the same installed
  versions for `UPDATE_ORDER_PAUSE_MS` (4 hours), or until others are installed
  (`updateOrderDue`; the run's `tried`, written as the compaction starts). The
  dashboard holds its own order back by the same rule. Without it a session whose
  server step keeps failing would compact on every turn (CP-367). Once the pause has
  passed an idle session is told again, once (CP-389).
- The plugin's own prompt arms nothing, so the notice never starts a turn that tells
  it again.
- The relay stopped again (a connect or a load started it again) is the same stop and
  claims no second notice.
- An install that failed with no try left tells the held stop in the server's own words
  (`tellHeldStop`).
- A session under no compaction handshake (its control file says `control: null`) is
  told the notice like any other (CP-343: its ready is answered with a release too).
- **When it counts as told:** once Claude Code's prompt call was made, as the relay counts
  an event (`topic.plan-event-relay`), never when that call settles, which it may not do
  after a reload. Until then the notice on its way is held in the module's memory, so a
  reload before the call finds it still owed. A text the bundle cannot be read for, or a
  refused call, leaves it owed with no toast, and `syncCompaction` tries again at every turn
  and idle check, after a refused call only once a growing wait of 1 to 15 minutes has passed.
- Each install that reaches `waiting` owes a notice of its own, whatever the agent was told
  before (an earlier version's notice, or the server's own words after a failed install).
- A stop with no update to start (a session that is not the desktop's, one whose row says it
  runs the versions it must, or one whose update ended in an error) is told in the server's
  own words.

### The release

The dashboard adds `release_id`, `release_mode` and `release_expires_at` to the
answer of the agent's own `POST /api/plan-sessions/me/compaction-ready` (null for a
sub-agent's ready).

- `onAckCall` (`noteReadyAnswer`) keeps it in the `heldRelease` atom whether or not
  the relay streams (CP-343: a session with no handshake has no control on its
  stream, so the answer is its only carrier), and arms the idle check.
- `currentRelease` and `spendReadyRelease` act on it exactly as on the control file's
  release (`waitingRelease`: the file's first, then the held one; one spent record
  under `usedReleaseKey`, one `claimedRelease` claim). A later stream copy of the same
  id is therefore never spent twice, and the server step and the compaction run as
  for any session.
- After a passed server step the relay starts again for the new server
  (`resumeRelayAfterReplace`).

## What a message names as the fix while an update is under way (CP-378)

A running session updates in place and in no other way (PLAN-169 RULE-3). So while an
update is under way no message of the plugin says to restart the session, start a new
one or revert the plugin release.

- **Under way** (`updateUnderWay`): the install runs, the update waits for the next
  compaction, or the server is being replaced. A failed install or replacement is under way
  while a try is still to come.
- A message whose fix is a newer plugin or a new server takes its fix from
  `fixFor(underWay, fix)`: `UPDATE_FIX` ("this session's update is applied at its next
  compaction") while one is under way, else `fix`. In `register.tsx`, `fixNow` asks the
  run inside an `update`, so an update another hook started since is seen.
- **Never a promise with no update left** (CP-389): for an update that waits, `fixNow`
  first reads the session's row, which ends the update of a session that runs the required
  versions already (`updateIsComing`). Every message, the hold lines and the stale server
  line too, also asks the session's tool list (`isUpdating`): one that names a server at
  the version to reach proves that nothing is left to apply, and needs no answer of the
  server. The list names no plugin version, so for an update that only the plugin's
  required version started, the session's row alone can tell: the relay reads it at the
  server's first answer.
- These are the hold lines `plugin_outdated`, `stale_mcp` and `relay_broken`
  (`HOLD_FIXES`), `staleMcpLine`, the unreadable compaction file of an older server, a
  queued event the plugin cannot read, the server's stops `credential_mismatch` and
  `relay_failed` (`SERVER_RESTART_REASONS`), and a state a release below 0.20.0 left.
- **The restart notice of a session start** (CP-383): the server puts the fix of each
  earlier session it could not ask about inside the stop's `detail`. While an update
  is under way `detailFor` replaces the fix of a `SERVER_RESTART_REASONS` reason
  there, found by the reason and never by the fix's words.
- An event relay stopped for an outdated server, by the server or by the plugin's own
  check (`relay/answer.ts`), is `MCP_OUTDATED_REASON`: the agent gets the notice above,
  and the band names `UPDATE_FIX`.
- **The update really is the fix.** The kept event queue the plugin cannot read is
  dropped as the old server ends (`resumeRelayAfterReplace`; the new one sends every
  event past the stored cursor again), and what a release below 0.20.0 left unreadable
  goes with the conversation the compaction replaces (`nothingTold`).
- A message the update does not help names its own fix in every session: the start-up
  lines (`STARTUP_FAILURE_LINE`) and the auto mode block (`BLOCKED_LINE`,
  `CLASSIFIER_FIX`).

## Reload

The desktop reloads the plugin into every session about 7 s after any new version is
installed, so the hooks module can change between two steps. `resumeUpdate` goes on
with the run a load finds (its task died with the old module), by its step:

- at `update`, the install runs again (what is installed is skipped), or, when it had
  ended, the step goes on ("Loading the installed plugin"); a failed install waits on for
  its next try ("The install");
- at `server`, the step fails, and the compaction or clear the ready chose, which was
  never started, starts now (`startOwedAct`; none for a `hooked` one). `clearInProgress` is held from before the
  step is judged until the command comes back, so no prompt takes the owed reason in
  between;
- at `compact`, the step is continued, not failed: the compaction or clear starts if it had
  not, and the step is judged by what it comes back with;
- at `waiting`, nothing, unless its report is still owed, or the server step had just taken
  the run: then a ready's claim runs the whole update again (below);
- a step that failed waits on for the session's own next try.

**The ready's compaction is owed from the claim on (CP-389).** The release is spent
before the update's first step marks the run busy, and the row read in between can take
20 seconds. So the claim itself (`claimedRelease`) says what the release starts (`how`)
and whether that has started. `resumeClaimedAct` finds a claim not started after a
reload, whatever the run's step, and runs the update and the compaction or clear as if
the reload had not come. The claim is marked started right before the command, so it runs
once. The ready list's clear needs none of this: its release is spent only after it ran.

The run lives under the `sessionUpdate` key; a restart into a copy under the old key
is never read.

## The root file

The root file, `<CLAUDE_PLUGIN_DATA>/session-roots/<session id>` (one line `{root,
writer}`), is how the fixed start entry finds the plugin folder the session runs.

- The hooks module writes it (`noteRootFile`, whole in one `$.fs.write`; `$.fs` has
  no rename) at every load before its other start work, whenever the session's id
  changes, and right before step `server` ends the server. The id changes at
  `session.load` (pass-through, after `next(e)` resolves `{id}`): `/resume`,
  `/clear`, `/branch`, `/btw`, `/rewind` and a plan swap. A failed write never vetoes
  the swap.
- `scripts/session-roots.mjs` deletes files (`$.fs` has no delete). Every load sweeps
  the files whose writer no longer runs. A `session.end` whose reason ends the
  process (`PROCESS_ENDS`) drops every file its own engine wrote, as the first step
  of that branch, never at a `clear` or a `resume`.

## Known limits

- A resumed command-line session (`--continue`, `--resume <title or path>`) starts its
  server under the process's first id before it switches to the resumed one, so its
  start waits 15 s and fails and it has no 50 Arms tools until Claude Code retries
  the server 15 minutes later.
- A resumed session whose previous engine crashed (its file not yet swept) and whose
  pid another process now holds reads that file as live.
- Two engines running one session id share one root file.
- A session whose hooks module does not load gets no root file, so its platform
  server does not start.
- The proof walk is best effort ("do your best to restart the MCP server for the
  targeted session"): it never ends a server that is not a descendant of the
  session's engine.

### What ran live, and what has not

The whole update at a compaction ran in live desktop sessions, each going on as the
same agent on the same plan, with nobody asked:

- EV-1031: platform MCP 0.1.738 and plugin 0.17.202 to 0.1.763 and 0.20.1, every step
  from `update` to `done` in 4 min 57 s.
- EV-1591: a session below the event stream's floor, platform MCP 0.1.811 to 0.1.821
  and plugin 0.26.0, `done` after 155 s, never told to restart or reconnect.

UNVERIFIED live, since no record shows it:

- An update at a clear, the agent's own or the ready list's (EV-1031 ran the
  compaction only).
- The recovery from a plugin load the app missed (CP-367).
- A failed start after the check passed (Claude Code may keep a failed start of a
  stdio server, EV-759). Never a second way after a failed check (PLAN-169 RULE-3).

## The platform server's start entry never changes (CP-241, DEC-5395)

`mcpServers.platform` in `50arms/.claude-plugin/plugin.json` names no version
folder, so no new plugin version (this plugin's install, a person's or Claude Code's
auto-update) restarts an open session's server: Claude Code restarts a server at a
plugin reload only when its compared settings (command, args, env) differ.
`command` is `${FIFTY_ARMS_NODE:-node}` (the Node a machine names for the plugin, else
`node`: `topic.plugin-node`), `args` are `--input-type=module --eval <the start script>`, and
`env` sets `CLAUDE_PLUGIN_ROOT` to the fixed text `50arms-start-entry` (replacing
Claude Code's own value, the version folder) and `DANXBOT_PLUGIN_DASHBOARD_URL` as
before.

**Nothing in it names a version or a folder: the entry, the start script, the root
file's place and the launcher's path inside a version folder
(`scripts/dashboard-mcp-server.mjs`) never change, except in a release made with the
operator present.** That release restarts every open session's server once, at its
next plugin reload, and Claude Code stops the old server cleanly, so a session
cleared since it started comes back signed out and asks for access (DEC-5393).
Anything new goes into the launcher.

- **The start script** is ONE line with no `${` (Claude Code expands `${NAME}` in
  args), no line break and no double quote or command metacharacter (a `node` that is
  not an `.exe` runs through `cmd.exe`, which ends a command at a line break;
  `CLAUDE_CODE_SHELL_PREFIX` runs a shell). It reads
  `<CLAUDE_PLUGIN_DATA>/session-roots/<CLAUDE_CODE_SESSION_ID>` (the id Claude Code
  puts in the server's environment at every start; an id that is absent or holds
  anything but `A-Z a-z 0-9 _ -` fails the start at once with one stderr line), skips
  a file whose writer no longer runs (`process.kill(writer, 0)`, `EPERM` counts as
  running), waits for it up to 15 s, prints the folder as one stderr line, sets
  `CLAUDE_PLUGIN_ROOT` back to it and `process.argv[1]` to
  `<folder>/scripts/dashboard-mcp-server.mjs`, and imports that launcher in its own
  process (through `pathToFileURL`), so the process tree stays engine, launcher,
  server. The session id is the only key.
- **The launcher keeps the whole start inside Claude Code's 30 s limit** (a failed
  start is recorded and the server skipped for 15 minutes): it never waits for the
  refresh and runs the recorded version at once, so a start that waited for the root
  file still has the rest of the limit for the server itself.

## Tests

- `50arms/tests/session-update.test.tsx` (pure), `plugin-update.test.mjs` (the install
  script).
- In the kit, `compactHold` and `clearHold` hold a `/compact` or `/clear` command, and the
  context a prompt answers shows an owed reason.
- `50arms/tests/session-update-hooks.test.tsx` (the kit: `d.world.processes['node
  <script file>']` answers each script, `noticeDescription`, `clientVersions`,
  `apiHangs` for a server that answers no call; a
  session the stream refuses: `d.relay.server.stopped`,
  `d.world.bundle.events['session.update_ready']`).
- `compaction-control.test.tsx` (the release of the ready answer, pure),
  `own-server.test.mjs`, `start-entry.test.mjs`, `check-server-start.test.mjs`,
  `session-roots.test.mjs`, and the launcher's budget in
  `dashboard-mcp-server.test.mjs`.

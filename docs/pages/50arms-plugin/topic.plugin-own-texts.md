---
id: topic.plugin-own-texts
type: Topic
title: "The texts the plugin still computes and tells itself: finished sub-agents, session start, the interim notice, the disk notice and the rebase notice"
summary: "A few agent texts stay in the plugin because the policy catalog has no event or slot for them. This page covers each one, the dashboard server names, the machine disk notice and the rebase notice."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/context", "50arms/hooks/plan", "50arms/hooks", "50arms/tests"]
why_it_matters: "Most agent texts live in 50 Arms as behavior policies. The few the plugin still computes are the ones the catalog cannot carry yet, and each one must keep its wording and its gating in the plugin or the agent stops getting it."
rules:
  - "The texts on this page are the ones the plugin computes and tells itself. A text moves to the bundle wherever the policy catalog has its event and slots."
  - "The Finished head is the plugin's own text: the bundle's subagent.stop texts follow it."
  - "While 50 Arms says the session guides a person's screen, the final result of a sub-agent starts no turn: it is stored and handed over later, exactly once. With no answer from 50 Arms, or a failed store write, it goes through."
  - "The disk notice and the rebase notice keep their own words in the plugin, because the policy catalog does not carry them."
  - "Only the usage-pacing calls ask which dashboard server the session has. Every other call uses the plugin's own server."
watch_out_for:
  - "The disk notice keeps the plugin's own words, but its measured free bytes also fill the disk_free slot for a bundle text attached to tool.after. Change the bundle text, never the notice's wording here."
  - "Whether a tool.call fires inside a sub-agent in a real session is UNVERIFIED live."
provenance:
  cards: [CP-1, CP-53, CP-144, CP-146, CP-428, DX-7767]
  plans: [PLAN-151]
---

Most of the texts an agent is told now come from 50 Arms as behavior policies
(see `topic.behavior-bundle`). A few stay in the plugin, because the policy
catalog has no event or slot to carry them yet. A text is moved to the bundle
only where the catalog has its event and slots. These are the texts the plugin
still computes and tells, each a hook of `50arms/hooks/register.tsx`. The pure
parts are in `50arms/hooks/context/*`.

## Finished sub-agents

The plugin decides which agent finished (`announcedBy`, `finishedAgentLabel`,
in `context/record.ts`). A finish only adds the agent's label to `$.state`
`finishedAgents`. The label holds the agent's description, its id and the cards
its brief and the messages sent to it named.

A technical term such as `UTF-8` has the shape of a card ref, so the plugin asks
50 Arms which refs are cards (`GET /api/issues/batch`, `cardsNamed` in
`register.tsx`) and names only those. When that read fails or takes over 3
seconds, the label names every ref and says why 50 Arms could not tell.

The main session's next prompt or `tool.call` result takes the labels once. It
carries one text: `Finished: <labels>.`, then the bundle's `subagent.stop` texts.
A background agent's final task notice is that very prompt.

A run is finished once (`endsRun`, in `context/record.ts`). A SendMessage to an
agent waits until the agent's next model request (`turn.step`) or its resume takes
it, and an end signal while it waits ends nothing: the engine resumes the agent with
that message, and the resumed run's end is the finish. The engine hands a message
over with a tool result, but the end of the tool call is no place to note it: a
hook's `read` answers the state as the hook began, so a message sent during the call
was missed and the agent counted as running for good (CP-426, EV-3088), and one sent
after the hook looked is carried by the same request. A run's second end signal
(the report of the plugin's own start and the engine's task notice) ends
nothing more. The plugin's own start tells the engine whether it runs in the
background, so it is never recorded as a foreground agent, whose every stop
would be a finish.

The brief is kept under the agent id the spawn answers, since the engine may
start the agent before the spawn answers. It stays after the finish, so a resumed
agent's next finish names its cards again; it goes when the agent leaves the spawn
record. Its list keeps card refs only: the
refs of 50 Arms' other records (behavior policies and rules, checklist items,
comments, designs and the rest) are never a card.

The catalog's `subagent.stop` has only a `sub_agent_id` slot. The plugin fills
that slot with the ids of the finished agents. So the `Finished:` head, which
names their labels, stays the plugin's own text.

## A finished sub-agent while the session guides (CP-428)

While an agent guides a person's dashboard tab on a voice call, any turn it starts
is read out. So the plugin keeps the final result of a sub-agent back: one that
finished, failed or was stopped. `context/guided-finish.ts` is the pure part.

The plugin asks `GET /api/plan-sessions/me/held` whether the session guides
(`guides`), with a 3-second deadline, once for each finished sub-agent. It never
decides this itself. It keeps the result back only on a `true` answer. On an error,
a refusal or no answer the result goes to the agent as without a guide, and a toast
says so. A signed-out session keeps
nothing back.

Two paths tell a finish, and both are held:

- the engine's final task notice of a sub-agent the main conversation started: the
  prompt hook drops it, after closing the run, its activity row and its brief;
- the report of a start of the plugin's own that goes to the main conversation
  (its own start's, or one whose calling sub-agent has ended): it is stored instead
  of being submitted or appended (`deliverOwnReports`).

A notice of a background command, a nested sub-agent's notice, an interim notice,
the word that a sub-agent waits for its own command, a report sent to a caller that
still runs and a report the engine hands back arrive as before.

Each result is a `$.store` record of its own,
`held-finish:<session>:<time>-<agent id>-<piece>`, holding the text, the finish labels
and the time. A result larger than one delivery is stored as several records, one per
piece, so a piece the session refuses is owed again by itself. The session is the host's session id, or the engine's in a plain CLI,
where a `/clear` moves the id and the records move with it. The store is their only
home, so they outlive a reload and a restart, and none is pruned by age.

A record is handed over one of two ways:

- **with the person's next message**, in its context, its `Finished:` line with it.
  The record goes once the prompt entered;
- **once no guide runs**, in a note in a running turn or a prompt. While a record
  is kept the plugin asks every 5 seconds, since not every end of a guide tells the
  session. After 2 minutes with no usable answer it hands the records over anyway.
  A delivery the session refuses is owed again. After a person's Stop, Claude Code
  refuses every prompt of the plugin until the person writes, so the plugin then stops
  asking and trying until their next message, which carries the records.

One delivery stays within 132,000 characters: whole records, oldest first, the
rest in the next one at once.

Tests: `50arms/tests/guided-finish.test.tsx`.

## Session start and sub-agent start

A session start (`classic.SessionStart`) is recorded in `$.state` as
`behavior.pendingStart`. The engine has not bound the session when the start hook
runs. So the next `prompt.submit` or main-loop `tool.call` result tells the start.

The restart notice (`restart_notice`, the MCP tool, with an 8-second deadline,
quiet for `{notice: null}`) follows a session that is on no plan at its start, its
resume or its clear.

`classic.SubagentStart` runs bound. It adds the bundle's `subagent.start` texts to
`additionalContext`.

## Interim sub-agent notice

This is CP-53, in `context/interim-notice.ts`. A `task-notification` prompt whose
note says the sub-agent "stopped with background work of its own still running"
is dropped. It is held in `$.state` as `heldNotices`. Thirty minutes later, a
prompt that the plugin submits tells it. The catalog has no event for this notice.

## The dashboard server has two names

The dashboard's MCP server is named in two ways, listed in `DASHBOARD_SERVERS`
(`hooks/plan/config.ts`):

- `plugin:50arms:platform` in an operator session;
- `platform` in an agent that 50 Arms dispatches. Its clean-room configuration
  (`--strict-mcp-config --mcp-config`) loads no plugin server. The plugin itself is
  enabled there only for the orchestrator profile.

Only the usage-pacing calls ask which name the session has. These are the spawn
claim, its give-back and the line read (`pacingEnv` in `register.tsx`). They use
`liveServer`, which reads the tool list afresh on every call and never remembers
it. `serverOf` in `hooks/plan/server.ts` picks the plugin's own server when both
are listed. When neither is listed, the call falls back to the plugin's name, so a
session with no server is still refused (the strict cap).

Everything else uses the plugin's own server only: `api()`'s default, the plan band,
the relay, the permission poll, the `tool.call` matchers and `toolName`. Widening
that would start the band, the relay and the permission poll inside dispatched
agents. That is a product decision, not a fix. Test it with the kit's `servers`
option (`tests/plan-kit.tsx`).

## The machine's disk notice (CP-1)

`hooks/register.tsx` warns every session on an opted-in Windows development
machine when C: is under its free-space floor, or when a disk compaction window is
open. `context/disk.ts` is the pure part, and `diskLine` gathers the facts through
`$`.

The notice keeps the plugin's own words. The catalog has no disk-condition event,
and its `disk_free` slot is a `tool.after` slot only (CP-146). The measured free
bytes also fill that slot for a bundle text attached to `tool.after`.

The notice rides on `prompt.submit` and on `tool.call`, sub-agents' calls included.
`classic.SubagentStart` is plan-gated, so it is not used.

### Opt-in

A machine is warned only when `<Windows home>/.danxbot/` exists. Without that
folder the plugin says nothing. With the folder but no `machine-disk-floors` file,
the notice is `DISK FLOORS UNAVAILABLE`.

The limits come only from that file, plus two overrides set by 50 Arms:
`DANXBOT_DISK_FLOOR_GIB` and `DANXBOT_DISK_HARD_MINIMUM_GIB`. The limits are
checked against each other after the overrides are applied.

### Cost

The Windows home is found once per session, a failure included (`$.state`
`diskHome`).

- In WSL, the plugin lists `/mnt/c/Users` for a folder that holds `.danxbot`. There
  is no interop call before the opt-in is known. `cmd.exe` and `wslpath` are asked
  only when several folders qualify.
- Concurrent hooks share one lookup and one probe.
- The drive is measured at most once a minute (`diskMeasured`). The drive is read
  with `df` in WSL and with PowerShell `DriveInfo` on Windows, because `$` has no
  statfs. A tool call answers from the last measurement and refreshes it in the
  background. A person's prompt measures before it answers.

The notice is remembered per agent (`diskTold`). It is repeated to the same agent
only after 10 minutes, or when it changes.

### Which drive

The drive is the Windows system drive: `SystemDrive` on Windows, and `/mnt/c` in
WSL. It is never the root of the home directory.

Tests: `50arms/tests/disk-notice.test.mjs` (pure) and
`50arms/tests/disk-notice-hooks.test.tsx` (the hooks, on the kit's fake host).
Whether `tool.call` fires inside a sub-agent in a real session is UNVERIFIED live.

## The rebase notice (CP-144, DX-7767)

The app has one version, `<major>.<minor>.<patch>`. The version must match the
strict pattern `^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`.

The dashboard sends the version as the `X-50Arms-Version` response header. The
plugin sees no HTTP header. So the dashboard MCP copies the version into the
`app_version` field of its `50arms_api` and `session_connect` answers. The field is
absent when the header is absent, and a value that is no version is dropped.

The checkout carries its own version in `50ARMS_VERSION` at the git toplevel. A
repo with no such file carries none, and is never told anything.
`hooks/context/app-version.ts` is the pure part, and `register.tsx` gathers the
facts.

### No extra request

`noteDashboardVersion` reads `app_version` off answers the session already got.
Those are the model's own `50arms_api` and `session_connect` results, and the
plugin's own calls. Both reach their tool's `tool.call` handler. `textOutcome`
(`hooks/plan/mcp.ts`) is the one parser of the envelope, and it carries the value
as `appVersion`.

### When it speaks

`appVersionNotice` runs for the main agent, beside the disk notice, on prompts and
on main-loop tool results.

- A dashboard version and a session folder are compared once. The state is
  `$.state` `appVersion.checked`.
- The line that `rebaseLine` says is told when the checkout's major or minor is
  older than the dashboard's. The two are compared as numbers, major first.
- A patch-only difference says nothing. Neither does a checkout equal to or newer
  than the dashboard, a repo with no version file, or a file that holds no version.
- A session start clears `checked`, so a new conversation is told again. A new
  dashboard version, or another folder, compares again.
- A fault reading the checkout is one line (`versionFaultLine`), never silence.

### Limit

The checkout is read at the session's folder (`$.session.cwd()`), never at a
sub-agent's own worktree. So a sub-agent is not told.

### Order of release

The plugin reads a field only that an MCP carrying `app_version` sends. So the
plugin is released only after that MCP is the registry's `latest`.

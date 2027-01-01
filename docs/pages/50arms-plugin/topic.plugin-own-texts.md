---
id: topic.plugin-own-texts
type: Topic
title: "The texts the plugin still computes and tells itself: finished sub-agents, session start, the disk notice, the Windows memory leak and the rebase notice"
summary: "A few agent texts stay in the plugin because the policy catalog has no event or slot for them. This page covers each one, the dashboard server names, the machine disk notice, the Windows memory leak message and the rebase notice."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/context", "50arms/hooks/plan", "50arms/hooks", "50arms/tests"]
why_it_matters: "Most agent texts live in 50 Arms as behavior policies. The few the plugin still computes are the ones the catalog cannot carry yet, and each one must keep its wording and its gating in the plugin or the agent stops getting it."
rules:
  - "The texts on this page are the ones the plugin computes and tells itself. A text moves to the bundle wherever the policy catalog has its event and slots."
  - "The Finished head is the plugin's own text: the bundle's subagent.stop texts follow it."
  - "The disk notice, the Windows memory leak message and the rebase notice keep their own words in the plugin, because the policy catalog does not carry them."
  - "Only the usage-pacing calls ask which dashboard server the session has. Every other call uses the plugin's own server."
watch_out_for:
  - "The disk notice keeps the plugin's own words, but its measured free bytes also fill the disk_free slot for a bundle text attached to tool.after. Change the bundle text, never the notice's wording here."
  - "Whether a tool.call fires inside a sub-agent in a real session is UNVERIFIED live."
provenance:
  cards: [CP-1, CP-108, CP-144, CP-146, CP-445, DX-7767]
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

Claude Code also sends such a notice when a sub-agent stops while a command of its own
still runs. The plugin lets it through as it is, at once, since the sub-agent's real
report can be in it (CP-108, DEC-837). It names no finish: the plugin reads the notice's
note (`taskNoticeOf`, in `context/task-notice.ts`), and only the final one does.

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

## Session start and sub-agent start

A session start (`classic.SessionStart`) is recorded in `$.state` as
`behavior.pendingStart`. The engine has not bound the session when the start hook
runs. So the next `prompt.submit` or main-loop `tool.call` result tells the start.

The restart notice (`restart_notice`, the MCP tool, with an 8-second deadline,
quiet for `{notice: null}`) follows a session that is on no plan at its start, its
resume or its clear.

`classic.SubagentStart` runs bound. It adds the bundle's `subagent.start` texts to
`additionalContext`.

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

## The Windows security-token memory leak (CP-445)

Windows can leak security tokens: kernel memory (pool tag `Toke`) that only a restart
frees. DX-7089 holds the findings. The plugin looks for the leak and tells the person
once how to fix it. It never changes a Windows setting itself. `context/token-leak.ts`
is the pure part, and `lookForTokenLeak` in `register.tsx` does the look.

- **When.** At a session start on Windows (never in WSL), at most once every 6 hours
  over all sessions of the user. The look is detached, so no session waits for it.
- **Which sessions.** Only one whose conversation a person can read: it has a surface,
  or the desktop app hosts it. A headless run has neither. One started from a desktop
  session's shell inherits `CLAUDE_CODE_ENTRYPOINT=claude-desktop`, so
  `CLAUDE_CODE_CHILD_SESSION` rules it out. A run that is ruled out does not use up the
  6 hours.
- **The read.** One PowerShell process, about a second, no administrator rights
  (EV-3661): the bytes of the `Toke` entry and the live `ForegroundLockTimeout`.
- **The message.** Above 1 GB, a prompt that starts a turn of its own: the memory held,
  that a restart frees it, and the command that sets `ForegroundLockTimeout` to 0, with
  its side effect. When the setting is already 0 only the restart is suggested.
- **One session looks.** Sessions often start together (a release reloads every open
  one), and the store has no compare-and-set. Each writes its claim (`tokenLeakClaim`),
  waits longer than a write can wait for the store file's lock, and looks only if its
  claim still stands.
- **Told once.** `tokenLeakTold` is written only once the session took the prompt. After
  that the plugin never looks again. It is a key of its own, so no claim can erase it. A
  prompt the session refused is a toast, and the next look tells it.
- **A failed read.** Told to the session's own agent once per look, with the reason, and
  never taken as "no leak".

Tests: `50arms/tests/token-leak-hooks.test.tsx`. The kit fakes the process, so the
PowerShell program itself is checked by hand on Windows.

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

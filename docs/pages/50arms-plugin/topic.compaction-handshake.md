---
id: topic.compaction-handshake
type: Topic
title: "The compaction handshake: the plugin starts /compact or /clear on a ready, holds automatic proposals per agent, arms sub-agents, resumes after a clear, and runs beside an older relay"
summary: "How an operator session's context is compacted or cleared when the agent says it is ready: the compact and clear modes, the natural break, the clear mark and its resume, the spent-release record, the per-agent gate for sub-agents, the size and recommendation steps, arming, and the control file."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/compaction", "50arms/tests"]
why_it_matters: "The handshake decides when a session's conversation is replaced and what its sub-agents may compact. A change that runs a second compaction for one release, compacts a sub-agent at the main agent's size, arms a variable nothing holds, or reads the control file on a degraded path either destroys work in progress or strands an agent at its window."
rules:
  - "One session acts on one release once, and a different release always clears. The spent-release record is keyed by the host id and the release id, never by the engine id, which a clear moves."
  - "Never set CLAUDE_CODE_AUTO_COMPACT_WINDOW. Claude Code reads it as the window the context meter measures against."
  - "Never arm the main agent to compact: its compaction is the plugin's own /compact. The only early-proposal variable is the sub-agents', and the gate holds the main loop's automatic proposal."
  - "Take the clearInProgress flag with no await between the decision and the flag, and free it only in the caller that took it."
  - "A clear ready that finds a sub-agent or background command running compacts instead of clearing, never waits, and spends its release."
  - "A manual trigger always passes the gate and spends a waiting release, so the plugin never runs a second /compact."
  - "The control file's mode, agents and valves are all required. A file missing one is bad and the gate fails open: never read it on a degraded path."
  - "An unknown size, or a model with no valve, is a skip told once, never a guess: the one exception to the gate's fail-open rule."
watch_out_for:
  - "Whether the plugin's /clear ends the claude.exe process like a desktop clear (DX-7106's measurement) is UNVERIFIED here."
  - "A compaction whose result never returns keeps its note up to the age bound, and an unattributable restart in that window is read as that sub-agent's. This is UNVERIFIED live. The same holds while a sub-agent has finished compacting but has not yet made its next tool call."
  - "When the main agent and a sub-agent compact together, the sub-agent's restart can use up the main agent's note. If the main compaction then fails, the main agent gets a stray briefing."
  - "Two kinds of proposal skip session.compact and reach only the classic hooks, so each passes the classic gate unjudged. That is fail open, and it assumes the 1M models the handshake is built for (PLAN-42 caveat CAV-2)."
provenance:
  cards: [DX-5231, DX-5222, DX-7106, DX-7133, CP-104, CP-249, CP-343, CP-60, CP-301, DX-5217, DX-5259, DX-5365, DX-5344, DX-5385, DX-5562, DX-5230, CP-379, CP-425]
  plans: [PLAN-42, PLAN-151]
---

A long Claude Code conversation has to be shortened now and then. **Compacting**
(`/compact`) keeps a summary of the conversation; **clearing** (`/clear`) throws the
conversation away and starts a new one. 50 Arms and the 50arms plugin shorten an
operator session in agreement, and that agreement is the **compaction handshake**
(DX-5231, DX-5222). The main agent says it is **ready** to be compacted, the dashboard
answers with a **release** (one id for one permission to compact), and the plugin spends
the release by starting the command itself. The code is `50arms/hooks/register.tsx`
(`startReadyCompaction`, `compactionVerdict` and the rest named below) and the pure part
`hooks/compaction/control.ts`. Which release waits to be acted on (`waitingRelease`) and what
the ready call answered (`releaseOfReadyAnswer`) are rules of the shared worker core
(`hooks/worker-core.ts`, `topic.plan-event-relay`), the same for every agent program.

The dashboard talks to the plugin through the **control file** of the session's stream:
the MCP relay writes it, and the plugin reads it with `parseControlFile`. It is the
control the dashboard sends (`OperatorCompactionControl`), and it carries the release, the
mode, one entry per sub-agent and the valves described below.

## Mode: compact or clear (DX-7106, DX-7133, CP-104)

The main agent's own choice reaches the plugin as `mode`, either `compact` or `clear`. The
agent says `clear: true` on its ready only when nothing runs and it is a good time. The
dashboard sends the mode in the control of the session's stream
(`OperatorCompactionControl.mode`), the MCP relay writes it into the compaction file
(`fileOf`), and `parseControlFile` reads it into `GateControl.mode`. Any value other than
`compact` or `clear` makes the file `bad`.

With `clear`, `startReadyCompaction` runs `clearForCompaction` instead of `/compact`. It
uses the same `clearCommand` as the ready loop's `runReset` (Claude Code's `/clear`,
proved by `$.session.id()` changing), so there is no second clear mechanism.

- A `/compact` can run beside a working sub-agent, but a `/clear` would end its work. So a
  `clear` ready that finds a sub-agent or a background command (`readyShells`) running
  compacts instead, never waits, and spends its release.
- One `clearInProgress` flag keeps the ready loop's released clear and a compaction by
  clear from ever running together. It is taken with no await between the decision and the
  flag, and freed only by the one that took it (CP-249: `clearForCompaction` never frees
  it; its caller does, in its own `finally`).
- A compaction release that finds the flag held stays in the file for the next check,
  unless the main agent's compaction is running, which spends it (below).

## Natural break (CP-104)

A **natural break** is the moment right after the agent leaves a plan or card, when there
is little in the conversation worth keeping.

- The model's own accepted `session_connect` with `disconnect: true` (a plan or card
  target) sets the module flag `clearAtBreak`. The band's Disconnect is the plugin's own
  call and does not count.
- The next main `turn.complete` (`clearAtNaturalBreak`) runs the same `clearCommand` when
  no sub-agent or background command runs. The flag is spent at that turn end either way,
  so running work means nothing new happens.
- A ready-list session (its loop owns the clear), a running compaction and a `/clear` in
  progress are left alone.
- A pause never sets the flag: `PUT /api/plan-sessions/me/pause` always gives the pause an
  expiry (the dashboard's `pauseDurationMs` defaults it, `expires_in_minutes` up to 720), so
  a paused session is still waiting on its plan.
- A clear of a session that still holds a plan or card (read after a refresh, so never from
  a view that shows what it just left) takes the compaction-by-clear path
  (`clearForCompaction`): the new conversation gets the cleared resume briefing, and when
  the clear left it with no connection record the plugin reconnects it itself
  (`reconnectHeld`: `session_connect` to each held target, the refusals told in the
  briefing). The held targets travel in the clear mark (`holds`).
- A leave that leaves nothing held gets the plain `/clear`, with no briefing, since there
  is nothing to resume.
- The dashboard names no "reset" call: the only reset is the ready loop's `resetSession`,
  which already clears.
- Every decision is kept for an agent to read in `$.store` under `naturalBreakLog` (the
  newest 60 entries: `flag-set` / `leave-not-accepted`, `turn-complete`, `skipped` with each
  gate's value, `clear-attempted`, `clear-done`, `clear-failed` with its error), in the file
  `~/.claude/plugins/store/50arms_inline-<hash>.json` for the preview folder.

## The clear mark and the resume

The conversation the clear opens must resume, so the plugin marks the clear first.

- The `compactionClear` `$.state` atom covers a clear that keeps its process: it is carried
  across the clear like the ready loop's phase (so a reload of the module cannot lose it)
  and consumed by the one `classic.SessionStart` (source `clear`) the clear raises.
- A clear that ends the process (the desktop app) takes `$.state` with it, so the plugin
  also writes a `$.store` mark, `compactionClearMarkKey(hostId)`. The host id is
  `CLAUDE_CODE_HOST_SESSION_ID`, the desktop's own session id: every process of one desktop
  session sees it and no other session does, and a terminal host has none and writes no
  store mark.
- The mark holds the release and a 10 minute expiry, and is deleted when its start took it
  or the clear failed.
- The new process's first start, of any source (`startSeen` is false in a process with no
  `$.state`, and a `/clear` carries it), reads, takes and deletes only its own session's key.
  Another session's mark is never touched, and an expired one gives no resume.

A start carrying the mark gets `compactionClear` on its `PendingStart`.

- `startMoment` (the one place that names a start's moment) then reads it at the `clear`
  moment, whose texts, the cleared resume briefing among them, are the dashboard's, and
  `sessionContext` asks no restart notice for it.
- `resumeAfterCompaction` starts the turn with those texts for a plan-connected session. A
  read that failed starts it with the loading line and the moment is owed, and a start with
  nothing to tell starts no turn.
- The start carries `startsTurn` while that prompt is owed to an idle session, so a module
  reload that cuts it off sends it again (`resumeCutOff`).
- A person's own `/clear` also reads at `clear`, but starts no turn; the ready loop's reads
  at `start`.

## The spent-release record

The spent-release record in `$.store` is `usedReleaseKey(hostId, releaseId)`:
`<host id>:<release id>`, or the release id alone when there is no host id. It never uses
the engine id, which a clear moves.

- The dashboard re-sends the same release until `releaseUntilMs`, and a new process after a
  clear (empty `$.state`, a new engine id that its `session.start` makes the boot id, a relay
  naming its file by its own id) must read it as spent.
- The host id keeps two desktop sessions from sharing a record.
- The guarantee is that one session acts on one release once, and a different release always
  clears.
- The newest 40 records stay (`staleReleaseKeys`).

A refused or unproven clear is one toast (`Compaction clear failed: ...`), and the dashboard
re-asks once the release expired. Whether the plugin's `/clear` ends the claude.exe process
like a desktop clear (DX-7106's measurement) is UNVERIFIED here.

## Starting the compaction on a ready (DX-5231)

`startReadyCompaction`, `compactionVerdict` and the pure part `hooks/compaction/control.ts`
run an operator session's handshake.

**Start.** When the agent's ready is accepted, the control file carries an unexpired
release, and the ready's own answer carries the same release (`heldRelease`, CP-343: one
release id, spent once, whichever carries it first).

- The plugin acts at the next MAIN-loop `turn.complete` (never a sub-agent's, never inside
  a turn or a command hook), or at a 5 s idle check when the release lands after the turn
  already ended. The relay writes the file after the agent's call returned and the plugin
  gets no file-change event, so the check reads a local file. It never runs while a main turn
  runs, and it is armed only while the control file carries a control, a release the ready
  call answered is held, or the agent is owed the notice of a waiting update
  (`topic.update-in-place`), so any other session pays nothing.
- The plugin spends the release once: one compare-and-set on the `claimedRelease` atom
  before any other await, so a turn end, an idle check and a person's `/compact` racing each
  other start it exactly once. The spend is kept in `$.store` afterwards. The claim also says
  what the release starts and whether that has started, so a reload of the module in between
  starts it (`resumeClaimedAct`, CP-389).
- It then queues `$.command.run({ command: 'compact' })`, which the host runs once the
  session is idle. The control carries no instructions, so the command gets no arguments.
- A release that arrives while the main agent's compaction is running (`mainIsCompacting`)
  is spent with no second `/compact` and no `/clear` (CP-60): that compaction already did
  what the ready asked for, as a person's own `/compact` spends a waiting ready. That holds
  while the compaction is held for a waiting update (`topic.update-in-place`), which also
  spends a waiting release once it came back.
- Verified on Claude Code 2.1.299 in the desktop app (DX-5217 comment 15740: trigger
  `manual`, 549,668 to 11,259 tokens). `$.session.compact()` and
  `$.prompt.submit('/compact')` are refused in that host (the headless / SDK host,
  `--input-format stream-json`; only a terminal TUI accepts `$.session.compact()`).

**No arming for the main agent.** Nothing is armed to make the main loop compact, since its
compaction is the plugin's own `/compact`.

- The only early-proposal variable is the sub-agents' (below). Once it is set it also makes
  the main loop propose from the floor.
- The gate holds that `auto` proposal while the session is under the handshake (a control
  file with a control). It passes it at `passAtTokens` (the safety valve), when it cannot
  read or size anything (fail open), or when the real window is smaller than the control
  assumed.
- A `manual` trigger (a person's `/compact`, or the plugin's own start) always passes, and
  spends a waiting release so the plugin runs no second `/compact`.
- **Never `CLAUDE_CODE_AUTO_COMPACT_WINDOW`**: Claude Code reads it as the window the
  context meter (`/context`) measures against, so a 1M session showed its floor as its
  maximum (DX-5217).

## Sub-agents (DX-5222)

A sub-agent has no command form that starts its compaction (`$.command.run` compacts the
main session only), so the only compaction one can have is Claude Code's own automatic
proposal. The plugin arms it, recommends it and gates it per sub-agent.

### The gate

`on('session.compact', { trigger: /^(auto|precompute)$/ })` (`onSessionCompact`) judges
every automatic proposal.

- A `precompute` (the same compaction computed ahead of time) is judged the same way but
  without spending a release or announcing anything, since the compaction that follows is an
  `auto` proposal, judged then.
- The event names the proposing `agentId`. When it is absent the proposer is the main agent,
  whose verdict is `compactionVerdict`, unchanged.
- A sub-agent with an `agents[id]` entry in the control file passes at that entry's
  `passAtTokens`. A sub-agent has no release of its own: its handover is proposed to the
  orchestrator, and only the main agent's ready is spent, in `$.store` under
  `usedReleaseKey(hostId, releaseId)`.
- A sub-agent with no entry passes at the valve of its exact model id (`control.valves`,
  keyed by exact model id, one entry per active version, written by the dashboard from the
  board's model capabilities; it is the operator-session twin of the dispatch worker's
  `valves.json`, DX-5259).
- An unknown size, or a model with no valve, is `{skip}` and told once, never guessed
  (`agentVerdict`, pure, in `hooks/compaction/control.ts`). That is the one exception to the
  gate's fail-open rule.
- `manual` is not matched by the `session.compact` gate; the classic gate answers it and
  spends a waiting ready.

### The classic PreCompact gate and whether the host runs session.compact (DX-5365)

One answer, `hostRunsSessionCompact`, decides both this gate and the arming below. It holds
when either:

- the `sessionCompactSeen` flag is up (the first `session.compact` event of any trigger
  raises it; it lives in `$.state`, so a module reload keeps it), or
- the engine's release is 2.1.299 or later (`SESSION_COMPACT_FLOOR`, read once per process
  with `$.session.version().base` and kept in `$.state`). The runtime has no capability flag,
  and 2.1.299 is the one engine the per-agent gate was verified on. A release that cannot be
  read, because the call throws or names no `base`, is not known to run it, and the person
  is told once when the handshake would arm.

Once it holds, the classic gate leaves an automatic proposal alone: core runs it beneath
`session.compact`, which judged it per agent, and the classic input cannot tell the agents
apart. Otherwise a host not known to run `session.compact` has only the classic gate, which
holds every automatic proposal like the main agent. On a managed install neither the classic
hook nor `session.compact` runs for a plugin a person installs, per `claude plugin
validate`, so the handshake gates nothing there.

Two kinds of proposal skip `session.compact` and reach only the classic hooks, so on a
host that runs `session.compact` each passes the classic gate unjudged:

- the in-process runner,
- an isolated `delegatedObservation` sub-agent (the built-in comment-thread-analyst).

That is fail open, and it assumes the 1M models the handshake is built for (PLAN-42 caveat
CAV-2): holding one by the MAIN agent's size would never release it, and its context is
short-lived and bounded. The main agent's compaction does not skip `session.compact` on a
model under 1M either (seen on Claude Code 2.1.358). The main agent's own proposals are still held at `session.compact`.

### Whose compaction the resume briefing follows (DX-5344)

Claude Code's classic `SessionStart` input names no agent (2.1.299: its `agent_id` is
absent, as the classic `PreCompact` input's is). So `$.state` `compacting` keeps one entry
per compacting agent, never one shared note, which parallel sub-agents would overwrite.

- A passed `auto` proposal at `session.compact` (`onSessionCompact`) enters its agent, a
  `manual` event enters the main agent, and a `precompute` enters nobody.
- The entry settles by what core answers (`settledCompaction`): a result that is not a skip
  marks a sub-agent's entry `done`; a skip or a throw removes it; a sub-agent's stop removes
  it; an entry older than `COMPACTING_NOTE_TTL_MS` (10 min) is dropped.
- A `compact` restart (`restartBriefsMain`) records a pending start, and so briefs the main
  agent, when the main agent has an entry (consumed) or no agent has one (the unattributable
  kinds). A restart only sub-agents account for briefs nobody there.
- Each `done` sub-agent is told on its own first tool result (`takeAgentBriefing`,
  `subagentBriefingText`: its id, type and task, a pointer to its summary and progress
  notes, never the plan or cards), once and only on a plan-connected session, whichever
  restart came first.
- Residual risk, UNVERIFIED live: a compaction whose result never returns keeps its entry up
  to the age bound, and an unattributable restart in that window is read as that sub-agent's.
  The same holds while a sub-agent has finished compacting but has not yet made its next tool
  call.
- Rare case: when the main agent and a sub-agent compact together, the sub-agent's restart
  can use up the main entry. If the main compaction then fails, the main agent gets a stray
  briefing, and (DX-5385) when the main session is idle that consumed entry also starts a
  turn with the resume prompt.

### The resume prompt (DX-5385)

A `compact` start that is the main agent's OWN (`restartBriefsMain` consumed the main
agent's entry, which `session.compact` writes for every manual compaction) and arrives while
no main turn runs (the plugin's own `/compact` after a ready, or a person's typed one) leaves
nothing to carry the briefing. So `classic.SessionStart` detaches `resumeAfterCompaction`.

- If the session is on a plan (its connection record, `isPlanConnected`), it takes the
  pending start and renders it: the registry text plus the briefing, which opens with
  `RESUME_PROCEDURE` in `hooks/compaction/briefing.ts` (re-invoke the loaded skills, read the
  newest handoff agent note, re-read the In Progress cards, check the running sub-agents,
  continue the step). It starts the turn with it through `submitEvent` (the relay's one prompt
  path).
- The prompt is submitted with `entersTurn` (`wait: false` of `$.prompt.submit`), because
  another turn can still start ahead of it (CP-379): the notice of a background command that
  ended during the compaction is already queued, and Claude Code takes a plain plugin prompt
  only once the session is idle, so the agent worked that whole turn without the Mantra. With
  `wait: false` the prompt enters that turn after its first tool calls and starts no turn of
  its own; with nothing queued it starts the next turn at once.
- The prompt is the only telling: the start is taken, so no second briefing on the next
  prompt or tool result. A start whose dashboard reads failed still carries the procedure
  after its warning line.
- A turn that began while the reads ran is the person's: the built briefing goes into that
  running turn as a note by the relay's one note path (`appendTrackedNote`, shared with
  `issueLine`, so a turn that ends with no tool result after it still tells the briefing once
  as a prompt), and no prompt queues. A refused note puts the start back for the next tool
  result.
- A prompt the session refuses is a toast and the start goes back.
- The `isRunning` read before the detach is a deliberate fast path: a running turn carries
  the briefing on its next tool result with no reads or take.
- A session not on a plan, a sub-agent's compaction and every other start source get none.
- **A restart with no entry at all** (the `restartBriefsMain` fallback: an unattributed
  sub-agent compaction such as the in-process runner or a
  `delegatedObservation` sub-agent, or any host without `session.compact`, that is an engine
  older than 2.1.299) is briefed passively on the next prompt or tool result and NEVER starts
  a turn, since nothing proves the main agent was compacted. Such a host never gets the
  resume prompt.
- `turn.start` and `turn.complete` of a sub-agent or fork (they carry an `agentId`) never
  touch the main loop's `turn` state, or `isRunning` could stick true.
- Tests: `50arms/tests/compaction-resume.test.tsx`, and `50arms/tests/plugin-prompts-engine.test.mjs`
  for the order of queued prompts: it runs the plugin in the real `claude` CLI against a
  scripted model, since the plugin test runner has no queue and shows a hook `wait: false` for
  every plugin prompt.

### Size

`session.compact` carries no token count and `$.session.usage()` is the main conversation's.
So the streaming `turn.step` hook (`noteStep`, a sub-agent's part `noteAgentStep`) records each sub-agent's last response
(prompt tokens and model from the step's `usage`, `agentSizes`).

- A main-loop step notes only the model and effort it runs on (`topic.platform-mcp-version`)
  and takes no slot. `AGENT_SIZES_KEEP` sub-agents are kept.
- The hook only observes (DX-5562): a wrong-form agent id (`subagentKey` throws) is told once
  and the step returns, never failing the sub-agent's request.

### Recommendation

`deliverAgentAsks` sends each running sub-agent's `agents[id].ask.text` with
`$.session.send({ to: { agentId }, text })`, once per `ask.at`.

- The delivery is recorded as `compaction-ask-sent:` in `$.store`. It is claimed first by one
  compare-and-set on the `claimedAsks` atom, like `claimedRelease`, so the 5 s check and a
  turn's sync never both send it. A failed send gives the claim back, and a claim is dropped
  with its delivered-request record when that record is pruned (DX-5562).
- It runs at every sync, which includes the 5 s idle check while a main turn runs (only the
  compaction START waits for no turn).
- A failed send is not recorded and retried. A finished sub-agent is never sent to, since a
  message would resume it. The main agent never receives one: its request is the relay's.

### Arming

`armSubAgents` sets `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` to the floor as a share of the window
(`floorPercent`, two decimals rounded down) while the session is under the handshake AND
`hostRunsSessionCompact` holds.

- A fresh process arms at its first handshake sync, before any compaction (an event seen, or
  an engine from 2.1.299). A host not known to run `session.compact` is never armed, since
  its classic gate alone would hold every agent.
- A variable set at runtime reaches a sub-agent already running, verified live (DX-5222
  comment 16303).
- It re-arms when the floor moves and takes the variable back when the handshake ends or the
  file cannot be read, since an armed percent with nothing holding the proposals would compact
  every agent at the floor.
- The variable is process-wide, so the main loop proposes early too; the main gate holds it.

## The control file

The control file is `{control: {..., mode, agents, valves}}`, every field required.

- A file without `mode`, `agents` or `valves` was written by a platform MCP server older than
  the plugin. `parseControlFile` answers `bad`, its reason naming the missing fields and its
  `fix` the update step (the restart, or the update in place while one is under way:
  `topic.update-in-place`), so the person is told
  once by the unreadable-control toast and the gate fails open. It is never read on a degraded
  path (CP-301).
- A field that is present but malformed is `bad` with its own reason.

Dispatches (containerised `claude -p`, no plugin) keep the percent variable and their own
gate (DX-5230).

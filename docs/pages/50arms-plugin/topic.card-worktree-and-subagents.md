---
id: topic.card-worktree-and-subagents
type: Topic
title: "A card session works in its card's worktree, and a sub-agent starts as its start's own agent type, started by the Agent call's own hook"
summary: "The worktree check for sessions holding a card, and how the plugin registers a hidden agent type per sub-agent start, starts it itself, and tells the orchestrator when it ends."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/builder", "50arms/hooks/plan", "50arms/hooks", "50arms/tests"]
why_it_matters: "The worktree check keeps a card's edits out of the shared checkout, and the per-start agent type puts a sub-agent's role and behavior policies where its own compaction cannot remove them. A change that breaks either lets work leak into the shared checkout or starts sub-agents with no role."
rules:
  - "What the worktree check does in each situation is ONE table at the top of guard.ts. Change behaviour there first, never as a case beside it."
  - "No fault, in 50 Arms, git, the app or the check, leaves a session unable to edit or to start a sub-agent, and none lets it work in a shared checkout because it repeated the step."
  - "The worktree check is the FIRST step of the one agent.spawn hook, before spawnGuard claims a slot. The engine refuses a second agent.spawn registration without a matcher."
  - "The plugin names no worktree command. It comes from the repo's row, worktree_card_command."
  - "A sub-agent's brief is a JSON object naming its profile and exactly one target. Nothing is inferred from the session's held card, the agent type or the brief's wording."
  - "A sub-agent type is one start's own: never reuse one for a later start."
  - "Only the main session starts a sub-agent from a brief that names a profile: a sub-agent's call is refused before anything is read."
  - "A start's instruction is read under its own start name, never `main`, and every such name ends once: tied to the sub-agent's id, or given up."
  - "Never answer an Agent call's hook with a string: the engine accepts only the Agent tool's own output shape."
watch_out_for:
  - "A hook has 10 s of its own, which stand still only while a $ call of that same hook runs, and $.clock.sleep is the one $ call that does not stop them. A hook that waits on another hook waits through waitForHook, never a bare promise or a sleep."
  - "A type registered inside an Agent call's hook is never in the list of types that call may start, so a start left to the engine is denied (EV-946, EV-950)."
  - "A rules file written into a worktree does not reach a sub-agent: a sub-agent takes its instruction files from the parent's project."
  - "Several things are not shown yet: see the lists at the end of each section."
provenance:
  cards: [CP-200, CP-269, CP-304, CP-323, CP-327, CP-364, CP-400, CP-415, CP-419, CP-453, DX-10304]
  plans: [PLAN-151]
---

A 50 Arms card is built in its own **git worktree** (a separate checked-out folder on the
card's branch), never in the shared checkout, so several cards can be worked at once. A
**sub-agent** is a helper agent a session starts with the Agent tool to do part of the
work. This page explains the two hook-based checks the 50arms plugin makes around them: a
session holding a card must be in that card's worktree before it edits or starts a
sub-agent, and each sub-agent start gets an agent type of its own that carries its role
and behavior policies. The code is `50arms/hooks/builder/*` and `50arms/hooks/register.tsx`.

## A card session is in its card's worktree before it edits or starts a sub-agent

The check (`50arms/hooks/builder/guard.ts` is its order, `worktree.ts` its pure parts,
`register.tsx` its `$` calls) acts on the main conversation of a session that holds a
card, at two steps:

- a sub-agent start that is not a fork, a resume, a teammate or a workflow agent
  (`agent.spawn`);
- an Edit, Write or NotebookEdit call (`tool.call`, no `agentId`).

It never reads a path a call names (the container is the sandbox, so no hook limits what
an agent reads or writes) and never refuses Bash or anything else.

### One table, and its rule

What it does in each situation is ONE table, at the top of `guard.ts`. Change behaviour
there first, never as a case beside it. Its rule: no fault, in 50 Arms, git, the app or
the check, leaves a session unable to edit or to start a sub-agent, and none lets it work
in a shared checkout because it repeated the step. A refusal names a way out that needs
nothing from 50 Arms (make the card's worktree, `cd` back to the session's own folder,
enter the worktree) and stands until the session has entered, or the app has shown that
the way out does not work. Every row asks a folder one question, `isCardsWorktree`: the
card's branch, the card's name, a fix job's folder, or the path the repo's command gave.

### A sub-agent for a card beside the held one (CP-419, EV-3660)

A session can work on more than the card it holds. A Feature or an Epic is built through the
cards below it, which its session claims with `pickup`, and a session holding a card can
accept a red batch's fix job beside it. Claude Code lets a sub-agent run git and write only in
the folder it began in, so such a start must begin in that card's worktree.

- **Which cards count** is `cardsBeside` in `$.state`: a card joins it when 50 Arms accepts the
  session's own `pickup` of a card it does not hold, or when the plugin has made an accepted
  fix job's worktree. It leaves on `rollback_pickup`, Done, Cancelled or the job's give-back,
  when the session comes to hold it, and at the ready loop's clear. A brief naming any other
  card never moves the session: its start is the held card's.
- **The start** (`startInPlace`) is judged by the same table on that card's own record, moves
  the session in, starts the sub-agent and moves the session back to where it stood. A running
  sub-agent keeps the folder it began in when the session moves (EV-3660), so sub-agents of
  several cards run side by side. A session that cannot go back is told, and its next step for
  the held card moves it.
- **One at a time** (`inTurn`): the session has one folder, so while it has such a card its
  starts and edits take turns, each until the sub-agent has begun or the edit is made. A
  leave that comes due meanwhile stays owed until the turn ends. No hook sits on Bash, so
  nothing can hold up a commit or a push: a command that runs at the very moment of such a
  start can run in the other card's worktree, so name the folder in a command sent beside one.
- **An edit** goes on when the session has entered such a worktree itself.

A session on a plan holds no card, so none of this acts on it: it works in a fix job's worktree
by its path.

### The session's own EnterWorktree and ExitWorktree are read, never changed

This is `onOwnMove`.

- An accepted one ends what the check remembered of its last decision (`noteOwnMove`),
  and so does a `/clear`.
- A refused `EnterWorktree` into the card's worktree is the proof that ends a refusal
  (`noteRefusedEntry`), but only when the session could do no more: the app judges the
  call from the SHELL's folder, so it refuses the worktree a shell went into with `cd`
  (`is the current working directory`).
- **The check's own move is therefore asked from the session's own folder (CP-323,
  EV-1375):** when the shell does not stand in the project root (`$.session.cwd()` as the
  hook began, which the plugin's own `cd` does not change within the hook), the check
  first runs the shell's `cd "<project root>"` through the engine's Bash, then its
  EnterWorktree. A `cd` the engine refuses is a failed move like any other, and its
  refusal names the `cd` for the session to make itself.

### What the session holds

What the session holds is `cardWorktree` in `$.state`, changed only by an answer of
50 Arms that says it (`noteCard`):

- a connect, a leave, a load that read the session's row, and any answer that the
  session's key has ended (a person's Revoke or a lapsed key; read in `api`, whichever
  call hears it first);
- a failed load and the agent gate's answer change nothing, so a session in the shared
  checkout is still checked through an outage.

### The command is the repo's

The card names its board (`GET /api/issues/<card>`, `board_id`), the board its repo
(`GET /api/boards/<board_id>`, `repo_name`: two reads that need only the permission to
view cards), and the repo's row (`GET /api/repos/<repo>`, `worktree_card_command`) is an
argument list with a `{card}` token that prints the worktree's absolute path last. The
plugin names no command. A repo that declares none leaves every session as it is.

- The answer is kept for a minute per card, so clearing the command turns the check off
  in running sessions within a minute. While 50 Arms cannot be read, only the answer that
  none is declared stands, and a command is never run from an old one.
- The command runs through `$.process.run`, in the checkout git names and never in the
  folder a shell `cd` went to, through the one function a fix job's connect also uses
  (`runWorktreeCommand`).
- On a Windows host (not WSL) an argument list whose first word is exactly `bash` runs
  under Git for Windows' own bash, found from the Program Files folders the environment
  names and then a per-user install under the local app data folder (a bare `bash` there
  can be WSL's, with another home folder). None found is a failed command naming where it
  looked, never the bare `bash`.
- On every host the command runs with the session's own environment
  (`$.process.hookEnv()`), which the engine does not give a child. A `hookEnv` that
  rejects is a failed command with no run.

### Order against usage pacing

The check is the FIRST step of the one `agent.spawn` hook, before `spawnGuard` claims a
slot: the move, which can run for minutes, is over before the claim (a claim lapses in
50 Arms after a minute), and a start the check refuses holds none. The engine refuses a
second `agent.spawn` registration without a matcher (the module does not load), so the
order cannot be two registrations. The hook's `.catch` leaves a start the check already
passed on alone (`passedStarts`), whatever pacing then does.

### Pacing never changes a start's model (CP-318)

A start that gets a slot, the last free one too, runs on the model and effort its call
named, whatever its job: `spawnGuard` passes it on as it came. A start with no free slot
is refused with `Usage pacing:` and waits for one. Work an agent is told to do inline, in
its own session, starts no sub-agent, so it needs no slot: the guard hooks `agent.spawn`
only and holds no other call.

### The calls of one message share one decision

This is `shared` in `guard.ts`. A hook has 10 s of its own, which stand still only while
a `$` call of that same hook runs, and `$.clock.sleep` is the one `$` call that does not
stop them. So a hook that waits on another hook waits through a small process
(`waitForHook`), never through a bare promise or a sleep.

### A fault in the check itself

A fault in the check itself is decided by each registration's `.catch` with git and the
record alone (`faultVerdict`), never for a step already passed on. The undo of a fault in
the check is a publish or a git revert on the preview branch; clearing the repo's command
does not turn the `.catch` off.

### Leaving is the plugin's job

Leaving is done by `leaveOwed`, with the engine's `ExitWorktree` and `keep`, whoever
entered the worktree. `noteCard` owes it when 50 Arms answers that the session no longer
holds the card, and `noteCardMoved` when the session's own transition ends the card.

**The agent is told of every move out before it chooses its next command (CP-368,
EV-1833):** otherwise its relative paths and plain git commands act on the shared checkout
without its knowing. `leftText` names the folder it stands in now and the worktree it
left. So the moment of the leave is:

- within the model's own call that ends the card's work (Done, Cancelled) or connects to
  something new, whose result it reads next;
- at the end of the turn, in the `turn.complete` hook, for a card let go of during a turn
  (entered delivery, handed back, released by its own disconnect): until then the
  session still stands in the worktree (`leavesOwed` in `$.state`);
- at once when no turn runs, and just before the ready loop's `/clear` (`resetCleared`).

What the engine does (measured on 2.1.347, EV-1833): a row appended in `prompt.submit` is
in the turn's first model request, one appended in `turn.start` is not, and a queued
prompt's turn begins only after the `turn.complete` hooks have answered. So a prompt waits
for a leave under way (`leaveSettled`), and no leave between turns starts once a prompt
has arrived (`turnBeginning`), never a wait in `turn.start`.

- A compaction or a clear while the card is still held is not letting go (the record is
  carried across a clear). A card let go of and held again in one turn is not left.
- A leave that fails is told with the one call to make and nothing waits on it.
- `ExitWorktree` in a session that entered no worktree answers an error that says
  `No-op`: nothing to leave, and nothing is told.

### Nothing here removes a worktree

The card's gates, a fix round and the delivery still use the worktree, and the repo's own
cleanup removes it. Once the session is in a worktree the app itself refuses a Bash
command whose folder is the shared checkout, `git -C <shared checkout>` included; the
plugin refuses no Bash. A rules file written into a worktree does not reach a sub-agent:
a sub-agent takes its instruction files from the parent's project.

Tests: `50arms/tests/builder-worktree.test.tsx` (the table),
`builder-worktree-session.test.tsx` (the same in a session, and the leave).

## A sub-agent starts as its start's own agent type, started by the Agent call's own hook (CP-200, CP-269, CP-304, EV-603, EV-946, EV-950, DEC-4621 v5)

A sub-agent holds its agent role and its job's behavior policies in its system prompt,
where its own compaction cannot remove them (EV-603) and nothing fetches them.

### The brief

The brief of an Agent call is a JSON object naming its profile and exactly one target
(CP-304, DX-10304):

```
{"profile": "<agent profile>", <target>,
 "gate": "<a gate reviewer's quality gate, with a card only, optional>",
 "system_message": "<kept in its system prompt, optional>",
 "message": "<its first message, optional>"}
```

The target is one of `"card": "<card id>"`, `"plan": "PLAN-<n>"`,
`"behavior_policy": "BP-<n>"` or `"BPC-<n>"`, `"behavior_group": "BPG-<n>"` or
`"BPGC-<n>"`, and `"behavior_library": true`. Nothing is inferred from the session's held
card, the agent type or the brief's wording.

A card id is read by the grammar 50 Arms uses for card ids (`CARD_ID` in
`50arms/hooks/plan/card-ref.ts`): `ABC-12`, a Job card's `JOB-ABC-12`, and either with an
import suffix (`ABC-12-IMPORTED-2`). The worktree check reads the card of a `card/<id>`
branch by the same one (CP-337).

- A brief that is plain text, or JSON with no `profile`, starts an ordinary sub-agent,
  untouched.
- A brief that names a `profile` but cannot be read (YAML, invalid JSON, a field it does
  not have, no target or several, a target that is no ref of its kind, a gate that is no
  gate name or comes without a card) is refused with the reason.
- The retired plain-text brief, whose sub-agent fetched its own instruction (its first
  line exactly `<profile> <card id> [<gate>]`, `<profile> PLAN-<n>`, a BP, BPC, BPG or
  BPGC ref, or `<profile> library`), is refused (`retiredBriefReason`), saying the
  sub-agent never fetches its instruction any more and giving the JSON brief that says
  the same.
- A fork is untouched either way.

**Only the main session can make such a start (CP-453).** Claude Code refuses the plugin's own
start when it is made for a sub-agent, with `Agent type '50arms:…' not found`, in the desktop app
(EV-3679) and in a container worker (EV-3689). The sub-agent never named that type, so the message
misled it. So `onAgentCall` refuses a sub-agent's call whose brief names a profile, readable or
not, before anything is read or registered. `SUB_AGENT_START_REASON` says who can make the start
and what to do instead: do the work, start an ordinary sub-agent, or end the turn asking the main
session for the start.

### The four hooks and the registration

`50arms/hooks/builder/card-type.ts` (`CardTypes`, pure; `cardTypeEnv` in `register.tsx`
holds its `$` calls) does it on four hooks: the `tool.call` hook of the `Agent` tool,
`agent.offer`, `agent.report`, and the `agent.spawn` chain (beneath the pacing claim,
which judges the call's own model).

At the call it:

1. refuses a start that names no `model` or no `effort` (the start's own type takes both
   from the call);
2. reads `GET /api/agent-profiles/<profile>/instruction` with the target's query
   (`instructionQuery`: `card=<id>` and `&gate=<gate>` when the brief names one, which a
   gate reviewer's instruction needs; `plan=<n>`, the number alone;
   `behavior_policy=<ref>`; `behavior_group=<ref>`; `behavior_library=true`) with the
   session's own key (`reply_to_file`; the route is one text for every caller, DEC-4615;
   an unknown profile, target or gate is the route's refusal, which refuses the start with
   its reason);
3. takes the answer's `tools`, `{builtin: [...], platform: [...]}`, as the role's
   (`toolsOf`):
   - the built-in names by this session's names (`Task` is `Agent`; `Bash` brings
     `PowerShell`, a Windows build's shell tool);
   - each platform tool named for the dashboard server the session runs (`liveServer`:
     `mcp__plugin_50arms_platform__<name>` in an operator session,
     `mcp__platform__<name>` in a dispatched one);
   - and `mcp__Claude_Browser__*`, the browser pane every role may use;
4. refuses the start with the cause when the answer has no `tools` (a dashboard older than
   this plugin) or a malformed one (`toolsFailedReason`): a role never runs with every
   tool in their place;
5. removes the types of Done or Cancelled cards (only a card's types: a type of another
   target stays until the session ends);
6. registers a type of the start's own with `$.agent.register`, named
   `50arms:<profile>-<target>[-<gate>]-<load>-<n>` (the target its lowercase ref,
   `library` for the library; `n` the start's number in this load of the plugin, `load` a
   tag of the load, so a start after a hot reload never takes the name of an earlier
   start's type). Its prompt is the floor's `CARD_TYPE_BASE`, the instruction, then
   `system_message`; its tools are the role's; its effort is the call's;
7. starts the sub-agent itself with `$.agent.spawn` (a type, a model and a description:
   the spawn input carries no effort, which is why the type holds it), then answers the
   model's call itself.

A type is one start's own because its prompt carries that start's `system_message` and the
engine resumes a finished sub-agent under its type: a later start of the same profile and
target never changes the prompt an earlier sub-agent runs or is resumed under, and starts
never wait on one another.

### The start name: whose claim a gate reviewer's read makes (CP-400, DEC-7600, DEC-7606)

A gate reviewer's instruction read claims its gate on the card: no other agent can claim it
meanwhile, and only the claimant's verdict signs the gate's rules. The read comes before the
sub-agent has an id (Claude Code gives it only in the answer to the start), so it names a
**start name** as its conversation: `start-<load>-<n>` (`startNameOf`), the same mark that
names the start's type. A read that starts nothing (the designer floor's, for a fork) names
`main`.

Each start name ends once (`endStartName`, sent by `reportStartNameEnd` in `register.tsx`):

- **Tied** when the start has answered the sub-agent's id:
  `POST /api/plan-sessions/me/start-names/<name>/started` with `agent_id`. The claim, and the
  record of the texts already sent, are the sub-agent's from then on.
- **Given up** (`.../given-up`) by every start that ends without a sub-agent after its read
  was sent, the read's own failure and a failed hook included, so the gate can be claimed
  again. 50 Arms takes it even before it has seen the read.

The report runs apart from the start: it never delays or refuses one. A failure that may pass
is sent again for about six minutes, and a refusal no retry changes is a toast. A dispatched
agent's key belongs to no session: 50 Arms holds its claims by the dispatch and answers
`start_name_needs_session_key`, which is no failure.

A reload of the plugin between the read and its report loses the report: that claim then ends
with the session.

### Why the hook starts it (EV-946, EV-950)

The engine fixes the list of types an Agent call may start before the call's own hook
runs, and a type registered inside that hook is never in it (a type registered in an
earlier turn is).

- A start left to the engine, that is a spawn rewritten to the registered type, is
  therefore denied as naming no agent the call can dispatch, whether the type's offer is
  open or not. `$.agent.call` of the Agent tool naming the type is refused the same way.
- The plugin's own `$.agent.spawn` of a type is checked against no list.
- The spawn carries the brief itself as its prompt, so the usage-pacing claim (which never
  moves a designer down) and the brief records read it as they read any start. The type's
  own spawn hook (`CardTypes.onSpawn`) then replaces the prompt with `message` (a fixed
  first message when the brief has none) beneath the pacing claim, which judges the
  call's own model. A resume (`resume` set) is left as it is.
- A designer start keeps the floor through the same brief reader (`designerStartOf` in
  `hooks/plan/pacing-guard.ts`: a structured brief whose `profile` is `gate-designer`, its
  card the target; a target that is no card is refused there, since no grade can be read
  for it). The floor is Opus or the model the designer's instruction names, whichever is
  higher, at the effort it names (the `hints` of the profile instruction). The Agent
  call's own `tool.call` hook judges the call's `model` and `effort` (`designerCallCheck`)
  against the instruction it reads for the start anyway, before it registers anything.
  The `tool.check` hook judges a call that hook does not answer (a fork) and reads the
  instruction for it. Hints that cannot be read, or name no model or effort, refuse the
  start.
- **An ordinary Agent call names its model and effort too (CP-327, EV-1391):** in a
  session signed in to 50 Arms (its dashboard server lists `50arms_api`, or a sign-in is
  due), the Agent call's own `tool.call` hook (`CardTypes.onAgentCall`) refuses a
  plain-brief call naming no `model` or no `effort` with `gradeUnsetReason` (plugin code:
  no catalog event carries it), since the start hook never sees the call's effort. A fork
  (`subagent_type: "fork"`) runs on its parent's model and effort and is never refused, a
  call naming both goes on with no read, and a signed-out session is left alone.

### What the plugin owes such a start (EV-950)

The engine accepts a hook's answer to an Agent call only in the Agent tool's own output
shape (`async_launched`, `completed` or `remote_launched`: objects; a string is refused),
and gives a plugin's own start no task, so the orchestrator is never told when a
background sub-agent ends.

- The hook therefore answers a start of this session's default (background tasks on,
  `$.agent.limits()`) at once with an `async_launched` object (no output file: the
  plugin's start has none).
- The sub-agent's first report is its end, unless its stop left work of its own
  running (next section). `agent.report` records it in `$.state`
  (`ownStartReports`, written at the start by the `agent.spawn` hook, so a reload of the
  plugin loses none of it), ends the sub-agent's agent context and records its
  finish through the same `finishedAgents` record every sub-agent's finish uses
  (`endBackgroundAgent`, shared with a final task notice; the `Finished:` line names it
  and the cards its brief named).
- Then `deliverOwnReports` tells the report to the main conversation, under a one-line
  heading naming the sub-agent, by the rule of an urgent relay event (`useActiveTurn` of the shared core, `issueLine`).
  - While a main turn runs, the report is a note in that turn (`appendTrackedNote`), read
    beside its next tool result with the `Finished:` line. It is never a prompt then: Claude
    Code keeps a prompt until the turn ends, so the report came up to 22 minutes late and
    started a turn about work already done (CP-364). A turn that ends with no tool result
    after the note is followed by one short prompt that points at it.
  - In an idle session the report is a prompt, which wakes it.
  - A note of 45,965 characters was measured whole in the running turn's next model request
    (Claude Code 2.1.335). The longest of 645 reports was 14,863.
- The owed record is written by the `agent.spawn` hook first thing after the engine
  answers, and never over an entry that exists nor for a start that has already reported
  (asked inside the same write). A sub-agent that ends at once can report before that, and
  `agent.report` then writes the entry itself, matching the report by its start's own type
  (each type belongs to one start), so the early report is kept and the spawn hook writes
  nothing for it. None is ever evicted.
- The pump reads the next owed report inside an `update` (current state), and a report is
  delivered when its engine call is made (`issueLine`, as the relay's events are): it
  leaves `$.state` then, so a reload neither strands nor repeats it, and the pump does not
  wait for a prompt that settles only when the turn ends.
- A report the session then refuses is put back (at the end of the owed ones) and held out
  of every pass until the retry, shown once as a failure, whatever report and however many
  times it is tried again every 15 s, and a failed put-back names the lost report.
- A report to the main conversation says it is a sub-agent's report, not a plan event.
- The same pump sends a sub-agent the report of a run it resumed with a message
  (`$.session.send`), unless the engine told it: the engine tells a caller only with a later
  model request of its turn, and the main conversation otherwise (CP-448; "When a sub-agent's
  run ends" on `topic.dashboard-reports`). A run the main conversation resumed is the engine's
  to tell.
  - A caller that has ended (`$.agent.list()`) is sent nothing, since a message would resume
    it. One that ended its turn to wait (`waitsForOwnWork`) is sent it, since that resume is
    what it waits for.
  - A send that fails is shown the same way and tried again, and never holds the reports owed
    to other callers or to the main conversation.
- The call's `name` is carried to the start; its `isolation` cannot be (a start of the
  plugin takes none), so a call that names one is refused.
- Both answers are typed against the engine's `BuiltinToolResults['Agent']`.
- Where the engine runs sub-agents in the foreground (background tasks off), the hook
  waits for the report without spending its own budget (`waitForHook`; a reload of the
  plugin drops that wait with the hook, and what the engine then answers that call is not
  measured) and answers with a `completed` object holding the final text. The counts the
  plugin cannot see (tool uses, tokens) are 0.

### A sub-agent that waits for its own work is not told as finished (CP-415, CP-444)

A sub-agent can end its turn while a background command or sub-agent it started still
runs; the end of that work wakes it. For a start of the plugin's own, the engine reports that first
stop as `completed` all the same, and tells the session nothing itself.

- That report is no finish (`reportWaits`): nothing is recorded as finished, and its text
  is told at once under a line that says the sub-agent waits (`waitingNotice`), in words
  50 Arms does not read as an end. It is never held back: the text is often the real
  report (the last one then only says "that was an old search"), a command such as a
  server may never end, and a hold hides a sub-agent that never wakes (DEC-837).
- The run that work wakes it for has a task, so the engine announces its end with its
  own task notice. In order come `SubagentStart` (no `agent.spawn`), `SubagentStop`,
  `agent.report`, then the notice (EV-2661). So the plugin tells no second report, and the
  finish is recorded at that notice (`finishNoticeLabel`).
- A run that failed or was stopped is over, whatever it left running.

### Hidden, resumable

The registered type never joins the orchestrator's list: `agent.offer` answers false for
it, except for the resume of an agent of it (`SendMessage`, which the engine gives a task
of its own; shown to work and to deliver its completion, EV-950).

- A read or registration that fails, a start the engine cannot make or a spawn hook
  refuses (the pacing guard's or the worktree check's own words), and a hook that throws or
  overruns (the `.catch` of the `tool.call` hook names the cause, as the `agent.spawn`
  hook's names its own) each refuse the start; none starts it on the brief as its first
  message.
- A finished card's type that the engine fails to drop is a toast, never a refusal of this
  start: it stays registered and hidden and the next registration drops it again.
- Every type ends at `session.end`. A reload drops them on both sides, so after a hot
  reload of the plugin a `SendMessage` resume of a sub-agent started before it finds no
  type: the plugin's offer answers null for the name and the engine no longer holds the
  type, so the resume is the engine's to answer (what it answers is not shown yet), and the
  work goes on in a new start, which registers a type of its own.
- The Mantra is in the instruction answer. `subagent.start` is told for this sub-agent as
  for every other (`profile` is its type's name); what the dashboard attaches there is the
  dashboard's: that the Mantra never arrives twice is not shown.

### Not shown yet

- The compaction of such a sub-agent at a typical size (EV-603 shows it near 920k tokens on
  haiku only).
- The session opened inside a card's worktree (AC 96081).
- The engine's answer to a resume after a reload.
- A foreground start on the plugin's own start (the engine of the live checks ran every
  call in the background).

Tests: `50arms/tests/builder-card-type.test.tsx` (its fake engine holds the rule above: a
type registered by a call's own hook is not in that call's list; the end of a start runs
through the kit with its owed record seeded, since the test engine answers a plugin's own
`$.agent.spawn` with no agent id), `50arms/tests/pacing-guard.test.tsx`.

---
id: topic.behavior-bundle
type: Topic
title: "The behavior bundle: how the plugin fetches, checks, evaluates and delivers the texts 50 Arms gives an agent"
summary: "The behavior bundle is the set of agent texts 50 Arms renders per session. This page covers its file transport, caching, evaluation, size limits, hold, floor, spawn texts, reports and tests."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/bundle", "50arms/hooks/reports", "50arms/relay", "50arms/tests"]
why_it_matters: "Every text an agent is told at a hook moment comes from this bundle. A bundle that cannot be fetched or delivered changes what every session does, so the fetch, the size limits and the hold decide whether an agent keeps working with its instructions."
rules:
  - "The plugin ships no mantra and no event text. Every text an agent is told at a hook moment comes from the bundle that 50 Arms renders per session."
  - "Nothing in this repository restates a mantra rule, a start, resume, compaction or sub-agent text, or a briefing line. A change to such a text is made in the policy in 50 Arms, never in this repository."
  - "A bundle body never comes from a tool result. It is fetched as a file and its SHA-256 is checked against the reply file's hash."
  - "A tool call is never refused, denied or delayed because a bundle fetch failed. A context with no current bundle is held and told so, and every tool call still runs."
  - "No text is dropped. A text that cannot be delivered holds its context and is owed again."
watch_out_for:
  - "Never test with a bundle smaller than the one 50 Arms hosts: a smaller test bundle proves nothing about the size limits."
  - "A sub-agent's call-time reads are fetched before anything of its event is counted as told or reported."
  - "The spawn refusals are the bundle's policy texts. Never reword them in this repository; change the policy."
provenance:
  cards: [CP-146, CP-171, CP-182, CP-197, CP-212, CP-230, CP-273, CP-312, CP-362, CP-110, CP-401, CP-413, DX-7803, DX-7810, DX-7947, DX-8226, DX-8274, DX-8589, EV-455, EV-919, EV-1316, DEC-1385, DEC-1452, DEC-1453, DEC-3503, DEC-4265, DEC-5100, DEC-5715]
  plans: [PLAN-151]
---

The plugin ships no mantra and no event text. The texts an agent is told at a
hook moment (the mantra, the start and resume texts, the compaction and
sub-agent texts) are **behavior policies** in 50 Arms. 50 Arms renders them,
per session, into one **bundle**. The bundle lists every rendered section and
every mechanism once, names for each event the mechanisms it uses, and names
for each attachment the sections it shows. The plugin fetches that bundle and
evaluates each hook event from it. A change to any such text is made in the
app, never in this repository.

The bundle is served by `GET /api/behavior-events/bundle`. It carries every
rendered section (`sections`, by id) and every mechanism (`mechanisms`); each
event names its mechanisms by `mechanism_keys`; each attachment names its
sections by `section_ids`, with its matcher, mechanism and frequency. It also
carries the slots the plugin fills and a body `version`. The danxbot repository
owns the contract and the seeded texts (DX-7803, `src/behavior-delivery/plugin-bundle.ts`
and `src/default-behavior-catalog/policies-plugin-events.ts`).

The plugin's code for the bundle is in `50arms/hooks/bundle/`: `bundle.ts`
reads and evaluates it, `hold.ts` decides the holds, `floor.ts` holds the
plugin's own floor texts, `reports.ts` keeps the report queue and `state.ts`
is the `behavior` atom. Every `$` call stays in `50arms/hooks/register.tsx`.

## Why the bundle is read as a file

The bundle is about 31,000 characters on a good day. On the day it locked
every session (the 0.17.167 outage) it was 83,000. Claude Code refuses a tool
result that large, so a bundle carried in a tool result never arrives.

So the plugin asks `50arms_api` with `reply_to_file: true`. The platform MCP
then writes the reply body to `<temp>/danx-api/<hash>.json` and answers only a
`reply_file` with `path`, `bytes`, `chars` and `sha256`. The plugin reads that
file whole (`wholeAnswer`) and checks the file's SHA-256 (`hooks/bundle/sha256.ts`,
plain code) against `reply_file.sha256`. The following are failed fetches, held
like any other failure: a missing hash, a hash that differs, an unreadable
file, and a body inline in the answer to a `reply_to_file` call.

A key that `api()` sends and the session's MCP is too old to know is refused
`unrecognized_keys`. `reply_to_file` before DX-8226 is such a key.
`isStaleMcpRefusal` recognises that refusal for every key `api()` sends
(`ApiExtra`), and the hold line names the fix: the session's update in place while one
is under way, else the revert or the restart (`topic.update-in-place`).

For tests, the kit's `hostLimited` refuses a tool result over the limit as Claude
Code does, and `assembleBundle` lists each section once, as the wire does.

## Reading and caching the bundle

`api()` calls the route with `plugin_version`, read from
`.claude-plugin/plugin.json`, and, once a bundle is held, `known_version`. A call
below the plugin floor is refused with 426, naming the version to update to.
An answer `{version, unchanged: true}` keeps the cached bundle. The bundle is
cached per session and dashboard in `$.store`.

A bundle is current only while two things hold. The plugin's relay streams
(`RelayState.phase` is `streaming` or `held`), and the relay's session file,
`~/.config/danxbot/behavior-bundle/<session id>.json` (`relay/session-file.ts`),
names the bundle's version. The MCP never removes that file when its stream
stops. So when the relay is in any other phase, or the file is absent or
unreadable (an unreadable file is reported to the person once), the bundle is
current for 90 seconds after the last answer. In that window the plugin asks
again in the background every 60 seconds (`keepPolling`, with `known_version`).

A fetch that fails while a bundle is held, and nothing reports when the bundle
changes, holds the context as `relay_broken`. A bundle that is not current is
no bundle at all (see the hold below).

## Evaluating an event

`decide` evaluates each event. For every attachment, it checks two things: the
attachment's matcher holds for the hook's payload, and its frequency applies.
At a tool call the matcher fields are the `tool_name`, `tool_command` and
`tool_path` globs; at a sub-agent's start it is `profile`, the sub-agent's type
as its SubagentStart hook reports it (CP-335). A glob with a leading `!` holds
for every value the rest of the glob does not match. Frequency is counted per
agent context: the main conversation, and each sub-agent by its agent id. A
compaction or a clear of a context starts that context's count again. The
event's computed sections come after the attachments that matched.

A sub-agent's event also names its call-time reads (the `reads` of the bundle's
event: `key`, a GET `path`, and a `mechanism`; CP-171, DX-8274). These are the
sub-agent's open references after its compaction. The plugin fetches each read
inside `tellEvent` (`callTimeReads`). Each read is fetched as a file, with
`plugin_version` and the sub-agent's `agent_id`, and is not part of the bundle.
All reads happen before anything of the event is counted as told or reported.
Each returned `computed` text is delivered after the event's own text and is
reported with no attachment id.

The main conversation's moments make no call-time read. Their requested
endpoints and open references are texts of the moment read's answer (see
`topic.conversation-moments`).

A read fails when it errors, ends past its deadline, or answers a body that is
not `{computed}` (a text with the read's key, or null). A failed read is a text
that cannot be delivered. An event with no `reads` field is a bundle shape
error. No event is hardcoded in the plugin.

Slots are filled from `slotsOf`. The plugin fills `disk_free`, `context_tokens`,
the briefing's `owed_list`, `plan_id`, `plan_name`, `card_list`, `agent_list`
and `git_status`, and the values the hook that fires the event hands it. A slot
the plugin cannot fill becomes a line that names the slot and the event, never
a blank.

The cap is applied to everything one hook tells through one mechanism, never
to a single text. `entriesOf` joins all of a hook's deliveries, attachments and
computed texts for one mechanism into one entry.

### The plugin context mechanism is split, never saved to a file

An entry over the mechanism's served `cap` is told as consecutive entries, each
within the cap, in order and whole. Each cut falls at a line break where one is
in reach (`splitText`, counted in characters, not bytes). No file is written and
no pointer is told for it. A bundle that still names a pointer for this
mechanism (cap 10,000 today) is read the same way, and the pointer is ignored.
This is the CP-197 rule.

A sub-agent's first context (its `classic.SubagentStart` hook, `subAgentStart`)
takes the mechanism's `sub_agent` cap and pointer when the bundle names them.
DX-8589 serves the plugin context at 99,000 characters with no pointer, and at
10,000 with a pointer there. EV-455 never measured past that 10,000 limit. So an
entry over the sub-agent cap is written to a file and pointed at, as described
below. A mechanism whose `sub_agent` is null serves that context as the rest
does. A mechanism with no `sub_agent` key is a bundle shape error.

Another mechanism over its cap (`plugin.subagent_start`) still gets its whole
entry written once to `~/.config/danxbot/behavior-text/`. The bundle's pointer
sentence names that file, and the plugin tells the agent that sentence. A file
that cannot be written holds the context: the text was not delivered. The plugin
never puts a warning line in its place.

The limits are the ones Claude Code was measured to deliver whole (EV-455 round
2 on DX-8589, Claude Code 2.1.330, on one machine). The documented 100,000 and
200,000 are not used. One entry holds up to 99,000 characters (`ENTRY_MAX_CHARS`).
The entries of one delivery together hold up to 132,000 characters
(`DELIVERY_MAX_CHARS`, the one constant for it). The point where Claude Code cuts
a delivery lies between 140,000 and 210,000 characters.

## Delivery size limits and splitting

One delivery holds at most 132,000 characters (CP-197). The entries that a
main-loop prompt or a tool result adds are fitted to that limit by `fitDelivery`
(`hooks/bundle/fit.ts`), at the hook's last write (`hookTold`). The kept state is
`Behavior.kept`, per agent context. Whatever does not fit is kept in order and
whole. The context's next prompt or tool result tells it, after that hook's own
texts. A prompt's texts begin with its time stamp. A held context's line leads a
tool result. Kept texts are never dropped and never joined past the bound.

Entries kept for a sub-agent end with that sub-agent (`endAgentContext`). Entries
kept for a conversation that a compaction or a clear replaced were already
counted as told and reported as delivered. So the new conversation is told them.
The only exception is the role among them: the role is dropped (`startArrived`),
because it is told afresh, whole.

Texts are told on the model's own call only. A call the plugin raises returns
before the model sees it, so the plugin's own `get_session` and `session_connect`
never use up a delivery (`raisedByPlugin`, `relay/refusal.ts`).

A text over 132,000 characters, even alone, is split into entries within
`ENTRY_MAX_CHARS` and told over consecutive hooks in the same way. It is never
dropped, and it is never replaced by a line telling the agent to keep working.
CP-230 and DEC-5100 set this rule: a text that dictates behaviour is delivered
whole, or the agent stops.

The time stamp of a prompt is the plugin's own line (`timeLine`), in every
session, signed in or not. It is not a bundle text and not a slot. It comes
first and is not an entry of `hookTells`, because a time stamp kept for a later
hook would tell the wrong time.

## Holding an agent with no bundle

A missing bundle holds the instructions, never the tools, and it is never a
fallback. This rule comes from PLAN-151 R-21, DEC-1452 and DEC-1385. A "bug in 50
Arms" must never render agents useless.

An agent context (the main conversation, or a sub-agent by its id) with no current
bundle is held. Every tool call still runs. The hold is announced beside a tool
result, a prompt or a start (`holdNotice`, `Hold.noticed`), with the line the
context is due (`noticeOf`). Each line is told once, and never after a later one:

1. The unconfirmed line, in the first 2 minutes, to a context that is owed
   nothing. It has its instructions, and only whether they changed is unknown. So
   the line says that they still apply.
2. The loading line, in the first 2 minutes, to a context that is owed texts. It
   says that they arrive with a later tool result. A context told the unconfirmed
   line that is then owed texts, such as after a compaction, is told this one too.
3. The hold line for the reason (in `floor.ts`), after 2 minutes from the first
   failure. It names the failure (its status, its route and since when). It tells
   the agent to tell the person and keep working.

A deploy restart takes about 35 seconds, so most holds end in the first 2 minutes.

One delivery tells a context one state of its instructions, true as it is
delivered (`hookTold` in `state.ts`, CP-401). A hook can word a line and leave it
for the context's next hook: a connect whose reply carries the role defers all it
tells, and a hook the engine gave up keeps its leading lines. So the last write
of each hook leaves out every unconfirmed, loading or hold line (`isLateLine`)
once the context is no longer held past that delivery: its hold has ended, or it
is a hold for an undelivered text that this delivery tells
(`holdEndsDelivered`, the same check `releaseWhenDelivered` ends it by). A
delivery that still carries such a line never carries the line that says the
owed texts arrived (`OWED_ARRIVED`): the texts that did arrive are told beside
the late line alone.

A context is owed texts when one of these waits for it:

- a start event or a moment;
- a text whose delivery failed (`undelivered`, `retell`);
- the main conversation's role or policy parts, when they were not told for what
  the session holds now;
- the reminder of a finished sub-agent;
- the texts of a sub-agent's own compaction.

A plugin never refuses, denies or delays a tool call because a fetch failed. A
moment that fires meanwhile is owed. It is read once a bundle arrives, on the
context's next prompt or beside the result of its next tool call, and on no
other channel: a Stop never uses it up. An owed start keeps the matcher fields
and slots its hook saw (`OwedEvent`), so it is told as it fired. A start whose
reads run past the hook's
8-second deadline is owed the same way. The read that goes on changes nothing;
the moments' rules are in `topic.conversation-moments`. A failed retry goes back
to the front of the owed moments.

One hook has one wait. Once a context is held, later calls of the hook are
answered from that wait while a fetch is in flight. A held main conversation
gives its queued jobs back at once, and it leaves the ready list only once the
hold line starts. A start the plugin cannot read for is owed, whatever failed.
Only a session known to be signed in is also held (`startUnread`), and that
hold is one for an undelivered text: a current bundle never ends it while the
start is owed (CP-401).

A text that cannot be delivered while the bundle is current holds the context
as a failed fetch and owes the event again. Such a text may be a shape error
found while deciding, a sub-agent's open references that could not be fetched,
a moment's read that failed, or a carrier file that could not be written. The
hold survives bundle answers (`Hold.undelivered`). It ends only when the text is
delivered, so it reaches the hold line and is reported like any other hold.

A text that no start owes, such as a tool, skill or sub-agent stop text, or a
prompt's text, is kept on the hold as `retell`, with its matchers and slots. It
is told again, one at a time, beside the result of the context's next tool call.

A sub-agent that ends releases its holds and its owed texts. A hold that has
passed the hold line is reported (`endAgentContext`). Only an end that the engine
signals releases a context: a foreground agent's own stop, a direct background
agent's final notice (which also ends the idle agents under it, `endedWithParent`),
and an agent's eviction from `spawnedAgents`. An end that is only inferred, such
as a nested agent whose parent stopped, keeps its hold and its texts. An agent
still alive therefore stays held and is told.

A signed-out session is no failure. It gets the sign-in invitation
(`SIGN_IN_INVITATION`, `floor.ts`) at startup, and no other 50 Arms text.

## The floor: the only texts the plugin keeps for an agent's conduct

The floor is the plugin's own text, and it is the only text the plugin keeps for
an agent's conduct. It is `hooks/bundle/floor.ts`. Each line is the plugin's own
function, called with `{{slot:name}}` placeholders. The floor holds:

- the sign-in invitation;
- the unconfirmed line, the loading line and the hold lines;
- the relay failure lines;
- the revoked-key, sign-in and expired-permission notes;
- the foreground-lock notice;
- the disk check's fault lines;
- the machine-registered note, told before any sign-in (DEC-3503);
- the failure line that a failed report tells;
- the refusals that a plugin check decides and that no policy words: the
  compaction hold, and the spawn refusals for a claim or a grade that could not
  be read;
- one floor line for each workflow text that is a policy (see the next section).

The plugin sends its whole floor set to `PUT /api/plan-sessions/me/plugin-floor`
when the bundle's `floor_lines_plugin_version` is null or older than the
plugin's own version. The app lists the floor read-only (DEC-1453). The plugin
never reads a line back. The route refuses the whole set when a line's reason is
not a snake_case key, when it names an event the catalog lacks, or when it holds
more than 100 lines.

## Spawn refusals are policies

The spawn refusals are policies (CP-182, PLAN-151 RULE-46).
The check, the refusal and the slots are plugin code. The words are the bundle's
policy text for the moment's own event. They are fired only while that event's
case holds (`workflowWords`, `register.tsx`).

A pacing refusal (`pacingRefusal`) is named by its cause: `subagent.refused.pacing_level`,
`.pacing_budget`, or `.pacing_queue` for the claim's `reserved`. Then comes
`.pacing_figures` when the claim's answer carries figures. After the figures of a
`.pacing_budget` refusal comes `.pacing_held` with the count of held slots
(`reservedAgents`) when it is above 0. Then comes
`.pacing_ticket_waiting` or `.pacing_ticket_ready` when the answer names a ticket.
The hold minutes of a ticket are the answer's own.

A claim that could not be made is refused in the plugin's own words
(`claimFailedReason`), because there is no answer to word it from. When 50 Arms
answered the claim with an error status, those words carry its refusal (CP-319):
the status, `error` and message, then what to do: the texts of `policies[]`, else
`instruction`, else `next_step`. An answer with no body is told by its status alone.

A designer refusal is its shortfall event, then its fix event
(`subagent.refused.designer_fix_call`). The refusal is judged on the model's own
Agent call (`designerCallCheck`, DEC-5715), from the call's `model` and `effort`.
The start hook is never given the effort (EV-919). So for a structured brief, the
check runs in the Agent call's own `tool.call` hook (`CardTypes.onAgentCall`),
before the start's type is registered. For any other call, it runs in the
`tool.check` hook, which skips the engine's check of the plugin's own start.
That start's input carries no effort (CP-312, EV-1316).

The plugin declares no sub-agents (DEC-4265, CP-110). `50arms/agents/` does not
exist. An agent starts a sub-agent with the built-in agent, passing `model` and
`effort` in the Agent call. Pacing reads them from the call, never from an agent
type's name.

The event's floor line (`WORKFLOW_FLOORS`, `floor.ts`) is told only when no
text arrives. Never reword these texts in this repository: change the policy.
Both refusals answer with a reason rather than context entries. So neither goes
through `hookTells`. They take no moment, no role and no kept entry; the
context's next prompt or tool result tells the rest.

## Reports to the dashboard

Reports are sent in the background by `flushReports` (`reports.ts`). A hook
never awaits them. There are four kinds:

- `kind: "delivery"`: each delivery of a text.
- `kind: "hold"`: each hold. An open report is sent only for a hold that 50 Arms
  answered, an outdated plugin or a revoked key. Every other hold is reported once,
  with `ended_at` when an answer ends it.
- `kind: "report_failed"`: a report that failed loudly, with a final
  refusal (400, 428) quoted as the reason. Any other failure says only its status, or `no
  answer`: its words can be the machine's, and stay in the session (CP-413).

- `kind: "text_sizes"`: the sizes of the repo's instruction files and of the
  plugin's own texts (see "The text sizes" below). It is never retried and never
  loud, unlike what follows.

They go to `POST /api/plan-sessions/me/behavior-events`. A failed report is kept
in `$.state`, so a hot reload keeps it. It is retried at 1, 2 and 4 minutes. It is
never retried after a 400 or 428. Then it fails loudly: the context is told once,
and the band shows the failure until a later report is sent. That later report also
lets a new failure be told again. The `report_failed` itself does neither, since it
only records the failure (CP-212). No report delays a hook. The plugin's own writes
sign nothing (DX-7947, acceptance criterion 76319).

## The text sizes

50 Arms lists the size of every text agents are sent (PLAN-202 GOAL-2). Two kinds
it cannot see: the instruction files of a connected repo, which Claude Code loads
from the checkout, and the plugin's own texts. `reportTextSizes` sends their sizes,
never a text, once in a session, from the first load that finds it signed in with
its agent (CP-440). The report's shape is set on DX-12921 (CHK-123745).

- `repo` is the GitHub `owner/name` of the checkout's `origin`. A checkout of a repo
  the team has not connected reports nothing.
- The instruction files (the root `CLAUDE.md` and every file under `.claude/rules`)
  are read from `origin/HEAD`, never the working folder, so a card's draft is not
  taken for the repo's text. `as_of` is that commit's time. A checkout with no
  `origin/HEAD` reports nothing; `git remote set-head origin --auto` names it.
- The plugin's own texts are the prompt stamp at its widest and the floor lines, each
  once with its slots unfilled. An installed plugin has no git history, so each
  carries a hash, and 50 Arms keeps when it first saw it. The stamp is made from fixed
  times, so its hash changes only with its wording.
- `chars` counts Unicode code points.
- A report that fails, for any cause, is dropped with a debug log line
  (`topic.dashboard-reports` says why).

The tests are `50arms/tests/text-sizes.test.tsx`.

## Telling a text outside its own hook

Claude Code refuses a plugin's `$.prompt.submit` when a still-running
`prompt.submit`, `tool.call` or classic hook started it. A detached task and a
`$.clock.after(0)` timer count too. The refusal lasts until that hook has ended,
and its message reads `called from a <hook> hook, it would wait on the turn this
hook is holding`. The test engine refuses it the same way (CP-273).

So every prompt the plugin submits goes through one loop, the **courier**
(`runCourier`), which `onSessionStart` starts once that hook has ended. It alone calls
`$.prompt.submit`, the relay's events included (CP-362). `handToCourier(line)` answers
once the engine call is made, with `done` for how it ends; `submitEvent(line)` answers
how it ended. Never wait for that inside a hook: the prompt enters only when the
running turn ends.

`tellModelAwake($, text)` is the telling no caller waits for, and it toasts a text that
did not enter. It is used for a failed report, a permission decision, a sign-in's
outcome, the machine's registration and an agent refusal. The tests are
`50arms/tests/report-failure-told.test.tsx` and `plan-relay-hook-refusal.test.tsx`.

## Every dashboard call goes through the session's server

Every dashboard call goes through the session's own server, with `$.mcp.call`.
The plugin never spawns the `platform-mcp` CLI.

## Testing the bundle

Test it with the kit's `world.bundle` (the version, the floor, events by catalog
key, and an error override), `world.eventText[name]` (the old registry event
names map to catalog keys by `BUNDLE_EVENT_KEY`), `world.deliveryReports`,
`world.floorSends` and `world.bundleReads`, all in `50arms/tests/plan-kit.tsx`.

The tests are apart by subject, and share `50arms/tests/behavior-bundle-kit.tsx`:

- `behavior-bundle-hooks.test.tsx`: the start texts, a bundle that cannot be had and
  the reports.
- `behavior-bundle-role.test.tsx`: the role from `session.bind`.
- `behavior-bundle-file.test.tsx`: a bundle of the hosted size, read as a file.
- `behavior-bundle-holds.test.tsx`: a running session's stale, late or signed-out
  answers, its holds, and its end while it holds.

The pure parts are tested in `50arms/tests/bundle-pure.test.tsx`. The moment read has its own tests (see
`topic.conversation-moments`).

The `GET /api/reminders/event/:event` route is no longer called. DX-7810 deletes it.

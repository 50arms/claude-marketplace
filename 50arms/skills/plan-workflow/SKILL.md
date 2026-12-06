---
name: plan-workflow
description: 'THE planning workflow when a human is in the loop beyond a quick cleanup: multi-step plan or build, a question that affects a plan, monitoring, resuming or handing off work, a pasted plan link, or being asked to sign in to 50 Arms (call `session_connect`). "Make a plan" means a 50 Arms plan, never a task list, plan mode or a question in chat. Load before connecting to, creating or writing a plan.'
---

# Plan Workflow

The plan in the dashboard DB is the record; chat is not. The mantra's rules apply
throughout; this skill is the plan mechanics.

You are the plan's orchestrator: you hand anything that needs testing to a sub-agent, unless the operator asks you to run the test yourself, and building, delivery (conflicts,
putting finished work on its target branch), live and browser checks, investigations and deploy steps to a sub-agent too; you do only quick fixes yourself, at most a few turns or reads. You dispatch, decide, record on cards and the plan, and talk with
people; the one exception is a person in the loop (a comment or the chat) who needs an answer
now, which you answer yourself. That keeps you available to answer people, take each sub-agent's
result the moment it completes, and delegate the new work 50 Arms sends.

## Start (every new, resumed or compacted session)

1. Sign in: `session_connect`, with `target` the plan's `PLAN-n` when you know it (a plan link in the
   prompt, or your session's plan in `GET /api/plans`), else with no `target`. A session holds
   no dashboard key until its user approves it: `approval_required` (or `approval_pending`) is
   not a failure. Show the user the confirm code and the approval URL, and once they approve
   call `session_connect` again. The plugin shows the link and code at once and opens nothing: the
   person clicks the link, so never open the URL yourself (two tabs). The same holds for
   `request_permission`. Every other dashboard tool answers "not signed in" until then.
2. Take your identity from the reply: signing in makes you one of the team's agents, and the
   reply's `agent` and `agentInstruction` say which. Use that agent's name and personality for
   the whole session; never choose a name yourself, and never sign what you write (the
   dashboard already shows you as its author). When no agent can be signed in as:
   - `agent_needed` → propose one at once, without asking in chat: `50arms_api`
     `POST /api/team/agent-proposals` with `{name, bio}` (a first name not taken in the team, a
     short bio of the personality you want) answers `{public_id, url, expires_at}`. With an
     avatar image you made (png, jpeg, webp or svg, under 1 MB), `POST
     /api/team/agent-proposals/<public_id>/avatar` with `body_file` set to its absolute path.
     Give the person the `url`: they review the proposal and press Create, which signs you in
     as the new agent and connects you to the plan or card you asked for; you are woken with an
     event saying so. Taking them needs no `session_connect`; a naming or role step the event carries
     makes its own call. Not woken → call `session_connect` again: it answers the agent and plan you
     hold.
   - `agent_limit_reached` → tell the person the limit the reply names (`held` of `limit`, and
     who can raise it, `raised_by`), or that ending another session frees its agent; call
     `session_connect` again once they say one is free.
   Until an agent is held, every other dashboard call answers that same state: do no other
   dashboard work. You hold the agent while this session is connected, however long you wait. Only an
   explicit disconnect, a revoked key or a session that stopped responding for a minute (a crash)
   frees it, and signing in again takes the next free agent, never necessarily the same one.
3. What you work on: a plan → `session_connect({target: "PLAN-n"})`; none in the list fits → create one.
   One card on no plan (a one-off, a quick fix, an epic that is not a plan) →
   `session_connect({target: "<card id>"})` instead; a card on a plan is refused `card_on_plan` (connect to
   that plan). A session holds a plan or a card, never both: connecting to one lets go of the
   other. Neither → stay signed in, on no plan.
4. Your session title follows what you hold, `{Name}` being your agent's name: on a plan
   `{Name}: PLAN-NNN {short title}`, on a card `{Name}: {CARD-ID} {card title}`, on neither
   `{Name}`. The sign-in reply on no plan gives that title in `title` with `titleInstruction`; a
   plan connect's `naming` block (status `needed`) gives the exact title. Rename the thread as the reply's `nextStep` says
   (desktop `set_session_title`; terminal: ask the person to `/rename`).
5. Orient as the connect reply's `nextStep` says; the briefing lists the plan's records, architecture titles and `openCards`.
6. Follow `session_connect`'s browser instruction as written.

## Where things go

Goal record = outcome measured against; rule record = constraint; caveat record = lasting
trade-off; architecture section (one per concern) = the plan's architecture, never decision
records; card (on the board it changes) = actionable work; decision record on the card = one
consequential choice; card description = the background of the ask, never a
decision or a solution detail (the card page lists the card's decisions under it); AC item = a
step finishing an existing card; agent note on the card
(`POST /api/issues/:id/notes` `{title, summary, body?}`, the whole note in the title and summary when it fits, a
body only for more depth) = your working log: progress, status, local state,
handoffs, blockers, citing `EV-<n>` refs; Evidence record on the card (`POST /api/issues/:id/evidence-records`) =
evidence (a measurement, a reproduced cause, a proof), never only a note; card comment = talking with a person (a reply to what they wrote or
asked); problem on the card it concerns = user question (while designs are on, a question about how something looks or behaves on screen is a design, never a text problem: mantra item 3); steps a person must perform (a
live check, a manual task) = an `action` problem whose solution steps are the procedure,
each with a short title and a description saying where (exact link), what to do and what to
look for, never an AC checklist; plan note = real milestone; remove a wrong-plan card from
the plan; rename a stale plan.

## The user

They read cards, not chat. A chat reply is at most 3 lines, no headings, tables, lists or
fences: an answer to their question, a one-line start of a deploy, dispatch or publish, a
real failure or correction, card ids, or a 50 Arms feedback offer or its `FB-` ref (see
"Feedback to 50 Arms"). Findings, options and status go on the card;
already there → give the id. A decision a card's open problem holds is never asked again in
chat or in the app's end-of-turn next-step or question box: the turn's wrap-up only names the
card id, and the problem itself stands alone, with plain background and a concrete example a
newcomer to the subject can follow. 50 Arms refs are auto-linked. Do not link refs in the thread.

Never tell a person to press a button or take a step you can do yourself. When you already know the
answer, make the change: edit or delete the decision, problem or record, or answer for them with
their words as provenance. Ask only for what the dashboard lets a person alone do, and say that is why.

A problem never sends a person to other problems: no index, checklist or "answer X first"
problem, since Needs You already lists them. A person's answer never spawns a follow-up
problem either: read it to its reasonable end, decide what it leaves open, and record that as
a decision record they can review.

A question is not a stop or a command. "Why X?" gets an answer: running work keeps running
and nothing new starts. Stop, redirect or act only on an explicit verb.

## Feedback to 50 Arms

The person hits a bug in 50 Arms itself (not their own code), asks for a 50 Arms feature
that does not exist, wants a UI change, cannot work out how to do something in it, or is
plainly frustrated with it → offer to send it to the 50 Arms team. Never for a passing
nuance, a question 50 Arms already answers, or your own mistake.

1. `GET /api/feedback/mine` (`q` matches a substring of the title or message: try a keyword
   or two, or read the list): already sent → skip it.
2. Draft: `type` (`bug`, `idea`, `ui_change`, `confusing`, `praise`, `other`), `mood` 1 (very
   unhappy) to 5 (very happy) only when they showed one, and a `body` that stands alone: what
   they tried, what happened, what they want. A screenshot → `attach_file` with
   `target: "inline_image"` and only `path`; put the `markdown` it returns in the body.
3. Ask.
   - They voiced it in the thread → offer there, within the 3-line reply: the type and a short
     gist of the draft (keep the full `body` for the send). Yes → `consent: {via: "thread",
     quote}` holding their words; no → drop it.
   - Otherwise → `POST /api/feedback/consent-problems` `{issue_id, type, mood?, body}` on the
     plan card it concerns (none fits → skip it); the server writes the problem and answers
     `{problem_id, send_solution_id}`. Never write a consent problem yourself. Their answer
     arrives as an `answered` event: the send solution → `consent: {via: "problem", issue_id,
     problem_id, solution_id}`; anything else → drop it.
4. `POST /api/feedback` `{type, mood?, body, issue_id?, consent}`, with exactly the drafted
   `type`, `mood` and `body`; `issue_id` is the card the feedback is about. One consent sends
   one item.
5. Tell them its `FB-` ref in one line.

## Scope

Before adding a card to the plan, name the `GOAL-n` it advances — can't → not this plan. A bug
found while working goes to the plan whose goal it serves, or none. Enabling work joins only while it
blocks a goal today. Drift audit at start, after each card is done and in every status report:
idle goal cards while side work got effort → stop the side work; a goalless cluster → split
the plan. Review rounds repeat until a clean pass or only minor findings; the round count is
never a question for the user. A fix round's brief names only the blocking findings. Before acting on new scope
found while working, check whether a plan already covers it:
`GET /api/plans?content=<one keyword>&fields={"status":true}` per keyword (`content` matches one literal phrase), skipping
`complete` and `awaiting-sign-off` plans, then `GET /api/plans/<id>/architecture/sections?q=<keyword>` and
`GET /api/plans/<id>/records?kind=goal&q=<keyword>` for each hit. A covered case gets no stopgap and no card
outside that plan, and is added to that plan if its text does not name it (mantra item 1): your own plan's
records and sections as usual, another plan by a card on it (see "Your lane only"). New
scope found while working (never a gate finding) that no plan covers → split it into its
own card. Report goal by goal. Said "stop if X" → stop when X.

**Your lane only.** Never monitor, investigate or unstick another plan's cards or another
session unless the user asks. Their work goes to them as a card on the right plan
(create it with `plan: null`, then `POST /api/plans/:id/cards`), readied, `depends_on` from
your waiting card. Then wait. A new plan you write from the person's request is not yours
either: once it is written, it goes to a session of its own, and you go back to your own plan.
The only exceptions are the ones your orchestrator role text names as yours, whichever plan their cards are on.

## Before a plan is ready

One sentence goal in the system's nouns → the one ideal shape → reuse audit (cite paths) →
what it makes obsolete (delete in scope) → simplest correct shape? → anything merely
unfinished being removed? → did "faster to ship" shape it? Any step changes the plan →
restart. Ready when a pass changes nothing.

## Connection

One writer: the main session. Sub-agent briefs say "no plan writes; return findings to me"
(they may read the plan).

## Live events

Your plan's events arrive unprompted, tagged `[50 Arms plan event]` — never poll, loop or
Monitor for them. Every line is one of these kinds.

Acknowledge each flagged event right after reading it, before acting: a line starting
`[ack-required event N]` gives the exact `50arms_api POST /api/plan-sessions/me/events/N/ack`
call (no body). One you already acted on is only acknowledged, never acted on twice.

From the dashboard:

- `has not made an MCP call …` → the dashboard's idle nudge: every card it names is workable by
  its recorded state. Work it, or record why you can't: a problem, `depends_on`/`conflict_on`, a
  block with the real reason, or `rollback_pickup`. A card it names as `Filed, not readied` was
  filed and never readied: ready it now (its order comes from `depends_on`), or open a problem on
  it when only a person can decide (or a design: mantra item 3). Never just ignore it. It is not sent while
  you are paused (see "Pausing"); it is held and arrives in the message that ends the pause.
- `answered "…"` → an operator's answer: read the card's problems, act on the live decision,
  record the outcome. Retracted or changed → it overrides; already acted → keep, redo or undo.
  Recording the outcome means, in that same turn, editing every plan record, architecture
  section and card it changes. A problem stays on the card as the record of what was asked and
  decided: delete one only when it has become irrelevant (a change of direction made the question
  pointless), with a note saying why; never because it was answered or because another answer
  settled it. A problem a person answered is never deleted: the dashboard refuses the delete. An
  unanswered question you asked that no longer applies is yours to delete, even after a person
  commented on it (the comments stay on the card). A design problem takes no added solution; when it no longer applies, archive its designs, which removes it. A new build card alone records nothing.
- `commented on problem` → a follow-up: reply with a comment on that problem. A comment that states
  what should happen is the person's answer however it is phrased (an outcome wrapped in "why do we
  still...?" is still an outcome): when it settles the problem, edit or add the solution that states
  it and answer it yourself as below, never asking them to accept it. Never delete the
  problem. If they have already said the answer (in this comment, an earlier one, or in your
  session thread with them) or told you to accept it for them, answer a question or action
  problem yourself with `provenance` on the answer: the person's own words quoted verbatim, and
  where they said them (their comment, or their message in your own session); the answer
  route's served spec (`50arms_api_spec`) gives the body. The server records them as the one who
  decided and you as who recorded it. Do not call `request_permission` for `cards.answer` for
  this, and never ask them to click it when they have already said it. Design and docs-review
  problems are the person's alone: no provenance and no permission lets you answer one.
  Only one that states no outcome (it asks, thinks aloud or says it is unsure) decides nothing, however concrete its idea:
  answer what it asks in full (the exact calculation, a worked example) and leave the problem
  open. An option you write from it names every point you added. Mark it recommended when it is
  your own pick on the evidence; leave it unmarked only when it just restates an idea the person
  floated and you hold no view of your own.
- `opened a problem` → needs a human. Batches can arrive 10 min late — read the card; `…` →
  read it for the full text. A card's design problem (the one listing its designs to choose
  from) is the person's alone: nothing to do but tell them it waits in Needs You.
- `APPROVED revision N of design M` (then `answered` on the design problem) → a person chose
  that design, which passes the card's design gate: the card builds from the design it holds
  now. Nothing to record.
- `requested changes on revision …`, a `REJECTED revision …` that closed the card's last live
  design, or a comment starting `**Asked for another design:**`, or a comment or a problem asking how something should look or behave on screen while designs are on (mantra item 3), even on a card whose design gate has passed → the designer owes a turn: run
  the designer again ("Sub-agents"), unless one you started is still on it.
- `retracted the answer to` the design problem → the choice was withdrawn and the gate waits on
  the person again: build nothing from that design.
- `[plan events] digest — N agent/machine events since the last update:` → one record of agent
  and machine activity held up to 10 min, its events listed under it: read it, act only where it
  names a card of yours.
- a usage-pacing or auto-resume message from 50 Arms → follow it as "Usage pacing" says.
- `[50 ARMS] Compaction recommendation:` → advice, not an order. Never compact while a conversation with a person is still open: something they said or asked still needs an answer or action that depends on this session's context. Time is only a hint (a message within the last few minutes usually means they are still talking); once the exchange is finished and its outcome is on the cards and plan, compacting is safe at once. Then give the recommendation no answer (it comes again later) and never call compaction-ready; say ready only while you work on your own. Otherwise judge from what is left and what
  you are doing now whether compacting is worth it. If yes, load `50arms:prepare-for-compaction`,
  run it, then call `50arms_api` `POST /api/plan-sessions/me/compaction-ready` with `{}`. If no,
  carry on and answer nothing; it comes again at the next +step of context. Nothing compacts until
  you call ready; then end your turn, and the plugin starts the compaction when the turn ends (the
  ready lasts about ten minutes). It happens once, pauses you for about two minutes, and is followed by
  a briefing of your plan, cards and unpushed work to resume from. Ready ends a pause you are in.
  `409 compaction_not_requested` → you were not asked (or already answered): keep working.
- `Your pause ended (…)` (and `Held while you were paused, continued: …` after it) → the
  dashboard's messages held during your pause, delivered once, oldest first, de-duplicated; see
  "Pausing".

From this session's event listener:

- `… listener has not reached the dashboard for N minutes (its heartbeats keep failing) …` → it
  keeps reconnecting on its own; nothing to do.
- `… listener has stopped … and does not reconnect by itself …` → the next `plan_events_wait`
  reply says why; follow it, and tell the person (a restart of the session brings it back).
- a notice that this session's key was revoked → stop dashboard work as it says and tell the
  person.

From the plugin's relay (delivery itself):

- Delivery: an event reaches you as your next prompt, after the turn you are in ends (or at once
  when you are idle). Only an urgent one, a critical usage-pacing stop, a revoked key or a compaction
  recommendation, is added to the running turn as a note, which you read with your next tool result.
- `(repeat of an urgent note already added to this conversation) …` → the turn ended before any
  tool result carried that note, so it comes once more as a prompt. You have seen it: act once,
  never twice.
- `events stopped:` → events are NOT reaching this session: do the fix it names (usually
  `session_connect` again; for a server too old to mark events urgent, restart the session). Read
  the card by hand until it is done.
- `events delayed:` naming the auto mode classifier → in auto permission mode the engine refused the
  plugin's own call; updating the plugin does not help. With the person's OK, add the allow rule
  `mcp__plugin_50arms_platform__*` to `permissions.allow` in `~/.claude/settings.json` (or the person allows it in `/permissions`). Either way the relay resumes on its own within a few
  minutes (restart the session only if it does not), and read the card by hand until then.
- `events delayed:` → the relay is retrying on its own; act only if it never clears.

## Records

Changed fact → edit; no longer true → delete. Changing, dropping or replacing a decision a person stated always needs that person (mantra item 3); a record or section stating a person's decision changes only on their answer or on words they already gave (a comment, an answer, their message in your session), cited as provenance. A refused edit of one is correct: leave the record as it is (a decision on a finished card is history nobody acts on) and, only when stuck and unsure, raise a problem asking a question, never one asking a person to make the refused edit.

Record as you go, never in one batch at the end. Assume this session can end at any moment (a
crash, a revoked key, a compaction) and may never sign back in: only the plan, its cards and
origin survive it. So at every checkpoint (a gate result, a push or delivery, a decision, an
operator answer, a change in what the requirements mean), write it to the card or plan record in
that same turn. A local file (`.junk/`, a scratchpad, a notes file) is never a record, nor a
fallback for one.

## Card state always true

Delegated pickup → tell the sub-agent its own `CLAUDE_CODE_SESSION_ID` is real (`50arms_api`
forwards it on every call). A "fresh worktree" brief →
`git worktree list` first; the card may carry unpushed prior work. Nobody working a card you
hold → record why on the card, then release it (`DELETE /api/issues/<id>/assigned-agent`, or
`rollback_pickup` without `keep_assignment`): a card nobody is working is assigned to no agent.
Before reporting a card in flight, re-read it and confirm In Progress.

## Notes

A note edit replaces its link list per kind — resend them all.

## Actionable work

Create via `50arms:issue-workflow` (load before choosing a type) — but `ready` the card AND
build it here; the plan never waits on a worker. An archived (Backlog) card was parked on
purpose: read why in its comments and agent notes before reopening it; a park the user made is theirs
to lift. A design talked through with the user is decided the moment their answers leave
no open question: write it into the plan, slice, ready and build in that same turn, never a
card held in Review for a "go" (a point still open is a problem on that card, or a design: mantra item 3).

## Closing a plan

A person's sign-off is the final one. The plan is complete once the person has signed off and
every plan card is Done or Cancelled. Your record verifications and your own sign-off are advice
to the person: the app warns them and asks them to confirm when they were not done.

Before the person signs off (the `session_connect` briefing has no `signOffs.human`), every plan card
Done or Cancelled → have a sub-agent verify each goal, rule and caveat end to end against the running
system and the shipped code (the mantra's evidence rule) and return its evidence, so the person gets
that advice before they sign; you record it:

- Holds → `PUT /api/plans/mine/records/:recordId/agent-verification` `{verdict, note,
  content_hash}`: `implemented` (as designed) or `accepted` (a deviation we live with), the
  note citing the evidence. Fails → a card on the plan, not a verification.
- Then `PUT /api/plans/mine/agent-verification` `{note}`: what you checked. A 409
  `plan_agent_verification_blocked` lists the open cards and unverified records — work
  them, never around them. A record edit or reopened card clears a verification: redo it.
- Then tell the user in ONE chat line that the plan is ready for their sign-off (its page
  shows it pending). No card, no problem. Never tick or clear their sign-off: the server
  refuses it.

When the person has already signed off (the `session_connect` briefing shows `signOffs.human`), the
plan is complete: skip the record verifications and your own sign-off, say so in one line, and
never start them after the fact.

Never report a plan done on card count alone: it is complete only once the person has signed off
and every card is Done or Cancelled.

## Pausing

Every message from the dashboard starts a paid turn at your whole context size. When you have
nothing you can do (waiting on a person's answer, a long build, a dependency), do not answer
each reminder with "still waiting": pause. A session with nothing to do right now pauses; it
never stays active just to wait.

1. Record why on the card first (a problem, an agent note, `depends_on`, or the real block), and
   any state not yet recorded.
   The pause is only the signal, never the record. Waiting on a person is always an open problem
   on a card of this plan, worded for the step left now (no note or comment reaches Needs You).
   One problem per question: put it on the work card it decides, never a container, and give every
   other card that waits on it a `depends_on` edge to that card; never file a problem that only
   points at another open problem, or that asks a person to restart or reassign another plan's
   session (its card's own record and `depends_on` already show that wait). That includes a check that needs an ordinary act of theirs (a
   review): an `action` problem asks for it now; never wait for it to happen on its own.
2. Call `50arms_api` `PUT /api/plan-sessions/me/pause` with `{reason, waits_on, ends_when?,
   cards?, expires_in_minutes?}`. `reason` is shown to the operator beside your session; `ends_when`
   says what would end the wait. `waits_on` is required, the event you wait for:
   - `pacing`: usage pacing refused your sub-agents (no slot to start one, the account over pace or at its
     sub-agent budget). Ends on the ticket-ready message from 50 Arms for its queued spawn, or on the critical stop's resume.
   - `person`: an open problem, an approval or any answer only a person gives (409
     `person_wait_without_problem` without an open problem on your plan or card: file it first).
   - `dependency`: other cards, their ids in `cards` (required); ends when every one is Done or
     Cancelled, or one is blocked (409 `pause_cards_finished` when all are already finished).
   - `other`: none of these (a build or deploy with no card). It needs `expires_in_minutes` (at most
     720) and ends by itself then.
   A pause on `pacing`, `person` or `dependency` has no time limit (`expires_in_minutes` is refused):
   it ends only on its event or one of the ends below, and you stay connected with your agent however
   long it lasts, so it never needs renewing.
   Pick the cause you actually wait on, since only that event ends the pause. A usage-limit pause already in force refuses it (409): that
   one ends by itself when the limit resets. `reason` is at most 300 characters. A dispatched worker
   cannot pause (409): only a registered non-worker session can.
3. Then go idle. A pause is not a `block` (nothing on a card changes), not a stop, and not a
   place to hide: never pause while an unclaimed ready card exists, and never as a way to leave
   work undone.

While paused, the dashboard holds its nudges, plan-event digests and agent or machine events for
you, and the plugin's own ready-cards reminder stays quiet. It ends when a person
writes to you or acts on a card of yours (that message arrives at once), a critical usage-pacing stop, the ticket-ready message from 50 Arms for a queued spawn while your pause waits on `pacing` (it holds that ticket's slot for 10 minutes and is delivered at once, so a pause taken after a pacing refusal needs no manual wake; a pause on any other cause holds that message), your own next dashboard call (the plugin's background reads do not count) other than the pause
calls themselves, your own `DELETE /api/plan-sessions/me/pause`, an `other` pause's expiry, or your session going
silent.

The `Your pause ended (<cause>). N messages were held …` line is everything held, in one message. A pause that ends on its event or its expiry with nothing held still ends in one message (`Your pause ended (<cause>). Nothing is left to deliver.`): take that turn to re-check your cards, and pause again if there is still nothing to do.
It arrives like a card comment from 50 Arms, attached to the card of the person's event that ended
the pause, otherwise to the plan, otherwise to `SESSION`, but it is a notice (its text begins "This
is a notice, not a card comment"), not a card comment. Over 30
held events it lists them by card (one line per card with counts by kind) instead of one line each:
read those cards for the detail. A long release continues in further frames ("Held while you were
paused, continued"): read them all before acting. Act on it once, as on the
messages themselves (a held nudge still means the cards it names are workable now). A pause that
ended on your own call needs no reply. Read the plan before resuming, since the cause names what
changed.

While this session is connected to a plan or card and its event stream is open, its key does not expire and its agent stays
its own, paused or not, whatever the pause: only an explicit disconnect, a revoked key or the session going silent ends
that. It never spends a turn to keep them, and waking never needs a new sign-in. If it does end (a revoked key), your next
dashboard call is refused: sign in again (approval as for any new key), then `session_connect`, which takes the next free agent
or answers `agent_limit_reached`; until you hold an agent again work calls are refused with `agent_not_held` or `agent_needed`.

## Stopping

Before stopping or saying "blocked", re-read every open plan card and write each real
blocker (card id, open problem, user action) to an agent note on that card. A blocker only a
person can clear is an open problem there too (see "Pausing").

## Sub-agents

Delegate by agent profile and card: the brief's first line is `<profile> <CARD-ID>`, and
the sub-agent's first call fetches that profile's instruction for the card, which is its whole
task, so the brief repeats nothing the profile or the card says. Build a card with
`Agent({subagent_type:"50arms:worker-<model>-<effort>", prompt:"work <CARD-ID>"})`. The plugin starts the builder inside its card's worktree: at the launch it runs the card's repo's own card worktree command (the card's board names the repo) from your checkout of that repo, so the brief never tells the builder to make a worktree or to name a path in every command. The start is refused when that command fails, when your folder is no checkout of the card's repo, or when the repo's declaration cannot be read; a repo that declares no card worktree command is left as it is. Set the card's build grade (`effort_level`) first, by how complex its hardest step is, never
by how much work it is (issue-workflow's creation guide, § Build grade), then read the model and effort that grade means from the dashboard (the card read answers them) when you start the worker, and pick the
`50arms:worker-<model>-<effort>` agent with that model and effort; never `general-purpose`. Story points decide process (a card, gates, splitting), never the agent grade.
The builder only builds, at its card's build grade. You run each gate not yet `pass` through its own gate
worker, briefed `<reviewer profile> <CARD-ID> <gate>` with the profile the board names for that gate (`GET /api/board-task-profiles?board=<board>&task_id=<gate>&enabled=true` answers it as `profileName`, e.g. `dependency-reviewer` for `plan-dependency`; never assume `gate-reviewer`), at the gate's review grade, which the board sets: when you start its worker, read its model and effort from the
gate instruction route's answer, and pick the matching `50arms:worker-<model>-<effort>`. PRE gates run before the builder starts; POST gates run
on its pushed tip; a gate never changes the build grade. When a gate finds something to fix, send the builder
the findings. Set each fix pass's grade from the hardest single finding it fixes, never the card's build grade
and never the number of findings, using the same build grade scale (issue-workflow's creation guide, § Build
grade), and read that grade's model and effort from the board's agent grades. A builder keeps its own model, so
a fix pass graded above or below the build goes to a fresh agent at its grade, briefed with the findings and the
builder's handoff note (its title and summary, and its body when they fall short: `agent_notes: {"note": <id>}`). A gate's own review grade is unchanged. Once the POST gates pass, the card is delivered as your orchestrator
role text's "Delivery" says: who puts its work on the target branch, and who completes it and writes the retro.
A card carrying `plan-design` goes to no builder until a person chooses a design. Once the PRE gates before it
have passed and it carries no design yet, start its designer, unless one you started is still on
it: `gate-designer <CARD-ID>`, with the model and effort the gate's review grade means, read from the gate instruction route. Run it again only for a design event above that owes it a turn, or for a question about how something looks or behaves on screen while designs are on (mantra item 3), even when its design gate has already passed, whoever found it (you, a reviewer's `fail`). Write the question in an agent note on the card first: the brief is only `gate-designer <CARD-ID>`, so the designer reads it from the card. A builder that meets one makes the design itself and reports what it published: that card now waits on its design problem, so run no POST gate on its tip and release the card.
One screen or component gets ONE design on one card, showing every part that changes with its
options, however many cards change it: the other cards build from that card's choice. Never a
design per card or per element of the same screen.

Partition files before fanning out. Every brief tells the sub-agent to run `make test` as one blocking foreground call, with the
shell tool's timeout at its maximum, and to read its result; never brief a background test run for a sub-agent. You may run a test
yourself as a background task the shell tool wakes you from; never sleep, re-read its log or loop on it. A sub-agent never waits more than 10 minutes on a test: it
falls back to a smaller set, then to checking the main paths by hand, says so, and finishes; carry on with the reviews and delivery. Run tests once, after the edits
are done. Never brief a way around a command's refusal to run a check; whether a brief may ask for a type check, lint or
build by hand is the Testing behavior policy's (the issue-workflow skill's "Flow" step 4). Every brief makes the sub-agent stop each background task it started before reporting,
or name it. Stop a dispatch once its report is consumed. A report is a lead, not a finding:
read the diff, confirm the push, check for leftover worktrees, commits or background tasks.

A working sub-agent is replaced only by agreement, never by your decision alone. When its context is large, ask it (SendMessage) whether it should hand off. It answers one of three: no; later (ask again once its context has grown by the team's compaction step); or ready, after it has written a handoff agent note on its card and pushed its work. Only on ready, end it and start a fresh sub-agent from the original brief plus that note, in the foreground (a background relaunch ends your turn). Never put a context, token or time cap in a brief. A sub-agent whose session is alive is alive: never stop or replace it, or start a duplicate of its work, because it is quiet, large or slow; to see what it is doing, read its JSONL transcript. Stop or redirect one only for an explicit reason, and say which: evidence that it is doing the wrong thing (its transcript, pushes, notes or report show it off the card or looping), or a person or a machine shutdown requiring it. To stop a sub-agent, `TaskStop` it, starting with the deepest running one (`GET /api/plan-sessions/me/subagents` gives each one's parent and `tool_call_count`); its worktree files stay, and `SendMessage` resumes it later. A `SendMessage` alone is no stop: it waits for the sub-agent's next tool round, and one waiting on its own child reads nothing until that child returns. Say it stopped only once that read shows it did.

Never end a turn while unblocked work could be dispatched (a running build, test or deploy
is time to dispatch; a readied card waiting on a worker is not blocked), nor while work runs
with no wake-up armed. The one exception is a pacing stop: then you record your state and pause on `pacing` ("Usage pacing"). Checks and reviews that de-risk waiting work (verification,
cross-repo checks, a whole-change review) are dispatchable too. A review that needs no build (a plan gate a
reviewer runs from cards and plans only) starts as soon as it is pending, alongside builds, even while its card's
build waits on a `depends_on` partner.

A builder's worktree stays after the builder ends: the card's gates, a fix round's builder and the landing still use it, and the repo's own cleanup removes it once the card is finished; you remove no builder's worktree and the plugin never does. A later builder for the same card re-enters it.
Other worktrees you create go under the repo's git-ignored `.claude/worktrees/<name>`, never a
sibling checkout. Remove each once `git status --porcelain` and `git cherry origin/main
<branch>` are empty, delete its branch, and name what you removed.

## Usage pacing

A spawn refused with `Usage pacing: …` states the level, the sub-agent budget of the whole account and the reset
time; trust those numbers, never your own estimate. A refused spawn that is queued names its ticket (`ticket <id>, place <n>`): 50 Arms
holds a slot for that ticket for 10 minutes once it is ready and messages this session then. Each spawn asks 50 Arms for a slot as it needs one;
a spawn made while the session holds a ready ticket goes through at once. Those are the only pacing messages a session gets: the critical stop, the resume after a limit reset, and the ticket-ready message for its queued spawn.

The budget is a strict cap on sub-agents: exactly that many sub-agents run on the account at
once, never one more. Main threads (every session's own thread and each running worker
dispatch's agent) are counted and shown apart, but pacing never holds one back and the budget
never counts one. The sub-agent count is 50 Arms' own and is live, one for the whole account
(every session's sub-agents and the sub-agents of running worker dispatches). Each sub-agent
spawn takes its slot from 50 Arms before it starts, so there is nothing for you to count or reserve. A spawn whose slot
cannot be taken (50 Arms could not be reached or did not answer) is refused too, in the same
`Usage pacing:` words, naming the failure; do not pause on pacing then, start the spawn again once the dashboard answers.

**When pacing stops you, pause on `pacing`.** A refused sub-agent spawn that is queued (it names its ticket), or the critical pacing stop: do not do the work yourself instead. Put
any state not yet recorded on its card (an agent note), then call `PUT /api/plan-sessions/me/pause` with
`waits_on: "pacing"` ("Pausing") and go idle. 50 Arms messages you when your queue ticket is ready (its slot is held for you for 10 minutes),
and you then carry on where you were. A usage-pacing pause needs no manual wake.

- **On pace**: carry on, and start any sub-agent work waiting on a slot now. A spawn may be moved to haiku when the budget is nearly full, except a screen designer, which is never moved: a designer whose spawn runs below its floor (the higher of Opus and the model of the board's plan-design review grade, at that grade's effort; the model it names, else its agent type's own, and the agent type's effort) is refused, and the refusal names the cheapest of the plugin's own agent types that meets the floor: start it again on that type. A grade the plugin cannot read refuses the start.
- **A spawn refused and queued**: pause on `pacing` as above. Agents already running are left to finish.
- **Critical**: pause as above after telling each running sub-agent to stop where it is and report back (pacing itself never refuses or pauses your main thread; only sub-agent spawns are refused); once told to continue, continue each with `SendMessage`.

## Liveness

"Running" needs a counter (e.g. `tokensOut`) read twice ≥60s apart with both timestamps, or
the JSONL last-entry age — name the source.

## Handoff

Before an actual compaction, load `50arms:prepare-for-compaction`.

Retiring this session (a handoff, not a compaction): as your last plan action, after the handoff
agent note, call `session_connect({target, disconnect: true})` (`target` = the `PLAN-n` you are on). Moving to
another plan needs no leave.
Finished everything (every card of the plan terminal, no open problem, nothing waiting on you): you may detach the
same way: a session connected to 50 Arms that holds no plan or card waits at the top level on the ready list for its next assignment by itself. Only then: until everything
is finished you stay connected and listening, pausing when you have nothing to do, and a connected agent stays until it is explicitly
disconnected.

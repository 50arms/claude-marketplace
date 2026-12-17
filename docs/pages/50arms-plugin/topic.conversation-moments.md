---
id: topic.conversation-moments
type: Topic
title: "Conversation moments: how the main conversation's start, resume, compaction and clear texts are read once and told exactly once"
summary: "A main-conversation moment (start, resume, compaction, clear) is read once from the dashboard and told once, even across hooks, retries and reloads. This page explains the try, hook and state rules."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/bundle", "50arms/hooks", "50arms/tests"]
why_it_matters: "The main conversation is told its instructions at a few moments. If one moment is told twice, lost, or told to a conversation that was already replaced, the agent works from the wrong or missing instructions. The try, hook and state rules keep each occurrence in exactly one place at a time."
rules:
  - "A main-conversation moment is a start (including a sign-in's and the ready loop's fresh start), a resume, a compaction, or a clear (a compaction by clear too). Each is read with GET /api/plan-sessions/me/role carrying moment and moment_id."
  - "One occurrence of a moment is in one place at a time: waiting, being told by the one hook that took it, owed, or told."
  - "A hook takes, marks and delivers only while the conversation it began in is still the current one and the engine has not given its dispatch up."
  - "Every step that takes, marks or delivers asks that check inside its own state write. Never make the check beside the write."
  - "While a moment is waiting, owed or being read, takeRole refuses every read of the role alone, and no hold ends."
watch_out_for:
  - "A try changes state only while it is in telling, and only inside the write that asks for it. A failed read, a refused write and the 8-second deadline all give the occurrence back as owed."
  - "A hook's read answers the state as it stood when the hook began, plus its own writes. Anything that depends on what another hook wrote since must be asked inside an update, which runs again when another write landed first."
  - "A state left by a release below 0.20.0 can hold the main conversation. The hold names the reason and the moment stays owed until the conversation is replaced, so the session is told why."
provenance:
  cards: [CP-236, CP-237, DX-9142, DX-8624]
  plans: [PLAN-151]
---

A **moment** is one of four points where the main conversation of a session
must be told its instructions and its work state: a **start** (also a sign-in's
start, and the ready loop's fresh start), a **resume**, a **compaction**, and a
**clear** (a compaction by clear counts as a clear). The main conversation is
the session's own conversation, as opposed to a sub-agent's. At each moment the
plugin reads the texts that belong there from 50 Arms, and it must tell each one
exactly once, whatever happens in between.

The plugin reads the moment with `GET /api/plan-sessions/me/role`, carrying
`moment` and a `moment_id`. The read is `tellMoment` and `momentQuery`.
`startMoment` maps a start's source to its moment. A fork maps to no moment, so
a fork reads and tells nothing.

## What the moment read answers

The answer is `{computed, card_policies, moment_texts}`:

- `computed`: the role (see `topic.role-and-card-policies`);
- `card_policies`: the card's policy parts (also in that page);
- `moment_texts`: every text the session is told at that moment, including the
  call-time sections, each in the bundle's computed form.

The dashboard records these texts as delivered. So the plugin reports none of
them, drops none of them by what the context was told, makes no call-time read
for them, and tells no bundle text of the four session events. The texts are
told the way an event's texts are (`entriesOf`, joined per mechanism within its
cap). Any plugin-only slot that a text's `{{slot:name}}` marker names is filled
(`slotNames`).

`moment_id` names one occurrence of a moment (`mintMomentId`). It is kept in
`PendingStart.momentId` and `MomentAt`, and it is the same on every retry and
every re-read. So the dashboard records the occurrence once.

## One occurrence, one place

An occurrence of a moment is in exactly one of four places at a time:

- **waiting**: `Behavior.pendingStart`;
- **being told** by the one hook that took it: a `MomentTry` in `Behavior.telling`;
- **owed**: `Behavior.owedMoments`;
- **told**.

All of it lives in one `$.state` value, `Behavior`, together with the marks of
the role told and the entries kept for the next hook. The pure steps in
`50arms/hooks/bundle/state.ts` change that value, so each step is one write.

## The telling rule

The telling rule is `isHeard`. A hook takes, marks and delivers only while the
conversation it began in is the current one, and the engine has not given its
dispatch up. The engine gives a dispatch up when the person presses Stop, when a
hook above it has already answered, or when its time runs out (`next.signal`).

Every step asks `isHeard` inside its own write. A new step that takes, marks or
delivers takes a `Teller` and asks it too. It never makes the check beside the
write.

## Tries

A **try** is one attempt to tell a moment or the role in one hook.

- A try changes state only while it is in `telling`, and only when asked inside
  the write. `takeTry` puts it there.
- `tellMoment` marks nothing until its reads have answered. Then it tells the
  moment in one write (`momentTold`). That write claims the role and, for a
  replaced conversation, empties the told list. The try notes in itself what it
  marked.
- The role told outside a moment is a try too. It is marked as it is taken
  (`takeRole`).
- A hook ends in one write (`hookTells`, `hookTold`). Its tries are told for good,
  the role's report is queued, and what its answer carries is fitted with what
  was kept (see the size limits in `topic.behavior-bundle`).
- A tool call runs inside `hookTells`. So what is told before the call is told
  for good only with the call's result.

A try that ends before its write takes back what it marked and keeps the
occurrence:

- a failed read, a refused write and the 8-second deadline owe it (`tryOwed`);
- a start that arrives puts every try back in its own write (`startArrived`);
- a try whose hook is gone (the module was reloaded, the hook threw, or the engine
  gave it up) is put back by the next hook (`settleMoments`, the first step of
  every hook that tells something).

`running` holds each try with its hook from before the take until that hook has
ended. So a slow hook is never taken for a dead one. A hook the engine gave up
need not go on for its try to be told. What a hook built from an ended try
tells is left out.

A prompt that did not enter (`{drop}`, or a throw beneath it) told nothing.
`promptRefused` puts its tries and the kept entries back.

## What the engine does with a hook it gave up

Measured on the engine (2.1.335, `claude plugin test` and the engine's types):
the hook runs on, its `$` calls and `$.state` writes still work, and
`next.signal` is aborted before another hook begins. A tool call's `next()` is
refused from then on, while a prompt's still answers as if it had entered.
Nothing here relies on the hook going on.

While a moment waits, is owed or is being read (`momentOpen`), `takeRole` refuses
every read of the role alone, and no hold ends.

## Reads and what a hook sees

A hook's `read` answers what stood as the hook began. The engine's `$.state.get`
says: every `get` of one dispatch reads one moment. A hook therefore sees its own
writes, but never what another hook wrote since. Whatever depends on that is
asked inside an `update`. The updater runs again when another write landed first,
so it must set what it hands out on every run, and it answers what it wrote
(`tryNow`, `roleKeyNewest`).

A connect tells the open tries the key it named (`heldNow`, `MomentTry.holds`).

## Replacing a conversation

A compaction, any clear (including the ready loop's own clear), and a resume
replace the conversation (`replacesConversation`). The write that records the
start does four things:

- clears `roleTold` and `partsTold`;
- drops a kept role;
- sets `emptied`, so that telling the next moment, whatever it is, empties the
  told list;
- counts `Behavior.conversation` up.

A failed or late read holds the context and owes the moment (`owedMomentEntries`).
The moment is told on the context's next prompt or tool result.

Only an answer that says the session is signed out drops a start. Such a start
is owed to the sign-in (`oweAtSignIn`). Every read that fails owes the start too,
and no hold starts while nobody knows whether the session is signed in.

## A state left by an older release

A release below 0.20.0 can leave a state that the current module cannot read
(CP-237, PLAN-151 comment 31877). Three things hold the main conversation, each
with its reason, and each stays owed until a compaction or a clear replaces the
conversation (`nothingTold`, CP-378):

- a start the main conversation owes by an event the bundle does not list
  (`tellEvent`);
- a pending start with no `moment_id` (`tellMoment`);
- a `behavior` value with no moment field. `settleMoments` replaces that value,
  unread, with `HELD_AS_UNREADABLE` from `state.ts`, which owes `UNREADABLE_START`.

So the session is told why, and it never goes on without its texts.

## Testing the moments

The kit's world carries the moment read: `world.momentTexts`, `momentReads`,
`momentsRecorded`, `momentOverride`, `momentThrows` and `momentDelayMs`.

The tests are in `50arms/tests/`: `moment-read`, `moment-delivery`,
`moment-retry`, `moment-owner` (two hooks landing together), `moment-ended` (a try
that ends before its hook), `moment-context-reset` and `moment-state-load`.

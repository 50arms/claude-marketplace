---
id: topic.permission-prompts
type: Topic
title: "Permission prompts: the plugin reports an open one to 50 Arms, or refuses it with the bundle's text"
summary: "How the plugin hears a Claude Code permission prompt open and end, reports the oldest one open past 10 seconds to 50 Arms until it is answered, and, while the session's person has the refuse setting on, refuses the prompt at once with 50 Arms' text."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/permission", "50arms/hooks/register.tsx", "50arms/types/index.d.ts", "50arms/tests/permission-prompt.test.tsx"]
why_it_matters: "A session stopped at a permission prompt does nothing until a person answers it, while 50 Arms would otherwise show it as working. The report is how 50 Arms shows the session as waiting for its person and tells them; the refusal is how a person who is away keeps the agent working instead of waiting."
rules:
  - "Report a prompt only once it has stayed open 10 s, with the time it opened; a prompt answered sooner is never reported."
  - "An end settles the oldest open prompt of the same agent context and tool, since the engine's permission request event names no call id."
  - "A session start of any source ends every open prompt and reports none open, forced."
  - "Refuse a prompt only with the text the current bundle gives permission_prompt.refused, and send no waiting report for a refused prompt."
  - "Keep the newest unsent report until 50 Arms takes it or a newer report replaces it; a refusal no retry changes is a toast, never swallowed."
watch_out_for:
  - "The engine takes one unmatched registration per event, so a turn's end, a sub-agent's stop and a session start end prompts from the hooks those events already have, never from a second registration."
  - "Whether an approval's clear lands before a slow command finishes is not shown live (the live commands were instant); which of PostToolUseFailure or PermissionDenied a person's refusal raises is not known."
provenance:
  cards: [CP-292, DX-10180, DX-10205, CP-423]
---

A *permission prompt* is Claude Code asking a person to allow a tool call
before it runs. The session stands still until someone answers. 50 Arms
learns of it only from the plugin, which runs inside the session.

`50arms/hooks/permission/prompts.ts` is the pure part: the prompts open now,
the one report 50 Arms is owed, its timing and its retry. Every `$` call is
in `register.tsx` (`onPermissionRequest`, `syncPrompts`, `sendPrompt`). The
`permissionPrompts` `$.state` atom keeps the open prompts and the newest
unsent report, so a module reload loses neither.

## What the engine raises

Measured on Claude Code 2.1.335 (EV-1166, EV-1592):

- `classic.PermissionRequest` fires only for a call held for its person,
  never for one auto mode or a permission rule settled. It names `tool_name`
  and, for a sub-agent, `agent_id`, but no call id. So a prompt is kept by
  agent context (the main conversation, or a sub-agent by its id) and tool
  name, and an end settles the oldest open prompt of that agent and tool,
  the order a person answers them in.
- A prompt ends with `tool.run` (the approved call is about to run, so the
  report clears before the command finishes), `classic.PostToolUse`,
  `classic.PostToolUseFailure`, `classic.PermissionDenied`,
  `classic.Interrupt` (every open prompt), the turn end of its context, a
  sub-agent's stop (that sub-agent's prompts) and a session start of any
  source (every prompt).

## The report

`PUT /api/plan-sessions/me/permission-prompt`, sent through `api()` like
every hook call, with:

- `open_since`: when the session's oldest open prompt appeared, sent only
  once that prompt has stayed open 10 s (a wake timer fires at the 10 s
  mark), and null once none is open. The same prompt always sends the same
  `open_since`.
- `reported_at`: rises on every report, so 50 Arms keeps the newest.

A decision equal to the last one sends nothing. The newest unsent report is
sent single-flight and retried (5 s, doubling to 60 s) until 50 Arms takes
it (an `outcome` of `stale` counts as taken) or a newer report replaces it.
A session with no key or a revoked key ends it quietly; a 4xx ends it with a
toast (`isFinalRefusal`), except a 408, a 429 and a 409 `write_busy` (another
write held the session's record and nothing was saved), which are retried.

## The refusal

While the session's person has the *refuse permission prompts* setting on,
the behavior bundle gives the event `permission_prompt.refused` a text; with
the setting off the bundle lists the event with no text. `onPermissionRequest`
tells that event like any other (`tellEvent`: the current bundle, its
frequency and slots) and, when a text arrives, answers the request with
`decision: {behavior: 'deny', message: <the text>}`. There is no interrupt,
so the agent reads the message as the refusal's reason and carries on. No
waiting report is sent for a refused prompt. No text, a held context or no
bundle leaves the prompt to its person, kept open and reported. A hook
beneath that already answered the request is left alone.

## Live evidence

EV-1592 (desktop, 2.1.335): a main-session or sub-agent prompt open past
10 s reached 50 Arms and cleared after an approval or a refusal; with the
setting on, a main-session prompt was refused at once with 50 Arms' text
and no report was sent. The operator confirmed the same refusal for a
sub-agent's prompt (PBLM-7599 on CP-292).

## Tests

`50arms/tests/permission-prompt.test.tsx`, on the kit's
`world.permissionPrompts`, `world.permissionPromptStored`,
`$.classic.PermissionRequest` and `$.tool.run`.
